/**
 * Web Push transport (Push API + VAPID via the `web-push` package) and the platform rules from
 * team/research/notification-catalog.md ("Web push feasibility").
 *
 * - v1 channels are the in-app inbox (always) plus web push. No email, no SMS.
 * - iOS/iPadOS 16.4+ only delivers web push to a Home Screen web app (display-mode standalone).
 *   A Safari tab on iOS gets in-app only, plus a quiet "Add to Home Screen" hint.
 * - No VAPID keys in the environment means no push at all (in-app still works).
 */
import webpush from "web-push";

export { isIosUserAgent, pushAllowedOn } from "./push-platform";

export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushPayload = { title: string; body: string; link: string; ids: string[]; tag: string };
/** ok: delivered to the push service. gone: the subscription is dead (404/410), delete it. */
export type PushResult = "ok" | "gone" | "error";
export type PushTransport = (target: PushTarget, payload: PushPayload) => Promise<PushResult>;

export type VapidConfig = { publicKey: string; privateKey: string; subject: string };

export function vapidFromEnv(e: NodeJS.ProcessEnv = process.env): VapidConfig | null {
  const publicKey = e.VAPID_PUBLIC_KEY?.trim();
  const privateKey = e.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) return null;
  const subject = e.VAPID_SUBJECT?.trim() || "mailto:notifications@callit.invalid";
  return { publicKey, privateKey, subject };
}

/** The real transport, or null when VAPID keys are missing (no push, in-app only). */
export function webPushTransport(vapid: VapidConfig | null = vapidFromEnv()): PushTransport | null {
  if (!vapid) return null;
  return async (target, payload) => {
    try {
      await webpush.sendNotification({ endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } }, JSON.stringify(payload), {
        vapidDetails: vapid,
        TTL: 60 * 60 * 12,
        urgency: "normal",
        topic: payload.tag.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || undefined,
      });
      return "ok";
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      return code === 404 || code === 410 ? "gone" : "error";
    }
  };
}
