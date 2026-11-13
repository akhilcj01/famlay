"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { burnPasswordCheck, createSession, destroySession, getCurrentUser, hashPassword, verifyPassword } from "@/lib/auth";
import { safeActionError } from "@/lib/api";
import { awardBadges } from "@/lib/badges";
import {
  BetError,
  castVote,
  clearDispute,
  counterLine,
  createBet,
  flagDispute,
  markPaid,
  placePick,
  proposeLine,
  proposeSettlement,
  reopenBet,
  reviewLine,
  settleBet,
  switchStakeToPoints,
  unmarkPaid,
  voidBet,
  withdrawLine,
} from "@/lib/bets";
import { prisma } from "@/lib/db";
import { demoLoginEnabled } from "@/lib/env";
import { ensureHoldNonceHash, readHoldNonceHash } from "@/lib/hold-cookie";
import { commitHold, createHold, invitePick, recordInviteSignup, resolveInviter, rotateShareToken } from "@/lib/invite";
import { recordNotices, selectInvitedToBet } from "@/lib/notify";
import { pushPrefSchema, setPushPref } from "@/lib/notify-prefs";
import { markLeadSeen } from "@/lib/lead-seen";
import { ensureRivalryLink, revokeRivalryLinks, rivalryCardPath, rivalryLinkPath } from "@/lib/rivalry-link";
import { rivalryGames } from "@/lib/stats";
import { absoluteUrl } from "@/lib/url";
import { RateLimitError, clientIp, enforce } from "@/lib/ratelimit";
import { CsrfError, assertSameOrigin } from "@/lib/security";
import { randomCode } from "@/lib/util";
import {
  counterLineSchema,
  createBetSchema,
  disputeSchema,
  firstError,
  groupSchema,
  groupUpdateSchema,
  holdSchema,
  inviteCodeSchema,
  paidSchema,
  pickSchema,
  proposeLineSchema,
  settleSchema,
  signInSchema,
  signUpSchema,
  voteSchema,
  zId,
  zNext,
  type CreateBetPayload,
} from "@/lib/validation";
import type { BetInput, Market } from "@/lib/odds/types";

export type ActionResult =
  | {
      error?: string;
      ok?: boolean;
      /** support ref for an unexpected error */ ref?: string;
      /** machine-readable reason, e.g. the invite sheet flips to sign-in on "email_taken" */
      code?: "email_taken";
    }
  | undefined;

/** Expected errors carry user-facing copy; anything else is logged server-side and answered generically (+ ref). */
function fail(e: unknown, action = "unknown"): { error: string; ref?: string } {
  if (e instanceof BetError || e instanceof RateLimitError || e instanceof CsrfError) return { error: e.message };
  if (e instanceof z.ZodError) return { error: firstError(e) };
  return safeActionError(e, action);
}

async function requireUser() {
  await assertSameOrigin();
  const u = await getCurrentUser();
  if (!u) throw new BetError("Sign in first");
  return u;
}

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

// ---------------- Auth ----------------

export async function signUpAction(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  let next = "/";
  try {
    await assertSameOrigin();
    await enforce("auth", await clientIp());
    const d = signUpSchema.parse(form(fd));
    next = d.next;
    const usernameKey = d.username.toLowerCase();
    const [byEmail, byName] = await Promise.all([
      prisma.user.findUnique({ where: { email: d.email } }),
      prisma.user.findUnique({ where: { usernameKey } }),
    ]);
    if (byEmail) return { error: "That email already has an account. Sign in instead.", code: "email_taken" };
    if (byName) return { error: "That username is taken." };
    const user = await prisma.user.create({
      // signUpSchema already enforced the 18+ gate; the date of birth is private (never on a public surface).
      data: { email: d.email, passwordHash: await hashPassword(d.password), username: d.username, usernameKey, dateOfBirth: d.dateOfBirth, ageConfirmedAt: new Date() },
    });
    await prisma.activity.create({ data: { type: "JOINED", text: "joined", userId: user.id } });
    await createSession(user.id);
    next = await joinFromNext(user.id, await afterInviteAuth(user.id, d, true, next));
  } catch (e) {
    return fail(e, "signUpAction");
  }
  redirect(next);
}

/**
 * Signing up or in from a group invite ("Pick a username to join" on /join/{code}) is the join:
 * add the membership here so the invite is two taps, and land on the group. Anything else passes through.
 */
