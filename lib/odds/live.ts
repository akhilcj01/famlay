/**
 * Live odds: a tiny market maker. Each outcome's price is a blend of the model probability and
 * the pick flow, so a line moves toward the side people are piling onto (just like a book
 * shading a popular side), but never further than LIVE_MAX_SHIFT from the model.
 *
 *   flow_i  = (prior · model_i + picks_i) / (prior + N)      // Dirichlet-style smoothing
 *   live_i  = clamp(flow_i, model_i ± maxShift, [floor, 1 − floor]), renormalized
 *
 * With prior = 6 a single pick on a 50/50 moves it to ~57/43; it takes a real crowd to hit
 * the 15-point cap. Pure and deterministic so it can be unit-tested and run anywhere.
 */
import { normalize, priceOutcomes } from "./american";

export const LIVE_PRIOR = 6;
export const LIVE_MAX_SHIFT = 0.15;
export const LIVE_FLOOR = 0.02;

export type LiveOpts = { prior?: number; maxShift?: number; floor?: number };

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function liveProbs(model: number[], picks: number[], opts: LiveOpts = {}): number[] {
  const prior = opts.prior ?? LIVE_PRIOR;
  const maxShift = opts.maxShift ?? LIVE_MAX_SHIFT;
  const floor = opts.floor ?? LIVE_FLOOR;
  const m = normalize(model.map((p) => (Number.isFinite(p) && p > 0 ? p : 0)));
  const counts = m.map((_, i) => Math.max(0, picks[i] ?? 0));
  const n = counts.reduce((a, b) => a + b, 0);
  if (n === 0) return m;
  let p = m.map((mi, i) => (prior * mi + counts[i]) / (prior + n));
  // Clamp + renormalize a few rounds so the bounds hold after normalization.
  for (let round = 0; round < 4; round++) {
    p = normalize(p.map((pi, i) => clamp(pi, Math.max(floor, m[i] - maxShift), Math.min(1 - floor, m[i] + maxShift))));
  }
  return p;
}

/** Live fair probabilities + American odds (with vig) for a market. */
export function liveMarket(model: number[], picks: number[], vig = 0, opts?: LiveOpts): { prob: number; odds: number }[] {
  return priceOutcomes(liveProbs(model, picks, opts), vig);
}

/**
 * A fixed line never moves with picks: every pick locks at the price it was posted with, and no
 * new OddsTick is written. A line is fixed when a person set or sent it:
 *   - Market.fixed (every voice-created market: the creator saw the price on the ticket),
 *   - oddsSource "user" (a hand-set, proposed, accepted or countered line),
 *   - a proposed line from before oddsSource existed (stored "math" with a proposer).
 * Model / AI / reference-priced markets from the wizard stay live.
 */
export function isFixedLine(m: { fixed?: boolean | null; oddsSource?: string | null; proposerId?: string | null }): boolean {
  return m.fixed === true || m.oddsSource === "user" || !!m.proposerId;
}

/** Downsample a long tick history for a sparkline, always keeping the first and last point. */
export function sparkPoints(values: number[], max = 24): number[] {
  if (values.length <= max) return values;
  const out: number[] = [];
  const step = (values.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(values[Math.round(i * step)]);
  return out;
}
