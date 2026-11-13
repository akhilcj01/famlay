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
  unmarkPaid,
  voidBet,
  withdrawLine,
} from "@/lib/bets";
import { prisma } from "@/lib/db";
import { demoLoginEnabled } from "@/lib/env";
import { RateLimitError, clientIp, enforce } from "@/lib/ratelimit";
import { CsrfError, assertSameOrigin } from "@/lib/security";
import { randomCode } from "@/lib/util";
import {
  counterLineSchema,
  createBetSchema,
  disputeSchema,
  firstError,
  groupSchema,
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

export type ActionResult = { error?: string; ok?: boolean; /** support ref for an unexpected error */ ref?: string } | undefined;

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
    if (byEmail) return { error: "That email already has an account. Sign in instead." };
    if (byName) return { error: "That username is taken." };
    const user = await prisma.user.create({
      data: { email: d.email, passwordHash: await hashPassword(d.password), username: d.username, usernameKey, emoji: d.emoji },
    });
    await prisma.activity.create({ data: { type: "JOINED", text: "joined", userId: user.id } });
    await createSession(user.id);
  } catch (e) {
    return fail(e, "signUpAction");
  }
  redirect(next);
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
    revalidatePath("/");
    return { slug: bet.slug };
  } catch (e) {
    return fail(e, "createBetAction");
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
  const { name, emoji } = parsed.data;
  const g = await prisma.group.create({ data: { name, emoji, inviteCode: code, members: { create: { userId: user.id } } } });
  await prisma.activity.create({ data: { type: "GROUP_CREATED", text: `started ${emoji} ${name}`, userId: user.id, groupId: g.id } });
  await awardBadges(prisma, user.id);
  redirect(`/groups/${g.id}?new=1`);
}

export async function joinGroupAction(fd: FormData) {
  const code = inviteCodeSchema.safeParse(fd.get("code"));
  if (!code.success) redirect("/groups?error=invite");
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/join/${code.data}`);
  await assertSameOrigin();
  const g = await prisma.group.findUnique({ where: { inviteCode: code.data } });
  if (!g) redirect("/groups?error=invite");
  const exists = await prisma.groupMember.findUnique({ where: { userId_groupId: { userId: user.id, groupId: g.id } } });
  if (!exists) {
    await prisma.groupMember.create({ data: { userId: user.id, groupId: g.id } });
    await prisma.activity.create({ data: { type: "GROUP_JOINED", text: `joined ${g.emoji} ${g.name}`, userId: user.id, groupId: g.id } });
  }
  redirect(`/groups/${g.id}`);
}
