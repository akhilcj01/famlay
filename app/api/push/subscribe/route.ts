import { NextResponse } from "next/server";
import { z } from "zod";
import { guardedJson, withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { resolveTz } from "@/lib/notify-send";
import { isIosUserAgent, pushAllowedOn } from "@/lib/push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const subscribeSchema = z.object({
  subscription: z.object({
    endpoint: z.url().max(1000).refine((u) => u.startsWith("https://"), "Push endpoint must be https"),
    keys: z.object({ p256dh: z.string().min(16).max(200), auth: z.string().min(8).max(100) }),
  }),
  /** display-mode: standalone (Home Screen web app) */
  standalone: z.boolean(),
  /** client-side iOS hint (iPadOS reports a Mac UA; the client checks touch points) */
  ios: z.boolean().optional(),
  tz: z.string().max(64).optional(),
});

/**
 * Save this browser's Web Push subscription. iOS/iPadOS only gets push as an installed Home Screen
 * web app (16.4+): a Safari-tab subscription is refused with `inAppOnly` and nothing is stored.
 */
export const POST = withSafeRoute("POST /api/push/subscribe", async (req: Request) => {
  const g = await guardedJson(req, subscribeSchema, "write");
  if (g.res) return g.res;
  const ua = req.headers.get("user-agent");
  const ios = isIosUserAgent(ua) || g.data.ios === true;
  if (g.data.tz && resolveTz(g.data.tz) === g.data.tz) await prisma.user.update({ where: { id: g.user.id }, data: { tz: g.data.tz } });
  if (!pushAllowedOn({ ios, standalone: g.data.standalone })) return NextResponse.json({ ok: false, inAppOnly: true, reason: "ios_not_installed" });
  const { endpoint, keys } = g.data.subscription;
  const row = { userId: g.user.id, p256dh: keys.p256dh, auth: keys.auth, userAgent: ua?.slice(0, 300) ?? null, ios, standalone: g.data.standalone, failCount: 0 };
  await prisma.pushSubscription.upsert({ where: { endpoint }, create: { endpoint, ...row }, update: row });
  return NextResponse.json({ ok: true });
});

const unsubscribeSchema = z.object({ endpoint: z.string().max(1000) });

/** Forget this browser's subscription (only the caller's own). */
export const DELETE = withSafeRoute("DELETE /api/push/subscribe", async (req: Request) => {
  const g = await guardedJson(req, unsubscribeSchema, "write");
  if (g.res) return g.res;
  const { count } = await prisma.pushSubscription.deleteMany({ where: { endpoint: g.data.endpoint, userId: g.user.id } });
  return NextResponse.json({ ok: true, removed: count });
});
