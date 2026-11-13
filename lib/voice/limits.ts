import "server-only";
import { RateLimitError, enforce, rateLimit } from "../ratelimit";

/**
 * Gates shared by POST /api/voice-bet and POST /api/transcribe (PRD: sign-in, 20 calls per user per
 * hour, and a global daily cap so a public link cannot run up the bill).
 *
 * Per user: LIMITS.voice / LIMITS.transcribe in lib/ratelimit.ts (20 per hour each).
 * Global: VOICE_GLOBAL_DAILY_CAP calls per rolling 24h across both routes and every user
 * (default 5000; 0 turns model-backed voice off).
 */
export const DEFAULT_VOICE_GLOBAL_DAILY_CAP = 5000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function voiceGlobalDailyCap(): number {
  const raw = process.env.VOICE_GLOBAL_DAILY_CAP;
  if (raw == null || raw.trim() === "") return DEFAULT_VOICE_GLOBAL_DAILY_CAP;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.min(1_000_000, Math.floor(n)) : DEFAULT_VOICE_GLOBAL_DAILY_CAP;
}

export type VoiceGate = "ok" | "user_limit" | "global_cap";

/** Count one call for this user and for the whole app. The user's hourly limit is checked first. */
export async function voiceGate(kind: "voice" | "transcribe", userId: string): Promise<VoiceGate> {
  try {
    await enforce(kind, userId);
  } catch (e) {
    if (e instanceof RateLimitError) return "user_limit";
    throw e;
  }
  const global = await rateLimit("voice:global", voiceGlobalDailyCap(), DAY_MS);
  return global.ok ? "ok" : "global_cap";
}

export const VOICE_USER_LIMIT_COPY = "That's a lot of bets for one hour. Try again in a bit.";
