/**
 * Parlays. Pure: no DB, no React, safe on the client and the server.
 *
 * Famlay is zero-sum between friends, so a parlay needs someone on the other side. A parlay is
 * therefore its own Yes / No market on the bet ("All legs hit" / "Any leg misses"), priced at the
 * product of its legs, that friends can fade. Market.legs holds what it rides on:
 *
 *   [{ "key": <Market.key of a leg on the same bet>, "outcome": <Outcome.key backed> }]
 *
 * A market with legs is never settled by hand: its result follows its legs (parlayResult).
 */
import { priceOutcomes, profitMultiplier } from "./odds/american";

export type ParlayLeg = { key: string; outcome: string };

export const PARLAY_MIN_LEGS = 2;
export const PARLAY_MAX_LEGS = 8;
/** What the bet schema accepts per side (lib/validation.ts zOutcome). */
export const PARLAY_MIN_PROB = 0.005;
export const PARLAY_MAX_PROB = 0.995;
export const PARLAY_YES = "yes";
export const PARLAY_NO = "no";
export const PARLAY_YES_LABEL = "All legs hit";
export const PARLAY_NO_LABEL = "Any leg misses";

const clampProb = (p: number) => Math.min(PARLAY_MAX_PROB, Math.max(PARLAY_MIN_PROB, Number.isFinite(p) ? p : 0.5));

/** Chance every leg hits: the product of the legs' fair probabilities (legs treated as independent). */
export function parlayProb(legProbs: number[]): number {
  if (!legProbs.length) return PARLAY_MIN_PROB;
  return clampProb(legProbs.reduce((acc, p) => acc * Math.min(1, Math.max(0, Number.isFinite(p) ? p : 0)), 1));
}

/**
 * The parlay market's two prices, [yes, no], through the same pricing every market uses
 * (fair probabilities normalized, then the bet's vig), so the slip and the server agree.
 */
export function parlayPrice(legProbs: number[], vig = 0): { prob: number; odds: number }[] {
  const p = parlayProb(legProbs);
  return priceOutcomes([p, 1 - p], vig);
}

/** American odds for backing the parlay (the "yes" side). */
export function parlayOdds(legProbs: number[], vig = 0): number {
  return parlayPrice(legProbs, vig)[0].odds;
}

/** "pays 6.5 to 1": profit per unit risked at these odds, as a short number. Never an amount. */
export function payoutMultiple(odds: number): string {
  const m = profitMultiplier(odds);
  const r = m >= 10 ? Math.round(m) : Math.round(m * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** Does a side label already say what it is on its own ("Over 4.5", "TJ -2", a name) or only "Yes" / "No"? */
const bareSide = (label: string) => /^(yes|no)$/i.test(label.trim());

/** One leg as a short phrase: "Team RN", "Over 4.5 goals", "Both teams score: Yes". */
export function legPhrase(leg: { marketLabel: string; outcomeLabel: string; kind?: string | null; unit?: string | null }): string {
  const side = leg.outcomeLabel.trim();
  const market = leg.marketLabel.trim();
  if (bareSide(side)) return /^yes$/i.test(side) ? market : `${market}: No`;
  if (leg.kind === "total" || /^(over|under)\b/i.test(side)) {
    // "Over 4.5" reads on its own only with its noun: take it from the unit, else from the market label.
    const noun = leg.unit?.trim() || (/\b(goals|points|runs|games|sets|makes|rounds|kills|strokes)\b/i.exec(market)?.[1] ?? "");
    return noun && !new RegExp(`\\b${noun}\\b`, "i").test(side) ? `${side} ${noun.toLowerCase()}` : side;
  }
  return side;
}

/** "Parlay: Team RN + Over 4.5 goals", at most `max` characters (the Market.label limit). */
export function parlayLabel(legs: { marketLabel: string; outcomeLabel: string; kind?: string | null; unit?: string | null }[], max = 80): string {
  const full = `Parlay: ${legs.map(legPhrase).join(" + ")}`;
  if (full.length <= max) return full;
  // Too long: keep as many whole legs as fit and count the rest.
  const parts = legs.map(legPhrase);
  for (let keep = parts.length - 1; keep >= 1; keep--) {
    const s = `Parlay: ${parts.slice(0, keep).join(" + ")} + ${parts.length - keep} more`;
    if (s.length <= max) return s;
  }
  return `${full.slice(0, max - 1).trimEnd()}…`;
}

/** Parse Market.legs (a JSON string, or an already parsed value). Null unless it is a well-formed leg list. */
export function parseLegs(raw: unknown): ParlayLeg[] | null {
  let v: unknown = raw;
  if (typeof v === "string") {
    if (!v.trim()) return null;
    try {
      v = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(v) || v.length < PARLAY_MIN_LEGS || v.length > PARLAY_MAX_LEGS) return null;
  const out: ParlayLeg[] = [];
  const seen = new Set<string>();
  for (const x of v) {
    if (!x || typeof x !== "object") return null;
    const { key, outcome } = x as Record<string, unknown>;
    if (typeof key !== "string" || typeof outcome !== "string" || !key || !outcome || key.length > 60 || outcome.length > 40) return null;
    if (seen.has(key)) return null; // one side per line
    seen.add(key);
    out.push({ key, outcome });
  }
  return out;
}

/** True for a market row that is a parlay (it carries a usable leg list). */
export function isParlay(m: { legs?: unknown }): boolean {
  return parseLegs(m.legs ?? null) != null;
}

/** Leg sets compare regardless of order: "a:yes|b:over". */
export function legSetKey(legs: ParlayLeg[]): string {
  return legs
    .map((l) => `${l.key}:${l.outcome}`)
    .sort()
    .join("|");
}

/**
 * Check a leg list against the markets it may ride on. Every leg must name a different market from
 * `markets` (pass only the ones a parlay may use) and one of that market's outcome keys.
 */
export function validLegs(legs: ParlayLeg[] | null, markets: { key: string; outcomeKeys: string[] }[]): legs is ParlayLeg[] {
  if (!legs || legs.length < PARLAY_MIN_LEGS || legs.length > PARLAY_MAX_LEGS) return false;
  const seen = new Set<string>();
  for (const l of legs) {
    if (seen.has(l.key)) return false;
    seen.add(l.key);
    const m = markets.find((x) => x.key === l.key);
    if (!m || !m.outcomeKeys.includes(l.outcome)) return false;
  }
  return true;
}

export type ParlayOutcome = typeof PARLAY_YES | typeof PARLAY_NO | "PUSH";

/**
 * A parlay's result from its legs' results (`resultByMarketKey`: Market.key -> winning outcome key,
 * or "PUSH" for a void line):
 *   any leg lost            -> "no"   (a void leg elsewhere cannot rescue it)
 *   else any leg void       -> "PUSH" (nothing changes hands on the parlay)
 *   else every leg won      -> "yes"
 * A leg with no result at all (its line is gone) counts as void.
 */
export function parlayResult(legs: ParlayLeg[], resultByMarketKey: Record<string, string | null | undefined>): ParlayOutcome {
  let voided = legs.length === 0;
  for (const l of legs) {
    const r = resultByMarketKey[l.key];
    if (r == null || r === "PUSH") voided = true;
    else if (r !== l.outcome) return PARLAY_NO;
  }
  return voided ? "PUSH" : PARLAY_YES;
}