async function joinFromNext(userId: string, next: string): Promise<string> {
  const m = /^\/join\/([A-Za-z0-9_-]{1,40})$/.exec(next);
  if (!m) return next;
  try {
    const g = await prisma.group.findUnique({ where: { inviteCode: m[1] } });
    if (!g) return next;
    await addGroupMember(userId, g);
    return `/groups/${g.id}`;
  } catch (e) {
    safeActionError(e, "joinFromNext");
    return next;
  }
}

async function addGroupMember(userId: string, g: { id: string; name: string }) {
  const exists = await prisma.groupMember.findUnique({ where: { userId_groupId: { userId, groupId: g.id } } });
  if (exists) return;
  await prisma.groupMember.create({ data: { userId, groupId: g.id } });
  await prisma.activity.create({ data: { type: "GROUP_JOINED", text: `joined ${g.name}`, userId, groupId: g.id } });
}

type InviteAuthFields = { holdId?: string; inviteSlug?: string; inviteToken?: string; inviter?: string; localHour?: number };

/**
 * After sign-up / sign-in from the invite sheet: record `friend_joined` (new accounts only) and
 * redeem this browser's held pick. Returns where to land. Never blocks the auth itself.
 *   locked  -> the bet, with the "You're in" toast
 *   closed  -> the invite URL, which now shows "This bet locked before you joined."
 *   expired -> the invite URL, which shows "This hold expired." (nothing placed)
 */
async function afterInviteAuth(userId: string, d: InviteAuthFields, isNew: boolean, next: string): Promise<string> {
  if (isNew) await recordInviteSignup(prisma, { userId, slug: d.inviteSlug, token: d.inviteToken, inviterName: d.inviter, holdId: d.holdId }).catch(() => 0);
  if (!d.holdId) return next;
  const nonceHash = await readHoldNonceHash();
  if (!nonceHash) return next;
  try {
    const r = await commitHold(prisma, { holdId: d.holdId, nonceHash, userId, localHour: d.localHour });
    if (r.result === "locked") return `/b/${r.slug}?in=1`;
    if (r.result === "closed" || r.result === "expired") return `/b/${r.slug}?s=${encodeURIComponent(r.token)}`;
    if (r.result === "already") return `/b/${r.slug}`;
  } catch (e) {
    if (!(e instanceof BetError)) safeActionError(e, "afterInviteAuth");
  }
  return next;
}

export async function signInAction(_prev: ActionResult, fd: FormData): Promise<ActionResult> {
  let next = "/";
  try {
    await assertSameOrigin();
    await enforce("auth", await clientIp());
    const d = signInSchema.parse(form(fd));
    next = d.next;
    const user = await prisma.user.findUnique({ where: { email: d.email } });
    const ok = user?.passwordHash ? await verifyPassword(d.password, user.passwordHash) : await burnPasswordCheck(d.password);
    if (!user || !ok) return { error: "Wrong email or password." };
    await createSession(user.id);
    next = await joinFromNext(user.id, await afterInviteAuth(user.id, d, false, next));
  } catch (e) {
    return fail(e, "signInAction");
  }
  redirect(next);
}

/** Dev-only: one-tap "continue as" for seeded demo users. Hard-disabled in production. */
export async function demoLoginAction(fd: FormData) {
  if (!demoLoginEnabled()) redirect("/welcome");
  await assertSameOrigin();
  const id = zId.safeParse(fd.get("id"));
  const next = zNext.parse(fd.get("next") ?? undefined);
  if (id.success) {
    const u = await prisma.user.findUnique({ where: { id: id.data } });
    if (u?.isDemo) await createSession(u.id);
  }
  redirect(next);
}

export async function signOutAction() {
  await assertSameOrigin();
  await destroySession();
  redirect("/welcome");
}

// ---------------- Bets ----------------

export async function createBetAction(payload: CreateBetPayload): Promise<{ error?: string; slug?: string }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = createBetSchema.parse(payload);
    const bet = await createBet(prisma, {
      ...d,
      input: d.input as BetInput,
      markets: d.markets.map((m) => ({ ...m, line: m.line ?? undefined, outcomes: m.outcomes.map((o) => ({ ...o, odds: o.odds ?? 0 })) })) as Market[],
      research: d.research
        ? { ...d.research, sources: d.research.sources ?? [], summary: d.research.summary ?? "" }
        : null,
      creatorId: user.id,
    });
    if (bet.groupId) {
      // invited_to_bet: a group add of a brand-new bet. Group members only; a copied link never pings.
      const members = await prisma.groupMember.findMany({ where: { groupId: bet.groupId }, select: { userId: true } });
      await recordNotices(
        prisma,
        selectInvitedToBet({ bet, creatorName: user.username, invitees: members.map((m) => m.userId), pickedUserIds: [] }),
      ).catch(() => 0);
    }
    revalidatePath("/");
    return { slug: bet.slug };
  } catch (e) {
    return fail(e, "createBetAction");
  }
}

