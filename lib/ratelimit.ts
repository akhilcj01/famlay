import "server-only";
import { headers } from "next/headers";
import { prisma } from "./db";

/**
 * DB-backed sliding-window limiter, so limits hold across serverless instances without Redis.
 */
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<{ ok: boolean; remaining: number }> {
  if (limit <= 0) return { ok: false, remaining: 0 };
  const since = new Date(Date.now() - windowMs);
  // Written first, counted after: requests sent at the same moment all see each other's hit, so a
  // burst cannot slip under the limit together. One that lands over the limit takes its hit back.
  const mine = await prisma.rateHit.create({ data: { key }, select: { id: true } });
  const used = (await prisma.rateHit.count({ where: { key, createdAt: { gte: since } } })) - 1;
  if (used >= limit) {
    await prisma.rateHit.delete({ where: { id: mine.id } }).catch(() => {});
    return { ok: false, remaining: 0 };
  }
  if (Math.random() < 0.01) {
    // Opportunistic cleanup of anything older than the longest window we use (1 day).
    prisma.rateHit.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 2 * 86400_000) } } }).catch(() => {});
  }
  return { ok: true, remaining: limit - used - 1 };
}

export const LIMITS = {
  /** generic writes: create bet, propose line, votes, group actions */
  write: { limit: 40, windowMs: 60_000 },
  pick: { limit: 30, windowMs: 60_000 },
  /** logged-out invite holds per IP (a side tap on /b/{slug}?s={token}) */
  hold: { limit: 20, windowMs: 60_000 },
  /** sign in / sign up attempts per IP */
  // Per network, not per person: friends signing up on one wifi share this allowance.
  auth: { limit: 40, windowMs: 15 * 60_000 },
  /** odds/parse requests (cached or not) per user, on top of the AI daily cap */
  lines: { limit: 20, windowMs: 60_000 },
  /** voice-to-bet parses (POST /api/voice-bet) per user per hour; a global daily cap sits on top (lib/voice/limits.ts) */
  voice: { limit: 40, windowMs: 60 * 60_000 },
  /** audio uploads (POST /api/transcribe) per user per hour */
  transcribe: { limit: 20, windowMs: 60 * 60_000 },
  /** live-update streams opened per network per minute (each one is held open for most of a minute) */
  live: { limit: 40, windowMs: 60_000 },
  /** sign-in attempts against one email, whatever network they come from */
  authEmail: { limit: 12, windowMs: 15 * 60_000 },
} as const;

export class RateLimitError extends Error {
  constructor(message = "Slow down a sec and try again.") {
    super(message);
  }
}

export async function enforce(kind: keyof typeof LIMITS, who: string) {
  const { limit, windowMs } = LIMITS[kind];
  const r = await rateLimit(`${kind}:${who}`, limit, windowMs);
  if (!r.ok) throw new RateLimitError(kind === "auth" || kind === "authEmail" ? "Too many attempts. Try again in a few minutes." : undefined);
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}
