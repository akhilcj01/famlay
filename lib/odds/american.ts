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
