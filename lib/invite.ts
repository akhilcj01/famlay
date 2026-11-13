/**
 * Invite links and held picks (team/research/activation-spec.md §1, DIRECTION §4.12 A).
 *
 * - Every bet gets an unguessable, rotatable `shareToken`; the invite URL is /b/{slug}?s={token}.
 * - A logged-out visitor who taps a side gets a PendingPick: bound to the token at that moment and
 *   to their browser (sha256 of an httpOnly nonce cookie), TTL 24h. Re-picking replaces it.
 * - The hold becomes a real Pick only at sign-up / sign-in, inside one transaction that re-checks
 *   the token, the TTL and that the bet is still OPEN. Never placed silently otherwise.
 * - Rotating the token revokes every outstanding hold.
 *
 * Framework-free (takes the Prisma client) so tests can drive it; cookies live in app/actions.ts.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";
import { awardBadges } from "./badges";
import { BetError, placePickTx } from "./bets";
import { fmtSideLabel } from "./market-view";
import { recordNotices, selectFriendJoined, selectOtherSideTaken } from "./notify";

export const HOLD_TTL_MS = 24 * 60 * 60 * 1000;
export const SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

type Db = PrismaClient | Prisma.TransactionClient;

export const newShareToken = () => randomBytes(18).toString("base64url");
export const newHoldNonce = () => randomBytes(32).toString("base64url");
export const hashNonce = (nonce: string) => createHash("sha256").update(nonce).digest("hex");

/** Constant-time token compare; false for any missing or malformed side. */
export function tokenMatches(expected: string | null | undefined, given: string | null | undefined): boolean {
  if (!expected || !given || !SHARE_TOKEN_RE.test(given)) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The bet's share token, minted on first use (bets created before R13 have none). */
export async function ensureShareToken(db: PrismaClient, betId: string): Promise<string> {
  const bet = await db.bet.findUnique({ where: { id: betId }, select: { shareToken: true } });
  if (!bet) throw new BetError("Bet not found");
  if (bet.shareToken) return bet.shareToken;
  const token = newShareToken();
  // Only fill an empty token, so two concurrent first shares agree on one value.
  await db.bet.updateMany({ where: { id: betId, shareToken: null }, data: { shareToken: token } });
  return (await db.bet.findUniqueOrThrow({ where: { id: betId }, select: { shareToken: true } })).shareToken!;
}

/** Creator only. New token; every outstanding hold on the old one is revoked. */
export async function rotateShareToken(db: PrismaClient, a: { userId: string; betId: string; now?: Date }): Promise<string> {
  const now = a.now ?? new Date();
  return db.$transaction(async (tx) => {
    const bet = await tx.bet.findUnique({ where: { id: a.betId }, select: { creatorId: true } });
    if (!bet) throw new BetError("Bet not found");
    if (bet.creatorId !== a.userId) throw new BetError("Only the creator can reset the link");
    const token = newShareToken();
    await tx.bet.update({ where: { id: a.betId }, data: { shareToken: token } });
    await tx.pendingPick.updateMany({ where: { betId: a.betId, consumedAt: null }, data: { consumedAt: now, outcome: "REVOKED" } });
    return token;
  });
}

/** Who shared the link: `?i={username}` counts only if that person is on the bet (creator, picker, or in its group). */
export async function resolveInviter(db: Db, bet: { id: string; creatorId: string; groupId: string | null }, username: string | null | undefined) {
  if (!username || username.length > 40) return null;
  const u = await db.user.findUnique({ where: { usernameKey: username.trim().toLowerCase() }, select: { id: true, username: true } });
  if (!u) return null;
  if (u.id === bet.creatorId) return u;
  const [pick, member] = await Promise.all([
    db.pick.findFirst({ where: { betId: bet.id, userId: u.id }, select: { id: true } }),
    bet.groupId ? db.groupMember.findUnique({ where: { userId_groupId: { userId: u.id, groupId: bet.groupId } }, select: { id: true } }) : null,
  ]);
  return pick || member ? u : null;
}

export type HoldView = { id: string; outcomeId: string; marketId: string; expiresAt: Date };

/** Is this outcome pickable right now on this bet? (OPEN bet, live market, no result.) */
async function pickableOutcome(db: Db, betId: string, outcomeId: string) {
  const o = await db.outcome.findUnique({ where: { id: outcomeId }, select: { id: true, label: true, market: { select: { id: true, betId: true, status: true, result: true } } } });
  if (!o || o.market.betId !== betId) return null;
  return o.market.status === "ACTIVE" && !o.market.result ? o : null;
}

export type CreateHoldResult = { state: "held"; hold: HoldView } | { state: "invalid" } | { state: "locked" };

/**
 * Tap a side, logged out. Requires the current token. One live hold per (bet, browser): an earlier
 * one is replaced. A bet that is no longer OPEN never takes a hold ("locked").
 */
export async function createHold(
  db: PrismaClient,
  a: { slug: string; token: string; outcomeId: string; nonceHash: string; inviterId?: string | null; now?: Date },
): Promise<CreateHoldResult> {
  const now = a.now ?? new Date();
  return db.$transaction(async (tx) => {
    const bet = await tx.bet.findUnique({ where: { slug: a.slug }, select: { id: true, status: true, shareToken: true } });
    if (!bet || !tokenMatches(bet.shareToken, a.token)) return { state: "invalid" as const };
    if (bet.status !== "OPEN") return { state: "locked" as const };
    const o = await pickableOutcome(tx, bet.id, a.outcomeId);
    if (!o) return { state: "invalid" as const };
    await tx.pendingPick.updateMany({ where: { betId: bet.id, nonceHash: a.nonceHash, consumedAt: null }, data: { consumedAt: now, outcome: "REPLACED" } });
    const h = await tx.pendingPick.create({
      data: {
        betId: bet.id,
        marketId: o.market.id,
        outcomeId: o.id,
        shareToken: bet.shareToken!,
        nonceHash: a.nonceHash,
        inviterId: a.inviterId ?? null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + HOLD_TTL_MS),
      },
    });
    return { state: "held" as const, hold: { id: h.id, outcomeId: h.outcomeId, marketId: h.marketId, expiresAt: h.expiresAt } };
  });
}

