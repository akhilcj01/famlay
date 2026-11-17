import { NextResponse } from "next/server";
import { withSafeRoute } from "@/lib/api";
import { cronAuthorized } from "@/lib/cron-auth";
import { prisma } from "@/lib/db";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { loadBoxScores } from "@/lib/sports/box-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Stores finished games' box scores not yet stored (lib/sports/box-store.ts), newest first, for as
 * long as the time allows. Safe to run again and again: a stored game is never asked for twice.
 * `Authorization: Bearer $CRON_SECRET` (GET or POST).
 */
async function handle(req: Request): Promise<Response> {
  if (!cronAuthorized(req.headers.get("authorization")))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "cache-control": "no-store", "www-authenticate": "Bearer" } });
  const leagues = Object.keys(BOX_LEAGUES);
  const results = [];
  for (const league of leagues) results.push(await loadBoxScores(prisma, { league, budgetMs: 45_000 / leagues.length, maxGames: 60 }));
  return NextResponse.json({ ok: true, results }, { headers: { "cache-control": "no-store" } });
}

export const GET = withSafeRoute("GET /api/cron/boxscores", handle);
export const POST = withSafeRoute("POST /api/cron/boxscores", handle);
