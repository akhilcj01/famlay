import { NextResponse } from "next/server";
import { withSafeRoute } from "@/lib/api";
import { snapshotBoard } from "@/lib/advisor/calls";
import { cronAuthorized } from "@/lib/cron-auth";
import { prisma } from "@/lib/db";
import { refreshDepth } from "@/lib/sports/roster-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The afternoon job: read every team's depth chart again (positions and who is listed to start),
 * then write down the priced board for tonight with the latest injury report folded in. Lines
 * already written down that day keep their first price. `Authorization: Bearer $CRON_SECRET`.
 */
async function handle(req: Request): Promise<Response> {
  if (!cronAuthorized(req.headers.get("authorization")))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "cache-control": "no-store", "www-authenticate": "Bearer" } });
  const started = Date.now();
  const depth = { nba: await refreshDepth(prisma, "nba"), nfl: await refreshDepth(prisma, "nfl") };
  const logged = Date.now() - started < 38_000 ? await snapshotBoard(prisma) : null;
  return NextResponse.json({ ok: true, depth, logged }, { headers: { "cache-control": "no-store" } });
}

export const GET = withSafeRoute("GET /api/cron/lineups", handle);
export const POST = withSafeRoute("POST /api/cron/lineups", handle);