export type HoldState = { state: "pick" } | { state: "held"; hold: HoldView } | { state: "expired" };

/**
 * What this browser should see on return to a valid token: its live hold (preselected side), an
 * expired one ("This hold expired."), or nothing. A hold on a stale token or a dead line is ignored.
 */
export async function holdStateFor(db: Db, a: { betId: string; shareToken: string; nonceHash: string | null; now?: Date }): Promise<HoldState> {
  if (!a.nonceHash) return { state: "pick" };
  const now = a.now ?? new Date();
  const h = await db.pendingPick.findFirst({
    where: { betId: a.betId, nonceHash: a.nonceHash, shareToken: a.shareToken, OR: [{ consumedAt: null }, { outcome: "EXPIRED" }] },
    orderBy: { createdAt: "desc" },
  });
  if (!h) return { state: "pick" };
  if (h.expiresAt <= now || h.outcome === "EXPIRED") return { state: "expired" };
  if (!(await pickableOutcome(db, a.betId, h.outcomeId))) return { state: "pick" };
  return { state: "held", hold: { id: h.id, outcomeId: h.outcomeId, marketId: h.marketId, expiresAt: h.expiresAt } };
}

export type CommitResult =
  | { result: "locked"; slug: string; token: string; side: string; pickId: string }
  | { result: "closed"; slug: string; token: string }
  | { result: "expired"; slug: string; token: string }
  | { result: "already"; slug: string; token: string }
  | { result: "invalid" };

/**
 * Turn a hold into a Pick for `userId` (after sign-up / sign-in). Atomic: the consume and the pick
 * are one transaction, and the token, TTL, and OPEN status are all re-checked inside it. Anything
 * else consumes nothing it shouldn't and places nothing.
 */
export async function commitHold(
  db: PrismaClient,
  a: { holdId: string; nonceHash: string; userId: string; localHour?: number; now?: Date },
): Promise<CommitResult> {
  const now = a.now ?? new Date();
  const res = await db.$transaction(async (tx): Promise<CommitResult & { notify?: () => Promise<unknown> }> => {
    const h = await tx.pendingPick.findUnique({
      where: { id: a.holdId },
      include: { bet: { select: { id: true, slug: true, title: true, status: true, creatorId: true, shareToken: true, groupId: true } } },
    });
    if (!h || h.nonceHash !== a.nonceHash) return { result: "invalid" };
    const { bet } = h;
    const ref = { slug: bet.slug, token: bet.shareToken ?? "" };
    if (h.consumedAt) return h.outcome === "EXPIRED" ? { result: "expired", ...ref } : { result: "invalid" };
    if (!tokenMatches(bet.shareToken, h.shareToken)) return { result: "invalid" };
    // Record who redeemed it even when it can't place (invite context for cold-start ideas).
    const close = (outcome: string) => tx.pendingPick.update({ where: { id: h.id }, data: { consumedAt: now, outcome, userId: a.userId } });
    if (h.expiresAt <= now) {
      await close("EXPIRED");
      return { result: "expired", ...ref };
    }
    const o = await pickableOutcome(tx, bet.id, h.outcomeId);
    if (bet.status !== "OPEN" || !o) {
      await close("CLOSED");
      return { result: "closed", ...ref };
    }
    const prior = await tx.pick.findMany({ where: { marketId: h.marketId }, select: { userId: true, outcomeId: true, outcome: { select: { label: true } } } });
    if (prior.some((p) => p.userId === a.userId)) {
      await close("LOCKED");
      return { result: "already", ...ref };
    }
    // Consume first, guarded on consumedAt = null, so a double submit can't place twice.
    const claimed = await tx.pendingPick.updateMany({ where: { id: h.id, consumedAt: null }, data: { consumedAt: now, outcome: "LOCKED", userId: a.userId } });
    if (claimed.count !== 1) return { result: "invalid" };
    const pick = await placePickTx(tx, { userId: a.userId, outcomeId: h.outcomeId, localHour: a.localHour, createdAt: now });
    await tx.pendingPick.update({ where: { id: h.id }, data: { pickId: pick.id } });
    const actor = await tx.user.findUniqueOrThrow({ where: { id: a.userId }, select: { id: true, username: true } });
    await recordNotices(
      tx,
      selectOtherSideTaken({
        bet,
        marketId: h.marketId,
        actor,
        actorOutcomeId: h.outcomeId,
        actorSide: o.label,
        priorPicks: prior.map((p) => ({ userId: p.userId, outcomeId: p.outcomeId, side: p.outcome.label })),
      }),
    );
    return { result: "locked", ...ref, side: fmtSideLabel(o.label), pickId: pick.id };
  });
  if (res.result === "locked") await awardBadges(db, a.userId, now);
  return res;
}

