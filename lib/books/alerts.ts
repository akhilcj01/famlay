import "server-only";
import type { PrismaClient } from "@prisma/client";
import { eventsAtNoCost } from "./feed";
import { alertHit, american, boardOf, validTarget } from "./odds";

/**
 * Price alerts: "tell me when the Chiefs get to +150 anywhere". A check never buys odds: it reads
 * the last prices the app already has, plus the free exchange, so an alert fires when either moves.
 * A fired alert leaves one inbox note and is not checked again; an alert whose game is long gone is
 * cleared.
 */
export const MAX_ALERTS = 10;
const STALE_DAYS = 10;

export type NewAlert = { sport: string; pickId: string; point: number | null; label: string; target: number };

export async function createAlert(db: PrismaClient, userId: string, a: NewAlert): Promise<{ ok: true } | { ok: false; error: string }> {
  const m = /^([0-9a-f]{32}):(h2h|spreads|totals):(home|away|draw|over|under)$/.exec(a.pickId);
  if (!m || !/^[a-z0-9_]{3,60}$/.test(a.sport) || !validTarget(a.target)) return { ok: false, error: "Pick a price like +150 or -110." };
  const label = a.label.replace(/\s+/g, " ").trim().slice(0, 120);
  if (!label) return { ok: false, error: "Pick a line first." };
  const pending = await db.priceAlert.count({ where: { userId, firedAt: null } });
  if (pending >= MAX_ALERTS) return { ok: false, error: `You can have ${MAX_ALERTS} alerts waiting. Remove one first.` };
  const same = await db.priceAlert.findFirst({ where: { userId, firedAt: null, pickId: a.pickId }, select: { id: true } });
  const data = { sport: a.sport, eventId: m[1], pickId: a.pickId, point: a.point, label, target: a.target };
  if (same) await db.priceAlert.update({ where: { id: same.id }, data });
  else await db.priceAlert.create({ data: { userId, ...data } });
  return { ok: true };
}

/** Check every waiting alert against current prices. Returns how many fired. Never throws. */
export async function checkAlerts(db: PrismaClient, at = new Date()): Promise<number> {
  let fired = 0;
  try {
    const waiting = await db.priceAlert.findMany({ where: { firedAt: null }, orderBy: { createdAt: "asc" }, take: 300 });
    const sports = [...new Set(waiting.map((w) => w.sport))];
    for (const sport of sports) {
      const board = boardOf(await eventsAtNoCost(sport, at.getTime()), at.getTime());
      const picks = new Map(board.flatMap((e) => e.picks.map((p) => [p.id, p] as const)));
      for (const w of waiting.filter((x) => x.sport === sport)) {
        const pick = picks.get(w.pickId);
        // Off the board, or its number has moved: not the thing that was asked about. Clear it once it is old.
        if (!pick || (w.point != null && pick.point !== w.point)) {
          if (at.getTime() - w.createdAt.getTime() > STALE_DAYS * 86_400_000) await db.priceAlert.delete({ where: { id: w.id } }).catch(() => undefined);
          continue;
        }
        const hit = alertHit(pick.prices, w.target);
        if (!hit) continue;
        // Mark it first, so two checks at once cannot both send the note.
        const claimed = await db.priceAlert.updateMany({ where: { id: w.id, firedAt: null }, data: { firedAt: at } });
        if (claimed.count !== 1) continue;
        fired++;
        const body = `${w.label.split(" · ")[0]} is ${american(hit.price)} at ${hit.title}. You asked for ${american(w.target)}.`.slice(0, 110);
        await db.notification.create({ data: { userId: w.userId, type: "price_alert", dedupeKey: `price_alert:${w.id}`, data: JSON.stringify({ title: "Price alert", body, link: `/lines?s=${w.sport}`, question: w.label }) } }).catch(() => undefined);
      }
    }
  } catch (e) {
    console.warn("[alerts] check failed:", e instanceof Error ? e.message : e);
  }
  return fired;
}
