/**
 * Notification selection for the activation flow (team/research/activation-spec.md §4,
 * notification-catalog.md). Only three catalog types are used here: `invited_to_bet`,
 * `friend_joined`, `other_side_taken`. No new types, no same-side push, no "finish signing up"
 * or cold-start nags.
 *
 * Selection is pure (testable without a DB); `recordNotices` writes the outbox, idempotent on each
 * type's dedupe key ("once per …" caps). Delivery (web push, quiet hours, 120 s grouping, backoff)
 * lives in lib/notify-send.ts.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { fmtSideLabel } from "./market-view";

export const ACTIVATION_NOTICE_TYPES = ["invited_to_bet", "friend_joined", "other_side_taken", "result_proposed", "bet_settled"] as const;
export type ActivationNoticeType = (typeof ACTIVATION_NOTICE_TYPES)[number];

export type NoticeIntent = {
  userId: string;
  type: ActivationNoticeType;
  /** unique per the type's frequency cap */
  dedupeKey: string;
  title: string;
  body: string;
  link: string;
  /** display name of the friend who caused it (used when the sender coalesces a burst) */
  actor?: string;
  /** the bet question, for coalesced copy */
  question?: string;
};

/** Catalog limits: titles ≤ 30 chars, bodies ≤ 90, names ≤ 12, questions ≤ 40 (clip with an ellipsis). */
export const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
const name = (s: string) => clip(s, 12);
const question = (s: string) => clip(s, 40);

type BetRef = { id: string; slug: string; title: string; creatorId: string; status: string };

/**
 * `invited_to_bet`: a known user was invited (group add of a new bet / a recorded share target).
 * Once per (user, bet), only while the bet is OPEN and they have no pick. A copied link is not an
 * invite: callers never pass link-only recipients.
 */
export function selectInvitedToBet(a: { bet: BetRef; creatorName: string; invitees: string[]; pickedUserIds: string[] }): NoticeIntent[] {
  if (a.bet.status !== "OPEN") return [];
  const picked = new Set(a.pickedUserIds);
  return [...new Set(a.invitees)]
    .filter((u) => u !== a.bet.creatorId && !picked.has(u))
    .map((userId) => ({
      userId,
      type: "invited_to_bet" as const,
      dedupeKey: `invited_to_bet:${userId}:${a.bet.id}`,
      title: clip(`${name(a.creatorName)} invited you`, 30),
      body: clip(`${question(a.bet.title)}. Pick a side in two taps.`, 90),
      link: `/b/${a.bet.slug}`,
      actor: a.creatorName,
      question: a.bet.title,
    }));
}

/**
 * `friend_joined`: the invited friend completed sign-up. To the inviter only (the recorded inviter,
 * else the bet's creator); never a group blast. Once per (recipient, new user). Demo users and
 * self-invites don't count.
 */
export function selectFriendJoined(a: { newUser: { id: string; username: string; isDemo?: boolean }; inviterId: string | null }): NoticeIntent[] {
  if (!a.inviterId || a.inviterId === a.newUser.id || a.newUser.isDemo) return [];
  return [
    {
      userId: a.inviterId,
      type: "friend_joined",
      dedupeKey: `friend_joined:${a.inviterId}:${a.newUser.id}`,
      title: clip(`${name(a.newUser.username)} joined Famlay`, 30),
      body: "You're already on the same ledger. Open a line when you want.",
      link: `/rivals/${a.newUser.id}`,
      actor: a.newUser.username,
    },
  ];
}

/**
 * `other_side_taken`: someone locked a side on a market. Recipients are people already on the bet
 * whose side is now opposed: pickers of a different outcome on the same market, plus the creator
 * (with no pick on that market) when this is the first counterparty. Same-side joins get nothing.
 * Once per (user, market, opposing user).
 */
