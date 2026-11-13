import { NextResponse } from "next/server";
import { withSafeRoute } from "@/lib/api";
import { cronAuthorized } from "@/lib/cron-auth";
import { prisma } from "@/lib/db";
import { runNotificationSender } from "@/lib/notify-send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Notification outbox sender (lib/notify-send.ts). Idempotent and safe to overlap, so any
 * scheduler can hit it every minute: `Authorization: Bearer $CRON_SECRET` (GET or POST).
 */
async function handle(req: Request): Promise<Response> {
  if (!cronAuthorized(req.headers.get("authorization")))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "cache-control": "no-store", "www-authenticate": "Bearer" } });
  const result = await runNotificationSender(prisma);
  return NextResponse.json({ ok: true, ...result }, { headers: { "cache-control": "no-store" } });
}

export const GET = withSafeRoute("GET /api/cron/notifications", handle);
export const POST = withSafeRoute("POST /api/cron/notifications", handle);
