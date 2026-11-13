/**
 * Chance math for voice-built bets. Pure numbers, no imports: safe to bundle into a client
 * component for live re-pricing (slider, modifier pills, parlay toggle).
 *
 * Contract (team/research/voice-to-bet-spec.md, PRD 6.1), in order:
 *   1. a user-set line or price wins
 *   2. Laplace: p = (W + 1) / (N + 2) for the record holder
 *   3. each disadvantage modifier: p' = 0.5 + (p - 0.5) * 0.6
 *      each advantage modifier is the inverse: p' = 0.5 + (p - 0.5) / 0.6, clipped to (0.02, 0.98)
 *   4. no record: 0.5, or 1/n for an n-way field
 *   5. parlay: the product of its legs
 * Every published chance is rounded to 6 decimals.
 */

export const CHANCE_MIN = 0.02;
export const CHANCE_MAX = 0.98;
/** How much of the edge over a coin flip survives one disadvantage modifier. */
export const MODIFIER_SHRINK = 0.6;

export type ModifierKind = "advantage" | "disadvantage";

/** Round to the 6 decimals every published chance uses. */
export function round6(n: number): number {
  return Math.round((n + Number.EPSILON) * 1e6) / 1e6;
}

/** Keep a chance inside the contract's band, 0.02 to 0.98. Not-a-number becomes a coin flip. */
export function clipChance(p: number): number {
  if (!Number.isFinite(p)) return 0.5;
  return Math.min(CHANCE_MAX, Math.max(CHANCE_MIN, p));
}

/** Laplace prior for a W-of-N record: (W + 1) / (N + 2). 3 of 10 is 4/12, 8 of 10 is 9/12. */
export function laplace(wins: number, games: number): number {
  const n = Math.max(0, Math.floor(Number.isFinite(games) ? games : 0));
  const w = Math.max(0, Math.min(n, Math.floor(Number.isFinite(wins) ? wins : 0)));
  return (w + 1) / (n + 2);
}

/** Shrink toward a coin flip: 0.75 becomes 0.65. */
export const shrinkChance = (p: number) => 0.5 + (p - 0.5) * MODIFIER_SHRINK;
/** The inverse of the shrink, clipped: 0.65 becomes 0.75. */
export const expandChance = (p: number) => clipChance(0.5 + (p - 0.5) / MODIFIER_SHRINK);

/**
 * The contract's formula, taken literally on the chance `p` it is given: a disadvantage shrinks
 * toward 0.5, an advantage is the inverse and is clipped. This is the right call when `p` belongs
 * to the favorite (AJ at 0.75 on one foot is 0.65). For "the modifier is on this side, whoever is
 * the favorite" use applyModifierToSide.
 */
export function applyModifier(p: number, kind: ModifierKind): number {
  return kind === "disadvantage" ? shrinkChance(p) : expandChance(p);
}

/**
 * One modifier on the side whose chance is `p`, direction-safe: a disadvantage never raises that
 * side's chance and an advantage never lowers it. Above 0.5 this is applyModifier. Below 0.5 the
 * same formula is applied from the opponent's seat (a handicap on the underdog is an advantage for
 * the favorite), so 0.25 with a disadvantage is 1 - expand(0.75), not a climb back toward even.
 * At exactly 0.5 there is no edge to shrink or grow, so the chance stays 0.5.
 */
export function applyModifierToSide(p: number, kind: ModifierKind): number {
  if (p >= 0.5) return applyModifier(p, kind);
  return 1 - applyModifier(1 - p, kind === "disadvantage" ? "advantage" : "disadvantage");
}

/**
 * The record holder's chance after every modifier. `on` says whose modifier each one is: "self" is
 * the side `p` belongs to, "opponent" is the other side of a two-way bet.
 */
export function applyModifiers(p: number, modifiers: { kind: ModifierKind; on: "self" | "opponent" }[]): number {
  let out = p;
  for (const m of modifiers) out = m.on === "self" ? applyModifierToSide(out, m.kind) : 1 - applyModifierToSide(1 - out, m.kind);
  return clipChance(out);
}

/** Even split of an n-way field: 0.5 two-way, 1/n otherwise. */
export function evenChance(n: number): number {
  return n >= 2 ? 1 / n : 0.5;
}

/** Combined chance of independent legs: their product. No legs is no parlay (0). */
export function parlayChance(legs: number[]): number {
  if (!legs.length) return 0;
  return legs.reduce((acc, p) => acc * (Number.isFinite(p) ? Math.min(1, Math.max(0, p)) : 0), 1);
}

/** American odds for a chance, as an integer: 0.5 is +100, 0.65 is -186, 0.35 is +186. */
export function americanFromChance(p: number): number {
  const q = Math.min(0.999, Math.max(0.001, Number.isFinite(p) ? p : 0.5));
  if (q > 0.5) return -Math.round((q / (1 - q)) * 100);
  return Math.round(((1 - q) / q) * 100);
}

/** "+186", "-186", "EVEN": the display string for americanFromChance (ASCII minus). */
export function formatAmericanOdds(odds: number): string {
  if (odds === 100 || odds === -100) return "EVEN";
  return odds > 0 ? `+${odds}` : `${odds}`;
}

/** A chance as the 6-decimal string the reasoning shows: 0.65 is "0.650000". */
export const fmt6 = (p: number) => round6(p).toFixed(6);
