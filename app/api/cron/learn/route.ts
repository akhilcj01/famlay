import { NextResponse } from "next/server";
import { withSafeRoute } from "@/lib/api";
import { learnNow } from "@/lib/advisor/calls";
import { cronAuthorized } from "@/lib/cron-auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The morning job (lib/advisor/calls.ts): grade yesterday's player lines from the stored box
 * scores, refit the weights Fam's own chance is built with, and write down today's priced board.
 * Runs after the box scores job. Safe to run again. `Authorization: Bearer $CRON_SECRET`.
 */
async function handle(req: Request): Promise<Response> {
  if (!cronAuthorized(req.headers.get("authorization")))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "cache-control": "no-store", "www-authenticate": "Bearer" } });
  const result = await learnNow(prisma);
  return NextResponse.json({ ok: true, ...result }, { headers: { "cache-control": "no-store" } });
}

export const GET = withSafeRoute("GET /api/cron/learn", handle);
export const POST = withSafeRoute("POST /api/cron/learn", handle);
