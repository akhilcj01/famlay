/**
 * Server-side "seen" for the one-time lead-change moment (DIRECTION §4.15 item 2): per user, not per
 * device, so the moment plays once across home, the rivalry page and the settled bet page, on every
 * phone. The key is LeadChangeEvent.id (`${friendId}:${betId}:${kind}`).
 */
import type { PrismaClient } from "@prisma/client";

export const LEAD_KEY_RE = /^[A-Za-z0-9_-]{1,64}:[A-Za-z0-9_-]{1,64}:(took_lead|tied|streak_milestone)$/;

/** The subset of `keys` this user hasn't seen. */
export async function unseenLeadKeys(db: PrismaClient, userId: string, keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  const seen = await db.leadMomentSeen.findMany({ where: { userId, eventKey: { in: keys } }, select: { eventKey: true } });
  const s = new Set(seen.map((x) => x.eventKey));
  return new Set(keys.filter((k) => !s.has(k)));
}

/** Idempotent. Returns false for a malformed key (nothing written). */
export async function markLeadSeen(db: PrismaClient, userId: string, key: string): Promise<boolean> {
  if (!LEAD_KEY_RE.test(key)) return false;
  try {
    await db.leadMomentSeen.upsert({ where: { userId_eventKey: { userId, eventKey: key } }, create: { userId, eventKey: key }, update: {} });
  } catch (e) {
    // Two devices opening the same moment at once: the other insert won, which is the same outcome.
    if ((e as { code?: string }).code !== "P2002") throw e;
  }
  return true;
}