// ---------------- Invite links (R13) ----------------

export type HoldResult =
  | { state: "held"; hold: { id: string; outcomeId: string; expiresAt: string } }
  | { state: "invalid" | "locked" | "signed_in"; error?: undefined }
  | { state?: undefined; error: string };

/** Logged-out side tap on /b/{slug}?s={token}: a 24h server-side hold for this browser. */
export async function holdPickAction(payload: z.input<typeof holdSchema>): Promise<HoldResult> {
  try {
    await assertSameOrigin();
    await enforce("hold", await clientIp());
    const d = holdSchema.parse(payload);
    if (await getCurrentUser()) return { state: "signed_in" };
    const bet = await prisma.bet.findUnique({ where: { slug: d.slug }, select: { id: true, creatorId: true, groupId: true } });
    const inviter = bet ? await resolveInviter(prisma, bet, d.inviter) : null;
    const nonceHash = await ensureHoldNonceHash();
    const r = await createHold(prisma, { slug: d.slug, token: d.token, outcomeId: d.outcomeId, nonceHash, inviterId: inviter?.id });
    if (r.state !== "held") return { state: r.state };
    return { state: "held", hold: { id: r.hold.id, outcomeId: r.hold.outcomeId, expiresAt: r.hold.expiresAt.toISOString() } };
  } catch (e) {
    return fail(e, "holdPickAction");
  }
}

/** Signed-in side tap on a valid invite: places the pick in one tap. */
export async function invitePickAction(payload: z.input<typeof holdSchema>): Promise<{ ok: true; side: string } | { state: "invalid" | "locked" } | { error: string }> {
  try {
    const user = await requireUser();
    await enforce("pick", user.id);
    const d = holdSchema.parse(payload);
    const r = await invitePick(prisma, { slug: d.slug, token: d.token, outcomeId: d.outcomeId, userId: user.id, localHour: d.localHour });
    revalidatePath("/", "layout");
    if (r.result === "locked") return { ok: true, side: r.side };
    return { state: r.result === "closed" ? "locked" : "invalid" };
  } catch (e) {
    return fail(e, "invitePickAction");
  }
}

/** Creator: reset the invite link. Old links show "This link is closed." and their holds are cleared. */
export async function rotateShareTokenAction(betId: string): Promise<{ url?: string; error?: string }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const id = zId.parse(betId);
    const token = await rotateShareToken(prisma, { userId: user.id, betId: id });
    const bet = await prisma.bet.findUniqueOrThrow({ where: { id }, select: { slug: true } });
    revalidatePath(`/b/${bet.slug}`);
    return { url: await absoluteUrl(`/b/${bet.slug}?s=${token}&i=${encodeURIComponent(user.username)}`) };
  } catch (e) {
    return fail(e, "rotateShareTokenAction");
  }
}

/**
 * Cold start "Create group and send": the creator's first group, default name, with this bet in it.
 * One confirm, no naming screen. The share sheet stays open with Copy link.
 */
export async function createGroupAndSendAction(betId: string): Promise<{ ok?: boolean; group?: { id: string; name: string }; error?: string }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const id = zId.parse(betId);
    const bet = await prisma.bet.findUnique({ where: { id }, select: { id: true, creatorId: true, groupId: true, picks: { select: { userId: true } } } });
    if (!bet || bet.creatorId !== user.id) throw new BetError("Only the creator can send this bet to a group");
    if (bet.groupId) throw new BetError("This bet is already in a group");
    const name = `${user.username.slice(0, 31)}'s group`;
    let code = randomCode(8);
    while (await prisma.group.findUnique({ where: { inviteCode: code } })) code = randomCode(8);
    const members = [...new Set([user.id, ...bet.picks.map((p) => p.userId)])];
    const g = await prisma.$transaction(async (tx) => {
      const g = await tx.group.create({ data: { name, inviteCode: code, members: { create: members.map((userId) => ({ userId })) } } });
      await tx.bet.update({ where: { id: bet.id }, data: { groupId: g.id } });
      await tx.activity.create({ data: { type: "GROUP_CREATED", text: `started ${name}`, userId: user.id, groupId: g.id } });
      return g;
    });
    await awardBadges(prisma, user.id);
    revalidatePath("/", "layout");
    return { ok: true, group: { id: g.id, name: g.name } };
  } catch (e) {
    return fail(e, "createGroupAndSendAction");
  }
}