/**
 * Signed-in visitor on a valid invite: one tap places the pick (no slip, no sheet). Same checks as
 * a redeemed hold. Also used when a signed-in user re-picks after a hold expired.
 */
export async function invitePick(
  db: PrismaClient,
  a: { slug: string; token: string; outcomeId: string; userId: string; localHour?: number; now?: Date },
): Promise<{ result: "locked"; side: string } | { result: "invalid" } | { result: "closed" }> {
  const now = a.now ?? new Date();
  const res = await db.$transaction(async (tx) => {
    const bet = await tx.bet.findUnique({ where: { slug: a.slug }, select: { id: true, slug: true, title: true, status: true, creatorId: true, shareToken: true } });
    if (!bet || !tokenMatches(bet.shareToken, a.token)) return { result: "invalid" as const };
    if (bet.status !== "OPEN") return { result: "closed" as const };
    const o = await pickableOutcome(tx, bet.id, a.outcomeId);
    if (!o) return { result: "closed" as const };
    const prior = await tx.pick.findMany({ where: { marketId: o.market.id }, select: { userId: true, outcomeId: true, outcome: { select: { label: true } } } });
    await placePickTx(tx, { userId: a.userId, outcomeId: o.id, localHour: a.localHour, createdAt: now });
    // Any hold this user's browser had is moot now.
    await tx.pendingPick.updateMany({ where: { betId: bet.id, userId: a.userId, consumedAt: null }, data: { consumedAt: now, outcome: "LOCKED" } });
    const actor = await tx.user.findUniqueOrThrow({ where: { id: a.userId }, select: { id: true, username: true } });
    await recordNotices(
      tx,
      selectOtherSideTaken({
        bet,
        marketId: o.market.id,
        actor,
        actorOutcomeId: o.id,
        actorSide: o.label,
        priorPicks: prior.map((p) => ({ userId: p.userId, outcomeId: p.outcomeId, side: p.outcome.label })),
      }),
    );
    return { result: "locked" as const, side: fmtSideLabel(o.label) };
  });
  if (res.result === "locked") await awardBadges(db, a.userId, now);
  return res;
}

/**
 * `friend_joined` for a sign-up that came through a valid invite link (whether or not the held pick
 * could be placed). Recipient: the hold's recorded inviter, else the `?i=` inviter if they're on
 * the bet, else the bet's creator. Never a group blast.
 */
export async function recordInviteSignup(db: PrismaClient, a: { userId: string; slug?: string; token?: string; inviterName?: string; holdId?: string }): Promise<number> {
  if (!a.slug || !a.token) return 0;
  const bet = await db.bet.findUnique({ where: { slug: a.slug }, select: { id: true, creatorId: true, groupId: true, shareToken: true } });
  if (!bet || !tokenMatches(bet.shareToken, a.token)) return 0;
  const hold = a.holdId ? await db.pendingPick.findUnique({ where: { id: a.holdId }, select: { betId: true, inviterId: true } }) : null;
  const inviterId = (hold?.betId === bet.id ? hold.inviterId : null) ?? (await resolveInviter(db, bet, a.inviterName))?.id ?? bet.creatorId;
  const newUser = await db.user.findUnique({ where: { id: a.userId }, select: { id: true, username: true, isDemo: true } });
  if (!newUser) return 0;
  return recordNotices(db, selectFriendJoined({ newUser, inviterId }));
}

/** Invite context for cold-start ideas: the category of the last bet this user tried to join by link. */
export async function inviteCategoryFor(db: Db, userId: string): Promise<string | null> {
  const h = await db.pendingPick.findFirst({ where: { userId }, orderBy: { createdAt: "desc" }, select: { bet: { select: { category: true } } } });
  return h?.bet.category ?? null;
}