export function selectOtherSideTaken(a: {
  bet: BetRef;
  marketId: string;
  actor: { id: string; username: string };
  actorOutcomeId: string;
  actorSide: string;
  /** picks on this market *before* the actor's pick */
  priorPicks: { userId: string; outcomeId: string; side: string }[];
}): NoticeIntent[] {
  const out = new Map<string, string>(); // recipient -> their side
  for (const p of a.priorPicks) if (p.userId !== a.actor.id && p.outcomeId !== a.actorOutcomeId) out.set(p.userId, p.side);
  const creatorPicked = a.priorPicks.some((p) => p.userId === a.bet.creatorId);
  const firstCounterparty = !a.priorPicks.some((p) => p.userId !== a.bet.creatorId && p.userId !== a.actor.id);
  if (a.bet.creatorId !== a.actor.id && !creatorPicked && firstCounterparty) out.set(a.bet.creatorId, "");
  return [...out.entries()].map(([userId, side]) => ({
    userId,
    type: "other_side_taken" as const,
    dedupeKey: `other_side_taken:${userId}:${a.marketId}:${a.actor.id}`,
    title: clip(`${name(a.actor.username)} took the other side`, 30),
    body: side
      ? clip(`Your ${fmtSideLabel(side)} is live. Two sides, one ledger.`, 90)
      : clip(`${name(a.actor.username)} locked ${fmtSideLabel(a.actorSide)} on ${question(a.bet.title)}.`, 90),
    link: `/b/${a.bet.slug}`,
    actor: a.actor.username,
    question: a.bet.title,
  }));
}

type Db = PrismaClient | Prisma.TransactionClient;

/** Write intents to the outbox. Idempotent: a dedupe key that already exists is skipped. */
export async function recordNotices(db: Db, intents: NoticeIntent[]): Promise<number> {
  let n = 0;
  for (const i of intents) {
    if (!ACTIVATION_NOTICE_TYPES.includes(i.type)) continue;
    const existing = await db.notification.findUnique({ where: { dedupeKey: i.dedupeKey }, select: { id: true } });
    if (existing) continue;
    try {
      await db.notification.create({ data: { userId: i.userId, type: i.type, dedupeKey: i.dedupeKey, data: JSON.stringify({ title: i.title, body: i.body, link: i.link, actor: i.actor, question: i.question }) } });
      n++;
    } catch {
      // lost a race on the unique dedupe key: already recorded
    }
  }
  return n;
}

/**
 * `result_proposed` and `bet_settled`: the people on a bet hear when someone proposes its result (a
 * group-vote bet cannot settle until they confirm or dispute) and when it is settled. Everyone with
 * a pick, plus the creator, except whoever did it. Once per (user, proposal) and once per (user, bet).
 */
export async function noticeBetStep(db: PrismaClient, a: { betId: string; actorId: string; step: "proposed" | "settled" }): Promise<number> {
  const bet = await db.bet.findUnique({
    where: { id: a.betId },
    select: { id: true, slug: true, title: true, creatorId: true, status: true, picks: { select: { userId: true } } },
  });
  if (!bet) return 0;
  const actor = (await db.user.findUnique({ where: { id: a.actorId }, select: { username: true } }))?.username ?? "A friend";
  const to = [...new Set([bet.creatorId, ...bet.picks.map((p) => p.userId)])].filter((u) => u !== a.actorId);
  if (!to.length) return 0;
  if (a.step === "proposed") {
    if (bet.status !== "OPEN") return 0;
    const proposal = await db.settleProposal.findFirst({ where: { betId: bet.id, status: "OPEN" }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (!proposal) return 0;
    return recordNotices(
      db,
      to.map((userId) => ({
        userId,
        type: "result_proposed" as const,
        dedupeKey: `result_proposed:${userId}:${proposal.id}`,
        title: clip(`${name(actor)} called the result`, 30),
        body: clip(`${question(bet.title)}. Confirm it or dispute it.`, 90),
        link: `/b/${bet.slug}`,
        actor,
        question: bet.title,
      })),
    );
  }
  if (bet.status !== "SETTLED") return 0;
  return recordNotices(
    db,
    to.map((userId) => ({
      userId,
      type: "bet_settled" as const,
      dedupeKey: `bet_settled:${userId}:${bet.id}`,
      title: clip(`A bet is settled`, 30),
      body: clip(`${question(bet.title)}. See how it went and who owes who.`, 90),
      link: `/b/${bet.slug}`,
      actor,
      question: bet.title,
    })),
  );
}