/**
 * Creator: switch a posted bet's stake to points (§4.3 slip row). Allowed only while nobody but the
 * creator has picked; lib/bets.ts re-checks that atomically and answers with friendly copy otherwise.
 */
export async function switchStakeToPointsAction(betId: string): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const id = zId.parse(betId);
    await switchStakeToPoints(prisma, { betId: id, userId: user.id });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e, "switchStakeToPointsAction");
  }
}

export async function pickAction(payload: { outcomeId: string; localHour?: number }): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("pick", user.id);
    const d = pickSchema.parse(payload);
    await placePick(prisma, { userId: user.id, outcomeId: d.outcomeId, localHour: d.localHour });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e, "pickAction");
  }
}

export async function proposeLineAction(payload: z.input<typeof proposeLineSchema>): Promise<ActionResult & { status?: string }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = proposeLineSchema.parse(payload);
    const m = await proposeLine(prisma, { userId: user.id, ...d });
    revalidatePath("/", "layout");
    return { ok: true, status: m.status };
  } catch (e) {
    return fail(e, "proposeLineAction");
  }
}

export async function reviewLineAction(marketId: string, approve: boolean): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    await reviewLine(prisma, { userId: user.id, marketId: zId.parse(marketId), approve: Boolean(approve) });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e, "reviewLineAction");
  }
}

export async function withdrawLineAction(marketId: string): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    await withdrawLine(prisma, { userId: user.id, marketId: zId.parse(marketId) });
    revalidatePath("/", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e, "withdrawLineAction");
  }
}

export async function counterLineAction(payload: z.input<typeof counterLineSchema>): Promise<ActionResult & { status?: string }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = counterLineSchema.parse(payload);
    const m = await counterLine(prisma, { userId: user.id, ...d });
    revalidatePath("/", "layout");
    return { ok: true, status: m.status };
  } catch (e) {
    return fail(e, "counterLineAction");
  }
}

export async function settleAction(betId: string, results: Record<string, string>): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = settleSchema.parse({ betId, results });
    await settleBet(prisma, { userId: user.id, ...d });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e, "settleAction");
  }
}

export async function proposeSettlementAction(betId: string, results: Record<string, string>): Promise<ActionResult & { status?: string }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = settleSchema.parse({ betId, results });
    const status = await proposeSettlement(prisma, { userId: user.id, ...d });
    revalidatePath("/", "layout");
    return { ok: true, status };
  } catch (e) {
    return fail(e, "proposeSettlementAction");
  }
}

export async function voteAction(payload: z.input<typeof voteSchema>): Promise<ActionResult & { status?: string }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = voteSchema.parse(payload);
    const status = await castVote(prisma, { userId: user.id, ...d });
    revalidatePath("/", "layout");
    return { ok: true, status };
  } catch (e) {
    return fail(e, "voteAction");
  }
}

export async function disputeAction(payload: z.input<typeof disputeSchema>): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = disputeSchema.parse(payload);
    await flagDispute(prisma, { userId: user.id, ...d });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e, "disputeAction");
  }
}

export async function clearDisputeAction(betId: string): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await clearDispute(prisma, { userId: user.id, betId: zId.parse(betId) });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e, "clearDisputeAction");
  }
}

export async function reopenAction(betId: string): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    await reopenBet(prisma, { userId: user.id, betId: zId.parse(betId) });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e, "reopenAction");
  }
}

export async function voidAction(betId: string): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await voidBet(prisma, { userId: user.id, betId: zId.parse(betId) });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e, "voidAction");
  }
}

export async function markPaidAction(transferIds: string[]): Promise<ActionResult & { count?: number }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = paidSchema.parse({ transferIds });
    const count = await markPaid(prisma, { userId: user.id, transferIds: d.transferIds });
    revalidatePath("/", "layout");
    return { ok: true, count };
  } catch (e) {
    return fail(e, "markPaidAction");
  }
}

export async function unmarkPaidAction(transferIds: string[]): Promise<ActionResult & { count?: number }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = paidSchema.parse({ transferIds });
    const count = await unmarkPaid(prisma, { userId: user.id, transferIds: d.transferIds });
    revalidatePath("/", "layout");
    return { ok: true, count };
  } catch (e) {
    return fail(e, "unmarkPaidAction");
  }
}

