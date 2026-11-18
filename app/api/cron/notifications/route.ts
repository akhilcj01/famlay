import { NextResponse } from "next/server";
import { withSafeRoute } from "@/lib/api";
import { cronAuthorized } from "@/lib/cron-auth";
import { prisma } from "@/lib/db";
import { runAlerts } from "@/lib/advisor/alerts";
import { runNotificationSender } from "@/lib/notify-send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The frequent pass, run by an outside scheduler every 15 minutes (the free Vercel plan only runs its
 * own crons once a day): `Authorization: Bearer $CRON_SECRET` (GET or POST). First the betting alerts
 * (lib/advisor/alerts.ts), which read the free scoreboards and open the database only when something
 * is due, then the outbox sender (lib/notify-send.ts), only on passes that opened the database, so a
 * quiet pass costs the sleeping database nothing. Idempotent and safe to overlap.
 */
async function handle(req: Request): Promise<Response> {
  if (!cronAuthorized(req.headers.get("authorization")))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: { "cache-control": "no-store", "www-authenticate": "Bearer" } });
  const alerts = await runAlerts(prisma);
  const result = alerts.ran ? await runNotificationSender(prisma) : null;
  const { tick, ...made } = alerts;
  return NextResponse.json({ ok: true, due: { picks: tick.picks, outs: tick.outs, live: tick.live, results: tick.results, hourly: tick.hourly }, ...made, sent: result }, { headers: { "cache-control": "no-store" } });
}

export const GET = withSafeRoute("GET /api/cron/notifications", handle);
export const POST = withSafeRoute("POST /api/cron/notifications", handle);
