import { NextResponse } from "next/server";
import { withSafeRoute } from "@/lib/api";
import { cronAuthorized } from "@/lib/cron-auth";
import { prisma } from "@/lib/db";
import { sweepGames } from "@/lib/sports/sweep";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Brings every open bet on a real game up to date and settles the finished ones
 * (lib/sports/sweep.ts). Idempotent and safe to overlap, so any scheduler can hit it as often as
 * every minute: `Authorization: Bearer $CRON_SECRET` (GET or POST).
 */
async function handle(req: Request): Promise<Response> {
  if (!cronAuthorized(req.headers.get("authorization")))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "cache-control": "no-store", "www-authenticate": "Bearer" } });
  const result = await sweepGames(prisma, { limit: 200, budgetMs: 45_000 });
  return NextResponse.json({ ok: true, ...result }, { headers: { "cache-control": "no-store" } });
}

export const GET = withSafeRoute("GET /api/cron/games", handle);
export const POST = withSafeRoute("POST /api/cron/games", handle);
