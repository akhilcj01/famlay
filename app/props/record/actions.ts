"use server";

import { redirect } from "next/navigation";
import { addTips, cleanHandle } from "@/lib/advisor/tipsters";
import { booksAccessOf, getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { rateLimit } from "@/lib/ratelimit";

/** Track someone's picks: their handle and the lines they posted, pasted in. */
export async function trackPicksAction(form: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/props/record");
  if ((await booksAccessOf(user.id)) !== "yes") redirect("/props");
  const handle = cleanHandle(String(form.get("handle") ?? ""));
  const text = String(form.get("picks") ?? "").slice(0, 2000);
  if (handle.length < 2 || text.trim().length < 5) redirect("/props/record?err=empty");
  if (!(await rateLimit(`tips:${user.id}`, 20, 60 * 60_000)).ok) redirect("/props/record?err=busy");
  const count = await prisma.tipster.count({ where: { userId: user.id } });
  const tipster = await prisma.tipster.findUnique({ where: { userId_handle: { userId: user.id, handle } } });
  if (!tipster && count >= 30) redirect("/props/record?err=many");
  const t = tipster ?? (await prisma.tipster.create({ data: { userId: user.id, handle } }));
  const taken = await addTips(t.id, text);
  const ok = taken.filter((x) => x.ok).length;
  const missed = taken.filter((x) => !x.ok).map((x) => `${x.said}: ${x.why}`);
  const q = new URLSearchParams({ who: t.id, added: String(ok) });
  if (!taken.length) q.set("err", "unread");
  if (missed.length) q.set("missed", missed.slice(0, 4).join("|").slice(0, 600));
  redirect(`/props/record?${q.toString()}`);
}

/** Stop tracking someone. Their graded lines go with them. */
export async function untrackAction(form: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/props/record");
  const id = String(form.get("id") ?? "");
  const t = await prisma.tipster.findFirst({ where: { id, userId: user.id } });
  if (t) {
    await prisma.propCall.deleteMany({ where: { source: `tip:${t.id}` } });
    await prisma.tipster.delete({ where: { id: t.id } });
  }
  redirect("/props/record");
}
