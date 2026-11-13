import { clampProb, logistic, logit } from "./american";

/**
 * Win probability from a head-to-head record with a Beta prior.
 * Default prior is Laplace (1, 1), the rule of succession the voice-to-bet contract uses
 * (team/research/voice-to-bet-spec.md): (W + 1) / (N + 2). 7 of 10 -> 8/12 = 66.7%, 3 of 10 ->
 * 4/12 = 33.3%, 1 of 1 -> 2/3. Small samples get pulled toward 50%; no games is 50%.
 */
export function bayesianWinProb(wins: number, games: number, priorA = 1, priorB = 1): number {
  const w = Math.max(0, Math.min(wins, games));
  const n = Math.max(0, games);
  return (w + priorA) / (n + priorA + priorB);
}

/** Elo points per notch of the "how much better is A" slider (-5..+5). */
export const ELO_PER_SKILL_STEP = 60;

/** Elo expected score for a rating difference (A minus B). */
export function eloExpected(diff: number): number {
  return 1 / (1 + Math.pow(10, -diff / 400));
}

/** Rating difference implied by a win probability. */
export function probToElo(p: number): number {
  const q = clampProb(p);
  return -400 * Math.log10(1 / q - 1);
}

/** Shift a base probability by an Elo delta (positive favors A). */
export function eloShift(p: number, deltaElo: number): number {
  return clampProb(logistic(logit(p) + (deltaElo * Math.LN10) / 400));
}

/** Combine an optional H2H record with the skill slider. */
export function h2hProbability(opts: { wins?: number; games?: number; skill?: number }): {
  base: number;
  final: number;
  eloDelta: number;
} {
  const games = opts.games ?? 0;
  const base = games > 0 ? bayesianWinProb(opts.wins ?? 0, games) : 0.5;
  const eloDelta = (opts.skill ?? 0) * ELO_PER_SKILL_STEP;
  return { base, final: eloShift(base, eloDelta), eloDelta };
}

/** Probability that A wins a best-of-N series, given per-game probability p. */
export function seriesWinProb(p: number, bestOf: number): number {
  const need = Math.floor(bestOf / 2) + 1;
  // A wins `need` games before B wins `need`: sum over B's wins k in [0, need-1]
  let total = 0;
  for (let k = 0; k < need; k++) {
    total += binom(need - 1 + k, k) * Math.pow(p, need) * Math.pow(1 - p, k);
  }
  return total;
}

/** Probability a best-of-N series goes the full distance. */
export function seriesGoesDistance(p: number, bestOf: number): number {
  if (bestOf <= 1) return 1;
  const need = Math.floor(bestOf / 2) + 1;
  // Each side has need-1 wins after bestOf-1 games.
  return binom(bestOf - 1, need - 1) * Math.pow(p, need - 1) * Math.pow(1 - p, need - 1);
}

export function binom(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}