export async function markBadgesSeenAction(badgeIds?: string[]): Promise<void> {
  const user = await getCurrentUser();
  if (!user) return;
  const ids = z.array(z.string().min(1).max(64)).max(50).optional().safeParse(badgeIds);
  if (!ids.success) return;
  await prisma.userBadge.updateMany({
    where: { userId: user.id, seen: false, ...(ids.data ? { badge: { in: ids.data } } : {}) },
    data: { seen: true },
  });
}

// ---------------- Rivalry links + lead moments (DIRECTION §4.15) ----------------

/**
 * Share a rivalry: reuse the viewer's live /r/{token} link to `friendId` or mint one. The token is
 * only ever created here, on a Share tap. Returns the absolute page URL and the square card path.
 */
export async function shareRivalryAction(friendId: string): Promise<{ url?: string; imageUrl?: string; error?: string }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const id = zId.parse(friendId);
    const token = await ensureRivalryLink(prisma, user.id, id);
    const r = await rivalryGames(prisma, user.id, id);
    revalidatePath(`/rivals/${id}`);
    return { url: await absoluteUrl(rivalryLinkPath(token)), imageUrl: rivalryCardPath(token, "square", r) };
  } catch (e) {
    return fail(e, "shareRivalryAction");
  }
}

/** Either player kills every live link between the two of them; the page and cards 404 after. */
export async function revokeRivalryLinksAction(friendId: string): Promise<ActionResult & { count?: number }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const id = zId.parse(friendId);
    const count = await revokeRivalryLinks(prisma, user.id, id);
    revalidatePath(`/rivals/${id}`);
    return { ok: true, count };
  } catch (e) {
    return fail(e, "revokeRivalryLinksAction");
  }
}

/** The one-time lead moment opened: mark it seen for this user on every device. Silent on bad input. */
export async function markLeadMomentSeenAction(eventKey: string): Promise<void> {
  try {
    await assertSameOrigin();
  } catch {
    return;
  }
  const user = await getCurrentUser();
  if (!user || typeof eventKey !== "string") return;
  await markLeadSeen(prisma, user.id, eventKey.slice(0, 200));
}

// ---------------- Notification settings ----------------

/** Per-type push toggle (settings). zod-validated; same-origin enforced by requireUser(). */
export async function setPushPrefAction(payload: z.input<typeof pushPrefSchema>): Promise<ActionResult & { push?: boolean }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const r = await setPushPref(prisma, user.id, pushPrefSchema.parse(payload));
    revalidatePath("/settings");
    return { ok: true, push: r.push };
  } catch (e) {
    return fail(e, "setPushPrefAction");
  }
}

// ---------------- Groups ----------------

export async function createGroupAction(fd: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/groups");
  await assertSameOrigin();
  const parsed = groupSchema.safeParse(form(fd));
  if (!parsed.success) redirect("/groups?error=name");
  try {
    await enforce("write", user.id);
  } catch {
    redirect("/groups?error=rate");
  }
  let code = randomCode(8);
  while (await prisma.group.findUnique({ where: { inviteCode: code } })) code = randomCode(8);
  const { name, iconKey } = parsed.data;
  const g = await prisma.group.create({ data: { name, iconKey, inviteCode: code, members: { create: { userId: user.id } } } });
  await prisma.activity.create({ data: { type: "GROUP_CREATED", text: `started ${name}`, userId: user.id, groupId: g.id } });
  await awardBadges(prisma, user.id);
  redirect(`/groups/${g.id}?new=1`);
}

/** Change a group's mark (D8). Any member can; the key is checked against the curated set. */
export async function updateGroupAction(fd: FormData) {
  const parsed = groupUpdateSchema.safeParse(form(fd));
  if (!parsed.success) redirect("/groups");
  const { groupId, iconKey } = parsed.data;
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/groups/${groupId}`);
  await assertSameOrigin();
  const member = await prisma.groupMember.findUnique({ where: { userId_groupId: { userId: user.id, groupId } } });
  if (!member) redirect("/groups");
  try {
    await enforce("write", user.id);
  } catch {
    redirect(`/groups/${groupId}?error=rate`);
  }
  await prisma.group.update({ where: { id: groupId }, data: { iconKey } });
  revalidatePath("/groups");
  redirect(`/groups/${groupId}`);
}

export async function joinGroupAction(fd: FormData) {
  const code = inviteCodeSchema.safeParse(fd.get("code"));
  if (!code.success) redirect("/groups?error=invite");
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/join/${code.data}`);
  await assertSameOrigin();
  const g = await prisma.group.findUnique({ where: { inviteCode: code.data } });
  if (!g) redirect("/groups?error=invite");
  await addGroupMember(user.id, g);
  redirect(`/groups/${g.id}`);
}
