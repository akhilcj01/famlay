"use server";

import { revalidatePath } from "next/cache";
import { LICENSED } from "@/lib/books/odds";
import { redirect } from "next/navigation";
import { z } from "zod";
import { booksAccessOf, booksOf, burnPasswordCheck, createSession, destroySession, getCurrentUser, hashPassword, regionOf, verifyPassword } from "@/lib/auth";
import { buildParlay, cleanRequest, type ParlayRequest, type ReasonedParlay, parlayStarts, PARLAY_LEAGUES, type ParlayLeague } from "@/lib/advisor/build-parlay";
import { track } from "@/lib/analytics";
import { safeActionError } from "@/lib/api";
import { awardBadges } from "@/lib/badges";
import {
  BetError,
  castVote,
  clearDispute,
  counterLine,
  createBet,
  createParlay,
  flagDispute,
  markPaid,
  placePick,
  postLineUpdate,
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
import { ask, type Advice } from "@/lib/advisor/ask";
import { createAlert } from "@/lib/books/alerts";
import { createSlip } from "@/lib/books/slips";
import { placeFamPicks, recordShown } from "@/lib/advisor/fam-picks";
import { isState } from "@/lib/books/odds";
import { prisma } from "@/lib/db";
import { repriceForUpdate } from "@/lib/live-update";
import { demoLoginEnabled } from "@/lib/env";
import { ensureHoldNonceHash, readHoldNonceHash } from "@/lib/hold-cookie";
import { commitHold, createHold, invitePick, recordInviteSignup, resolveInviter, rotateShareToken } from "@/lib/invite";
import { noticeBetStep, recordNotices, selectInvitedToBet } from "@/lib/notify";
import { pushPrefSchema, setPushPref } from "@/lib/notify-prefs";
import { markLeadSeen } from "@/lib/lead-seen";
import { ensureRivalryLink, revokeRivalryLinks, rivalryCardPath, rivalryLinkPath } from "@/lib/rivalry-link";
import { rivalryGames } from "@/lib/stats";
import { absoluteUrl } from "@/lib/url";
import { RateLimitError, clientIp, enforce, rateLimit } from "@/lib/ratelimit";
import { sweepGames, syncAndNotify } from "@/lib/sports/sweep";
import type { GameSync } from "@/lib/sports/sync";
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
  lineUpdateSchema,
  paidSchema,
  parlaySchema,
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
    await track("signed_up", user.id, { via: /^\/join\//.test(d.next) ? "group_invite" : d.inviteSlug ? "bet_invite" : "direct" });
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
    await track("group_joined", userId, { via: "signup" });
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
    await enforce("authEmail", d.email.toLowerCase());
    next = d.next;
    // A username, or the email the account was made with.
    const user = await prisma.user.findUnique({ where: d.email.includes("@") ? { email: d.email } : { usernameKey: d.email.replace(/\s+/g, " ") } });
    const ok = user?.passwordHash ? await verifyPassword(d.password, user.passwordHash) : await burnPasswordCheck(d.password);
    if (!user || !ok) return { error: "Wrong username or password." };
    await createSession(user.id);
    await track("signed_in", user.id);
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
    await track("bet_created", user.id, { source: "form", stake_type: bet.stakeType, markets: d.markets.length, has_group: Boolean(bet.groupId), settle_mode: bet.settleMode });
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

export async function pickAction(payload: { outcomeId: string; localHour?: number; odds?: number }): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("pick", user.id);
    const d = pickSchema.parse(payload);
    await placePick(prisma, { userId: user.id, outcomeId: d.outcomeId, localHour: d.localHour, seenOdds: d.odds });
    await track("pick_locked", user.id);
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

/**
 * Build a parlay on a posted bet: one side on each of 2 to 8 of its lines. Makes the parlay line
 * (or reuses the one with the same legs) and locks the builder's pick on it in one transaction.
 */
export async function parlayAction(payload: z.input<typeof parlaySchema>): Promise<ActionResult & { odds?: number; reused?: boolean }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = parlaySchema.parse(payload);
    const r = await createParlay(prisma, { userId: user.id, betId: d.betId, legs: d.legs, localHour: d.localHour });
    const bet = await prisma.bet.findUnique({ where: { id: d.betId }, select: { stakeType: true } });
    // Counts and enums only: never a leg's text.
    await track("parlay_built", user.id, { legs: r.legs, stake_type: bet?.stakeType, reused: r.reused });
    revalidatePath("/", "layout");
    return { ok: true, odds: r.pick.odds, reused: r.reused };
  } catch (e) {
    return fail(e, "parlayAction");
  }
}

/**
 * Post a mid-game update ("halftime, 3-2 Colombia") that re-prices the bet's open lines. The model
 * call happens inside postLineUpdate before its transaction; with no key, a cap hit or a timeout the
 * math fallback prices it. Picks already locked keep their odds.
 */
export async function lineUpdateAction(payload: z.input<typeof lineUpdateSchema>): Promise<ActionResult & { moved?: number; summary?: string | null }> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = lineUpdateSchema.parse(payload);
    const r = await postLineUpdate(prisma, { userId: user.id, betId: d.betId, text: d.text, reprice: (input, o) => repriceForUpdate(input, { userId: o.userId }) });
    // The source and a count: never the update's text.
    await track("line_update_posted", user.id, { source: r.source, markets_moved: r.moved });
    revalidatePath("/", "layout");
    return { ok: true, moved: r.moved, summary: r.update.summary };
  } catch (e) {
    return fail(e, "lineUpdateAction");
  }
}

