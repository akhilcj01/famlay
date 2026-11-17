import "server-only";
import type { PrismaClient } from "@prisma/client";
import { americanToDecimal } from "../odds/american";
import { legStates, slipLegs, slipWorth, type SlipLeg } from "../books/slips";

/**
 * The advisor's track record. Every call it makes on a posted line is written down with two
 * numbers: the market's fair chance, and the advisor's own lean when it gave one. Once the games
 * are played each call is marked won or lost, and the two numbers are scored against what happened.
 *
 * That score is how the app learns. The advisor's lean only starts deciding "good price" or "poor
 * price" once it has beaten the market's number over enough settled calls (see trustLean); until
 * then it is shown as an opinion and nothing more.
 */
export type Scored = { market: number; lean: number | null; read: string | null; won: boolean; decimal: number };
export type RecordSummary = {
  settled: number;
  hitRate: number | null;
  /** Mean squared error of each number against what happened: lower is better, 0.25 is a coin flip. */
  marketBrier: number | null;
  /** The lean's score, and the market's on the same calls, where a lean was given. */
  leanCalls: number;
  leanBrier: number | null;
  marketBrierOnLeanCalls: number | null;
  /** Calls the app marked "good price": how many, how many won, and the return per unit staked at the price shown. */
  goodCalls: number;
  goodWon: number;
  goodReturn: number | null;
};

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Score settled calls. Pure. */
export function scoreRecord(rows: Scored[]): RecordSummary {
  const sq = (p: number, won: boolean) => (p - (won ? 1 : 0)) ** 2;
  const withLean = rows.filter((r) => r.lean != null);
  const good = rows.filter((r) => r.read === "good price");
  return {
    settled: rows.length,
    hitRate: mean(rows.map((r) => (r.won ? 1 : 0))),
    marketBrier: mean(rows.map((r) => sq(r.market, r.won))),
    leanCalls: withLean.length,
    leanBrier: mean(withLean.map((r) => sq(r.lean as number, r.won))),
    marketBrierOnLeanCalls: mean(withLean.map((r) => sq(r.market, r.won))),
    goodCalls: good.length,
    goodWon: good.filter((r) => r.won).length,
    goodReturn: mean(good.map((r) => (r.won ? r.decimal - 1 : -1))),
  };
}

/** Enough settled calls, and a clearly better score than the market on them, before the lean is acted on. */
export const LEAN_MIN_CALLS = 150;
export function trustLean(s: RecordSummary): boolean {
  return s.leanCalls >= LEAN_MIN_CALLS && s.leanBrier != null && s.marketBrierOnLeanCalls != null && s.leanBrier < s.marketBrierOnLeanCalls - 0.003;
}

/** How far the advisor's own number may sit from the market's. */
export const LEAN_LIMIT = 0.06;
export const clampLean = (lean: number | null | undefined, market: number): number | null => (typeof lean !== "number" || !Number.isFinite(lean) ? null : Math.min(0.99, Math.max(0.01, Math.min(market + LEAN_LIMIT, Math.max(market - LEAN_LIMIT, lean)))));

export type NewPrediction = { kind: "advice" | "parlay"; legs: SlipLeg[]; label: string; market: number; lean?: number | null; read?: string | null };

/** Write a call down. The same legs asked about again within six hours are not written twice. Never throws. */
export async function logPrediction(db: PrismaClient, p: NewPrediction, at = new Date()): Promise<void> {
  try {
    if (!p.legs.length || !(p.market > 0 && p.market < 1)) return;
    const legs = JSON.stringify(p.legs.map((l) => ({ ...l })).sort((a, b) => a.pickId.localeCompare(b.pickId)));
    const recent = await db.prediction.findMany({ where: { kind: p.kind, createdAt: { gt: new Date(at.getTime() - 6 * 3_600_000) } }, select: { legs: true }, take: 500 });
    const key = (raw: string) => slipLegs(raw).map((l) => l.pickId).sort().join("|");
    if (recent.some((r) => key(r.legs) === key(legs))) return;
    await db.prediction.create({ data: { kind: p.kind, legs, label: p.label.slice(0, 160), market: p.market, lean: p.lean ?? null, read: p.read ?? null, createdAt: at } });
  } catch (e) {
    console.warn("[record] could not log a call:", e instanceof Error ? e.message : e);
  }
}

/** Mark open calls won or lost once their games are played. Returns how many were settled. Never throws. */
export async function settlePredictions(db: PrismaClient, at = new Date()): Promise<number> {
  let n = 0;
  try {
    const open = await db.prediction.findMany({ where: { status: "OPEN" }, orderBy: { createdAt: "asc" }, take: 150 });
    for (const p of open) {
      const legs = slipLegs(p.legs);
      // Nothing to learn until the last game has at least started.
      if (!legs.length || legs.some((l) => Date.parse(l.start) > at.getTime())) continue;
      const w = slipWorth(1, legs, await legStates(legs, p.createdAt, at.getTime()));
      if (w.status === "OPEN") {
        // A game that never resolves (postponed, dropped by the feed) stops counting after ten days.
        if (at.getTime() - p.createdAt.getTime() > 10 * 86_400_000) await db.prediction.update({ where: { id: p.id }, data: { status: "VOID", closedAt: at } });
        continue;
      }
      await db.prediction.update({ where: { id: p.id }, data: { status: w.status, closedAt: at } });
      n++;
    }
  } catch (e) {
    console.warn("[record] settle failed:", e instanceof Error ? e.message : e);
  }
  return n;
}

/** The record over every settled call. */
export async function recordSummary(db: PrismaClient): Promise<RecordSummary> {
  const rows = await db.prediction.findMany({ where: { status: { in: ["WON", "LOST"] } }, orderBy: { closedAt: "desc" }, take: 5000 }).catch(() => []);
  return scoreRecord(rows.map((r) => ({ market: r.market, lean: r.lean, read: r.read, won: r.status === "WON", decimal: slipLegs(r.legs).reduce((a, l) => a * americanToDecimal(l.price), 1) })));
}
