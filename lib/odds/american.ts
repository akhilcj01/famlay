/** Probability <-> American odds helpers. All pure. */

export const MIN_P = 0.01;
export const MAX_P = 0.99;

export function clampProb(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.min(MAX_P, Math.max(MIN_P, p));
}

/** Convert a win probability to American odds (rounded to an integer). 50% -> +100. */
export function probToAmerican(p: number): number {
  const q = clampProb(p);
  if (q > 0.5) return -Math.round((q / (1 - q)) * 100);
  return Math.round(((1 - q) / q) * 100);
}

/** Implied probability of American odds (includes any vig baked into the price). */
export function americanToProb(odds: number): number {
  if (odds === 0) return 0.5;
  if (odds < 0) return -odds / (-odds + 100);
  return 100 / (odds + 100);
}

/** Profit per 1 unit staked at these odds. +150 -> 1.5, -200 -> 0.5. */
export function profitMultiplier(odds: number): number {
  if (odds === 0) return 1;
  return odds > 0 ? odds / 100 : 100 / -odds;
}

export function americanToDecimal(odds: number): number {
  return 1 + profitMultiplier(odds);
}

/** American odds as plain ASCII ("+150", "-120", "EVEN"). For stored text and machine-facing strings. */
export function formatAmerican(odds: number): string {
  if (odds === 100 || odds === -100) return "EVEN";
  return odds > 0 ? `+${odds}` : `${odds}`;
}

/** American odds for anything a person reads (UI, share cards, OG images): real minus U+2212, "−120". */
export function formatAmericanDisplay(odds: number): string {
  return formatAmerican(odds).replace("-", "\u2212");
}

export function formatPct(p: number, digits = 0): string {
  return `${(p * 100).toFixed(digits)}%`;
}

/** Normalize a list of probabilities so they sum to 1. */
export function normalize(probs: number[]): number[] {
  const s = probs.reduce((a, b) => a + b, 0);
  if (s <= 0) return probs.map(() => 1 / probs.length);
  return probs.map((p) => p / s);
}

/**
 * Apply a small bookmaker margin ("vig"). Fair probabilities are normalized, then scaled
 * proportionally so the book sums to 1 + vig. vig = 0.045 -> classic -110/-110 on a coin flip.
 */
export function applyVig(probs: number[], vig = 0): number[] {
  const fair = normalize(probs);
  if (vig <= 0) return fair;
  return fair.map((p) => clampProb(p * (1 + vig)));
}

/** Price a set of fair probabilities into American odds, optionally with vig. */
export function priceOutcomes(probs: number[], vig = 0): { prob: number; odds: number }[] {
  const fair = normalize(probs);
  const juiced = applyVig(fair, vig);
  return fair.map((p, i) => ({ prob: p, odds: probToAmerican(juiced[i]) }));
}

export function logit(p: number): number {
  const q = clampProb(p);
  return Math.log(q / (1 - q));
}

export function logistic(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/**
 * A market's chances as whole percentages that add up to 100, so a 50.5 / 49.5 line never prints as
 * "51% and 50%". Each side is rounded down and the leftover points go to the largest remainders;
 * every side shows at least 1%.
 */
export function wholePcts(probs: number[]): number[] {
  const total = probs.reduce((a, b) => a + (Number.isFinite(b) && b > 0 ? b : 0), 0);
  if (!(total > 0)) return probs.map(() => 0);
  const raw = probs.map((p) => ((Number.isFinite(p) && p > 0 ? p : 0) / total) * 100);
  const out = raw.map((r) => Math.max(1, Math.floor(r)));
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, k) => ({ k, rem: r - Math.floor(r) })).sort((a, b) => b.rem - a.rem);
  for (let n = 0; left > 0 && n < order.length * 2; n++, left--) out[order[n % order.length].k]++;
  // Floors pushed up to 1% can overshoot: take the extra back from the biggest side.
  while (left < 0) {
    out[out.indexOf(Math.max(...out))]--;
    left++;
  }
  return out;
}

/**
 * One side's chance as a whole percentage, 1 to 99. An exact half goes to the even number, so the
 * two sides of a line always add to 100 wherever each is printed on its own (19.5 and 80.5 print as
 * 20 and 80, never 20 and 81).
 */
export function pctOf(prob: number): number {
  const v = Math.round((Number.isFinite(prob) ? prob : 0.5) * 1e6) / 1e4;
  const floor = Math.floor(v);
  const frac = v - floor;
  const n = Math.abs(frac - 0.5) < 1e-6 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(v);
  return Math.min(99, Math.max(1, n));
}
