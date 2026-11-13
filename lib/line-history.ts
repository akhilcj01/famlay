/**
 * Line history for the bet page's desktop rail (DIRECTION §4.7, §4.14): the opening line vs now for
 * each side of the lead market, and the real price moves from OddsTick, newest first. A move that
 * landed at the same instant as a pick (repriceMarket runs inside the pick) names that pick as its
 * cause. Pure: no React, no DB. Nothing is invented: no ticks after the opener means no moves.
 */
import { fmtOdds, fmtSideLabel } from "./market-view";

export type LHOutcome = { id: string; label: string; odds: number; prob: number };
export type LHTick = { outcomeId: string; odds: number; prob: number; at: Date };
export type LHPick = { outcomeId: string; username: string; at: Date };

export type LineSide = { id: string; label: string; open: string; now: string; moved: boolean };
export type LineMove = { key: string; at: Date; side: string; from: string; to: string; dir: "up" | "down"; points: number; cause: string | null };

export function lineHistory(outcomes: LHOutcome[], ticks: LHTick[], picks: LHPick[] = [], max = 6): { sides: LineSide[]; moves: LineMove[] } {
  const label = new Map(outcomes.map((o) => [o.id, fmtSideLabel(o.label)]));
  const sorted = [...ticks].sort((a, b) => a.at.getTime() - b.at.getTime());
  const sides: LineSide[] = outcomes.map((o) => {
    const first = sorted.find((t) => t.outcomeId === o.id);
    const openOdds = first?.odds ?? o.odds;
    return { id: o.id, label: fmtSideLabel(o.label), open: fmtOdds(openOdds), now: fmtOdds(o.odds), moved: openOdds !== o.odds };
  });

  const prev = new Map<string, LHTick>();
  const moves: LineMove[] = [];
  for (const t of sorted) {
    const p = prev.get(t.outcomeId);
    prev.set(t.outcomeId, t);
    if (!p || p.odds === t.odds || !label.has(t.outcomeId)) continue;
    const by = picks.find((k) => Math.abs(k.at.getTime() - t.at.getTime()) < 1000);
    const points = Math.round(Math.abs(t.prob - p.prob) * 100);
    moves.push({
      key: `${t.outcomeId}-${t.at.getTime()}`,
      at: t.at,
      side: label.get(t.outcomeId)!,
      from: fmtOdds(p.odds),
      to: fmtOdds(t.odds),
      dir: t.prob > p.prob ? "up" : "down",
      points,
      cause: by ? `${by.username} took ${label.get(by.outcomeId) ?? "a side"}` : null,
    });
  }
  // Newest first; moves from the same instant keep the market's outcome order.
  const idx = new Map(outcomes.map((o, i) => [label.get(o.id)!, i]));
  moves.sort((a, b) => b.at.getTime() - a.at.getTime() || (idx.get(a.side) ?? 0) - (idx.get(b.side) ?? 0));
  return { sides, moves: moves.slice(0, max) };
}

/** "Nov 13 · 9:41 PM" in the viewer's zone (falls back to America/New_York, as cold start does). */
export function stamp(d: Date, tz?: string | null): string {
  const zone = tz || "America/New_York";
  try {
    const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: zone });
    const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
    return `${day} · ${time}`;
  } catch {
    return stamp(d, null);
  }
}
