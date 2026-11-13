"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearCurrentUser, getCurrentUser, setCurrentUser } from "@/lib/auth";
import { BetError, createBet, placePick, settleBet, voidBet } from "@/lib/bets";
import { prisma } from "@/lib/db";
import type { BetInput, Market, Research } from "@/lib/odds/types";
import { randomCode } from "@/lib/util";

type Result = { error?: string } | undefined;

const safeNext = (n: unknown) => (typeof n === "string" && n.startsWith("/") && !n.startsWith("//") ? n : "/");

export async function joinAction(formData: FormData) {
  const username = String(formData.get("username") ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .slice(0, 20);
  const emoji = String(formData.get("emoji") ?? "😎").slice(0, 8) || "😎";
  const next = safeNext(formData.get("next"));
  if (username.length < 2) redirect(`/welcome?error=name&next=${encodeURIComponent(next)}`);

  const all = await prisma.user.findMany({ select: { id: true, username: true } });
  const existing = all.find((u) => u.username.toLowerCase() === username.toLowerCase());
  let id = existing?.id;
  if (!id) {
    const u = await prisma.user.create({ data: { username, emoji } });
    await prisma.activity.create({ data: { type: "JOINED", text: "joined", userId: u.id } });
    id = u.id;
  }
  await setCurrentUser(id);
  redirect(next);
}

export async function switchUserAction(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const u = await prisma.user.findUnique({ where: { id } });
  if (u) await setCurrentUser(u.id);
  redirect(safeNext(formData.get("next")));
}

export async function signOutAction() {
  await clearCurrentUser();
  redirect("/welcome");
}

async function requireUser() {
  const u = await getCurrentUser();
  if (!u) throw new BetError("Pick a username first");
  return u;
}

function fail(e: unknown): Result {
  if (e instanceof BetError) return { error: e.message };
  console.error(e);
  return { error: "Something went wrong" };
}

export async function createBetAction(payload: {
  title: string;
  input: BetInput;
  markets: Market[];
  why: string[];
  research: Research | null;
  source: string;
  stakeType: string;
  stakeAmount: number;
  vig: number;
  groupId: string | null;
}): Promise<{ error?: string; slug?: string }> {
  try {
    const user = await requireUser();
    const bet = await createBet(prisma, { ...payload, creatorId: user.id });
    revalidatePath("/");
    return { slug: bet.slug };
  } catch (e) {
    return fail(e) ?? {};
  }
}

export async function pickAction(outcomeId: string): Promise<Result> {
  try {
    const user = await requireUser();
    await placePick(prisma, { userId: user.id, outcomeId });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e);
  }
}

export async function settleAction(betId: string, results: Record<string, string>): Promise<Result> {
  try {
    const user = await requireUser();
    await settleBet(prisma, { userId: user.id, betId, results });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e);
  }
}

export async function voidAction(betId: string): Promise<Result> {
  try {
    const user = await requireUser();
    await voidBet(prisma, { userId: user.id, betId });
    revalidatePath("/", "layout");
  } catch (e) {
    return fail(e);
  }
}

export async function createGroupAction(formData: FormData) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/groups");
  const name = String(formData.get("name") ?? "").trim().slice(0, 40);
  const emoji = String(formData.get("emoji") ?? "🏆").slice(0, 8) || "🏆";
  if (name.length < 2) redirect("/groups?error=name");
  let code = randomCode(8);
  while (await prisma.group.findUnique({ where: { inviteCode: code } })) code = randomCode(8);
  const g = await prisma.group.create({
    data: { name, emoji, inviteCode: code, members: { create: { userId: user.id } } },
  });
  await prisma.activity.create({ data: { type: "GROUP_CREATED", text: `started ${emoji} ${name}`, userId: user.id, groupId: g.id } });
  redirect(`/groups/${g.id}?new=1`);
}

export async function joinGroupAction(formData: FormData) {
  const code = String(formData.get("code") ?? "");
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/join/${code}`);
  const g = await prisma.group.findUnique({ where: { inviteCode: code } });
  if (!g) redirect("/groups?error=invite");
  const exists = await prisma.groupMember.findUnique({ where: { userId_groupId: { userId: user.id, groupId: g.id } } });
  if (!exists) {
    await prisma.groupMember.create({ data: { userId: user.id, groupId: g.id } });
    await prisma.activity.create({ data: { type: "GROUP_JOINED", text: `joined ${g.emoji} ${g.name}`, userId: user.id, groupId: g.id } });
  }
  redirect(`/groups/${g.id}`);
}