/**
 * Bring a bet that follows a real game up to date with the score. Any signed-in viewer's open page
 * calls this on a timer; one look per bet every 12 seconds is enough for everyone watching it.
 */
export async function syncGameAction(betId: string): Promise<GameSync> {
  try {
    const user = await getCurrentUser();
    const id = z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/).parse(betId);
    if (!user) return { changed: false, state: "none" };
    await assertSameOrigin();
    // Per person as well as per bet, so made-up ids cannot be used to hammer this.
    if (!(await rateLimit(`game-sync-by:${user.id}`, 30, 60_000)).ok) return { changed: false, state: "in" };
    const gate = await rateLimit(`game-sync:${id}`, 1, 8_000);
    // Someone else just looked: report "in" so this page keeps its timer and picks the change up on refresh.
    if (!gate.ok) return { changed: false, state: "in" };
    const r = await syncAndNotify(prisma, id);
    if (r.changed) revalidatePath("/", "layout");
    return r;
  } catch {
    return { changed: false, state: "none" };
  }
}

export async function settleAction(betId: string, results: Record<string, string>): Promise<ActionResult> {
  try {
    const user = await requireUser();
    await enforce("write", user.id);
    const d = settleSchema.parse({ betId, results });
    await settleBet(prisma, { userId: user.id, ...d });
    await track("bet_settled", user.id, { mode: "creator" });
    await noticeBetStep(prisma, { betId: d.betId, actorId: user.id, step: "settled" }).catch(() => 0);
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
    // A proposal can settle the bet at once (the proposer is the only one who has to agree).
    await noticeBetStep(prisma, { betId: d.betId, actorId: user.id, step: status === "ACCEPTED" ? "settled" : "proposed" }).catch(() => 0);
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
    if (status === "ACCEPTED") {
      await track("bet_settled", user.id, { mode: "vote" });
      const bet = await prisma.settleProposal.findUnique({ where: { id: d.proposalId }, select: { betId: true } });
      if (bet) await noticeBetStep(prisma, { betId: bet.betId, actorId: user.id, step: "settled" }).catch(() => 0);
    }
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
    await track("settle_disputed", user.id);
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
    await track("iou_marked_paid", user.id);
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

/**
 * Create a group. From /groups it lands on the new group. From /invite ("Get my invite link", hidden
 * `next=/invite`) it lands back on /invite with the QR up, and a user who already has a group just
 * goes there: a double tap never makes a second group.
 */
export async function createGroupAction(fd: FormData) {
  const fromInvite = fd.get("next") === "/invite";
  const back = fromInvite ? "/invite" : "/friends";
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=${back}`);
  await assertSameOrigin();
  const parsed = groupSchema.safeParse(form(fd));
  if (!parsed.success) redirect(`${back}?error=name`);
  try {
    await enforce("write", user.id);
  } catch {
    redirect(`${back}?error=rate`);
  }
  if (fromInvite && (await prisma.groupMember.count({ where: { userId: user.id } })) > 0) redirect("/invite");
  let code = randomCode(8);
  while (await prisma.group.findUnique({ where: { inviteCode: code } })) code = randomCode(8);
  const { name, iconKey } = parsed.data;
  // A double tap on Create sends the form twice: the same name from the same person seconds apart is the group just made.
  const twin = await prisma.group.findFirst({ where: { name, createdAt: { gt: new Date(Date.now() - 15_000) }, members: { some: { userId: user.id } } }, select: { id: true } });
  if (twin) redirect(fromInvite ? `/invite?g=${twin.id}` : `/groups/${twin.id}?new=1`);
  const g = await prisma.group.create({ data: { name, iconKey, inviteCode: code, members: { create: { userId: user.id } } } });
  await prisma.activity.create({ data: { type: "GROUP_CREATED", text: `started ${name}`, userId: user.id, groupId: g.id } });
  await awardBadges(prisma, user.id);
  await track("group_created", user.id, { via: fromInvite ? "invite_page" : "groups_page" });
  redirect(fromInvite ? `/invite?g=${g.id}` : `/groups/${g.id}?new=1`);
}

/** Change a group's mark (D8). Any member can; the key is checked against the curated set. */
export async function updateGroupAction(fd: FormData) {
  const parsed = groupUpdateSchema.safeParse(form(fd));
  if (!parsed.success) redirect("/friends");
  const { groupId, iconKey } = parsed.data;
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/groups/${groupId}`);
  await assertSameOrigin();
  const member = await prisma.groupMember.findUnique({ where: { userId_groupId: { userId: user.id, groupId } } });
  if (!member) redirect("/friends");
  try {
    await enforce("write", user.id);
  } catch {
    redirect(`/groups/${groupId}?error=rate`);
  }
  await prisma.group.update({ where: { id: groupId }, data: { iconKey } });
  revalidatePath("/groups");
  revalidatePath("/friends");
  redirect(`/groups/${groupId}`);
}

export async function joinGroupAction(fd: FormData) {
  const code = inviteCodeSchema.safeParse(fd.get("code"));
  if (!code.success) redirect("/friends?error=invite");
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/join/${code.data}`);
  await assertSameOrigin();
  // Codes are short: guessing them is limited per person.
  if (!(await rateLimit(`join:${user.id}`, 20, 60_000)).ok) redirect("/friends?error=rate");
  const g = await prisma.group.findUnique({ where: { inviteCode: code.data } });
  if (!g) redirect("/friends?error=invite");
  await addGroupMember(user.id, g);
  await track("group_joined", user.id, { via: "button" });
  redirect(`/groups/${g.id}`);
}

/**
 * Ask the advisor about a real game (lib/advisor/ask.ts). Signed-in only, a few questions a minute
 * per person, and the per-user daily AI cap applies on top. Never throws: a failure is an answer.
 */
export async function askAdvisorAction(input: { question: string; gameRef?: string | null; history?: { q: string; answer: string; facts: string[]; game: string | null }[] }): Promise<Advice> {
  const none = (answer: string): Advice => ({ game: null, live: false, answer, chance: null, read: null, facts: [], source: "facts" });
  try {
    const user = await getCurrentUser();
    if (!user) return none("Sign in to ask.");
    await assertSameOrigin();
    const zTurn = z.object({ q: z.string().max(400), answer: z.string().max(2500), facts: z.array(z.string().max(1200)).max(30), game: z.string().max(200).nullable() });
    const p = z.object({ question: z.string().trim().min(3).max(400), gameRef: z.string().max(120).nullish(), history: z.array(zTurn).max(6).optional() }).safeParse(input);
    if (!p.success) return none("Ask a question about a game, like: will the Chiefs score on this drive?");
    if ((await booksAccessOf(user.id)) !== "yes") return none("Sportsbook prices and advice are for people 21 and over.");
    const gate = await rateLimit(`advisor:${user.id}`, 6, 60_000);
    if (!gate.ok) return none("That is a lot of questions. Give it a minute.");
    const advice = await ask({ question: p.data.question, gameRef: p.data.gameRef ?? null, userId: user.id, history: p.data.history });
    // The picks Fam just showed this user, so their own record can say which they took and which they passed on.
    if (advice.legs?.length) await recordShown(prisma, user.id, advice.legs, advice.game === "Price gaps tonight" ? "edge" : "chat");
    return advice;
  } catch {
    return none("Something went wrong answering that. Try again.");
  }
}

/** A parlay built to what the signed-in user asked for (leagues, game lines or props, legs, risk), each leg with its reasons. */
export async function buildParlayAction(input: Partial<ParlayRequest>): Promise<{ ok: true; parlay: ReasonedParlay } | { ok: false; error: string }> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Sign in first." };
    await assertSameOrigin();
    if ((await booksAccessOf(user.id)) !== "yes") return { ok: false, error: "Sportsbook prices are for people 21 and over." };
    const gate = await rateLimit(`parlay:${user.id}`, 8, 60_000);
    if (!gate.ok) return { ok: false, error: "That is a lot of parlays. Give it a minute." };
    const parlay = await buildParlay(cleanRequest(input), { region: await regionOf(user.id), books: await booksOf(user.id), log: true });
    await recordShown(prisma, user.id, parlay.legs, "parlay");
    return { ok: true, parlay };
  } catch {
    return { ok: false, error: "Could not build that one. Try again." };
  }
}

/** When the coming games start for these leagues: the parlay builder's "When" choices. */
export async function parlayStartsAction(leagues: ParlayLeague[]): Promise<{ ok: true; starts: { at: string; games: number; leagues: string[] }[] } | { ok: false; error: string }> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Sign in first." };
    await assertSameOrigin();
    if ((await booksAccessOf(user.id)) !== "yes") return { ok: false, error: "Sportsbook prices are for people 21 and over." };
    const gate = await rateLimit(`parlay-starts:${user.id}`, 30, 60_000);
    if (!gate.ok) return { ok: false, error: "Give it a minute." };
    const keys = (Array.isArray(leagues) ? leagues : []).filter((k): k is ParlayLeague => PARLAY_LEAGUES.some((l) => l.key === k)).slice(0, PARLAY_LEAGUES.length);
    return { ok: true, starts: await parlayStarts(keys.length ? keys : ["nba"], { region: await regionOf(user.id), books: await booksOf(user.id) }) };
  } catch {
    return { ok: false, error: "Could not read the start times." };
  }
}

/** Save which sportsbooks the signed-in user has, so prices only come from those. All or none ticked means all. */
export async function setBooksAction(fd: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/lines");
  await assertSameOrigin();
  const keys = [...new Set(fd.getAll("book").map(String))].filter((k) => LICENSED.has(k)).slice(0, 40);
  await prisma.user.update({ where: { id: user.id }, data: { books: keys.length && keys.length < LICENSED.size ? keys.join(",") : null } });
  revalidatePath("/lines");
}

/** Save (or clear) the signed-in user's state, used only to open the right sportsbook site. */
export async function setRegionAction(fd: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/settings");
  await assertSameOrigin();
  const raw = String(fd.get("region") ?? "");
  await prisma.user.update({ where: { id: user.id }, data: { region: isState(raw) ? raw : null } });
  revalidatePath("/", "layout");
}

/**
 * Bring every open bet on a real game up to date (lib/sports/sweep.ts). Any signed-in page calls
 * this now and then; one sweep runs at a time across the whole app, so it costs the same whether
 * one person is on or fifty. Returns how many bets changed, so the page can refresh.
 */
export async function sweepGamesAction(): Promise<number> {
  try {
    const user = await getCurrentUser();
    if (!user) return 0;
    const gate = await rateLimit("game-sweep", 1, 45_000);
    if (!gate.ok) return 0;
    const r = await sweepGames(prisma, { limit: 30, budgetMs: 6_000 });
    if (r.changed || r.alerts) revalidatePath("/", "layout");
    return r.changed + r.alerts;
  } catch {
    return 0;
  }
}

/** Ask to be told when a line on the board reaches a price (lib/books/alerts.ts). */
export async function createPriceAlertAction(input: { sport: string; pickId: string; point: number | null; label: string; target: number }): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Sign in first." };
    await assertSameOrigin();
    const p = z.object({ sport: z.string().max(60), pickId: z.string().max(80), point: z.number().finite().nullable(), label: z.string().max(200), target: z.number().int() }).safeParse(input);
    if (!p.success) return { ok: false, error: "Pick a price like +150 or -110." };
    if ((await booksAccessOf(user.id)) !== "yes") return { ok: false, error: "Sportsbook prices are for people 21 and over." };
    const r = await createAlert(prisma, user.id, p.data);
    if (r.ok) revalidatePath("/lines");
    return r;
  } catch {
    return { ok: false, error: "Could not save that alert. Try again." };
  }
}

/** Remove one of the signed-in user's alerts. */
export async function removePriceAlertAction(fd: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/lines");
  await assertSameOrigin();
  const id = z.string().min(1).max(64).safeParse(fd.get("id"));
  if (id.success) await prisma.priceAlert.deleteMany({ where: { id: id.data, userId: user.id } });
  revalidatePath("/lines");
}

/** Log a bet placed at a sportsbook so the app can track what it is worth (lib/books/slips.ts). */
export async function createSlipAction(input: { sport: string; pickIds: string[]; book: string; stake: number }): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Sign in first." };
    await assertSameOrigin();
    const p = z.object({ sport: z.string().max(60), pickIds: z.array(z.string().max(80)).min(1).max(8), book: z.string().min(1).max(40), stake: z.number().finite() }).safeParse(input);
    if (!p.success) return { ok: false, error: "Enter what you staked, in dollars." };
    if ((await booksAccessOf(user.id)) !== "yes") return { ok: false, error: "Sportsbook prices are for people 21 and over." };
    const r = await createSlip(prisma, user.id, p.data);
    if (r.ok) revalidatePath("/lines");
    return r;
  } catch {
    return { ok: false, error: "Could not save that slip. Try again." };
  }
}

/** The signed-in user placed some of the Fam picks they were shown: log them as a slip, marked as Fam's (lib/advisor/fam-picks.ts). */
export async function placeFamPicksAction(input: { book: string; stake: number; legs: { key: string; price: number }[] }): Promise<ActionResult> {
  try {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Sign in first." };
    await assertSameOrigin();
    const p = z.object({ book: z.string().trim().min(1).max(40), stake: z.number().finite(), legs: z.array(z.object({ key: z.string().min(3).max(200), price: z.number().int() })).min(1).max(8) }).safeParse(input);
    if (!p.success) return { ok: false, error: "Say the book, what you staked and the price of each leg." };
    if ((await booksAccessOf(user.id)) !== "yes") return { ok: false, error: "Sportsbook prices are for people 21 and over." };
    const gate = await rateLimit(`fam-place:${user.id}`, 20, 60 * 60_000);
    if (!gate.ok) return { ok: false, error: "That is a lot of slips in an hour. Try again later." };
    const r = await placeFamPicks(prisma, user.id, p.data);
    if (r.ok) {
      revalidatePath("/lines");
      revalidatePath("/props/record");
      return { ok: true };
    }
    return r;
  } catch {
    return { ok: false, error: "Could not save that slip. Try again." };
  }
}

/** Stop tracking one of the signed-in user's slips. */
export async function removeSlipAction(fd: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/lines");
  await assertSameOrigin();
  const id = z.string().min(1).max(64).safeParse(fd.get("id"));
  if (id.success) await prisma.slip.deleteMany({ where: { id: id.data, userId: user.id } });
  revalidatePath("/lines");
}

/** An account with no date of birth on file confirms it belongs to someone 21 or older, once. */
export async function confirmBooksAgeAction() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/lines");
  await assertSameOrigin();
  // Only fills the gap for accounts with no date of birth; it can never override one that says under 21.
  await prisma.user.updateMany({ where: { id: user.id, dateOfBirth: null, booksAgeAt: null }, data: { booksAgeAt: new Date() } });
  revalidatePath("/", "layout");
}
