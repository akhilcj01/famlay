import { NextResponse } from "next/server";
import { withSafeRoute } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { markOpened, parseData } from "@/lib/notify-send";
import { absoluteUrl } from "@/lib/url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Inbox tap: mark the row opened (counts against push backoff) and follow its in-app deep link. */
export const GET = withSafeRoute("GET /inbox/open/[id]", async (_req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.redirect(await absoluteUrl("/welcome?next=/inbox"), 303);
  const row = await prisma.notification.findFirst({ where: { id, userId: user.id }, select: { id: true, data: true } });
  if (!row) return NextResponse.redirect(await absoluteUrl("/inbox"), 303);
  await markOpened(prisma, user.id, [row.id]);
  return NextResponse.redirect(await absoluteUrl(parseData(row.data).link), 303);
});
