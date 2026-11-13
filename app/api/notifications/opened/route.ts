import { NextResponse } from "next/server";
import { z } from "zod";
import { guardedJson, withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { markOpened } from "@/lib/notify-send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ ids: z.array(z.string().min(1).max(40)).min(1).max(50) });

/** Push click (from the service worker): mark the user's own notifications opened. */
export const POST = withSafeRoute("POST /api/notifications/opened", async (req: Request) => {
  const g = await guardedJson(req, schema, "write");
  if (g.res) return g.res;
  const opened = await markOpened(prisma, g.user.id, g.data.ids);
  return NextResponse.json({ ok: true, opened });
});
