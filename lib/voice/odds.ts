/**
 * Math-based odds for a voice draft. Pure.
 *
 * One number drives everything: p = P(side 0 wins).
 *   base  = Laplace-smoothed record, (w + 1) / (n + 2), flipped when the record belongs to side 1; 50% with no record
 *   final = base + every condition's adjustPct (percentage points), clamped to [3%, 97%]
 * The slider on the create screen can override final. Every line is then priced from that same p:
 * goals games through the Poisson model (lib/odds/models soccerProbabilities), points games through a
 * normal margin model, series ("first to N") through seriesWinProb.
 */
import { formatPct, priceOutcomes } from "../odds/american";
import { fairHalfLine, probOver } from "../odds/distributions";
import { seriesWinProb } from "../odds/h2h";
import { BASE_GOALS, soccerProbabilities } from "../odds/models";
import type { Market } from "../odds/types";
import { gameType, type VoiceCondition, type VoiceDraft, type VoiceLine, type VoiceRecord, type VoiceSide } from "./types";

export const P_MIN = 0.03;
export const P_MAX = 0.97;

export const clampP = (p: number) => (Number.isFinite(p) ? Math.min(P_MAX, Math.max(P_MIN, p)) : 0.5);

/** Laplace (rule of succession) smoothing: 3 of 10 -> 4/12. */
export function laplace(wins: number, games: number): number {
  const n = Math.max(0, Math.floor(games));
  const w = Math.max(0, Math.min(n, Math.floor(wins)));
  return (w + 1) / (n + 2);
}

/** P(side 0) from a record. The record belongs to the side that won `wins`. */
export function baseProbability(record?: Pick<VoiceRecord, "sideIndex" | "wins" | "games"> | null): number {
  if (!record || !(record.games > 0)) return 0.5;
  const p = laplace(record.wins, record.games);
  return record.sideIndex === 1 ? 1 - p : p;
}

/** Sum of the conditions' signed percentage points (for side 0). */
export const conditionPoints = (conditions: Pick<VoiceCondition, "adjustPct">[]) => conditions.reduce((s, c) => s + (Number.isFinite(c.adjustPct) ? c.adjustPct : 0), 0);

/** Base, then conditions stacked additively in percentage points, clamped to [3%, 97%]. */
export function draftProbability(d: Pick<VoiceDraft, "record" | "conditions">): { base: number; adjust: number; final: number } {
  const base = baseProbability(d.record);
  const adjust = conditionPoints(d.conditions);
  return { base, adjust, final: clampP(base + adjust / 100) };
}

/**
 * Cap one condition's adjustPct so that, stacked on `base` + the earlier ones, p stays in range.
 * Used by the fallback parser so the stated number and the shown number agree.
 */
export function capAdjust(base: number, earlier: number, adjustPct: number): number {
  const now = base * 100 + earlier;
  const lo = P_MIN * 100 - now;
  const hi = P_MAX * 100 - now;
  return Math.round(Math.min(hi, Math.max(lo, adjustPct)));
}

/** Two-way prices for the sides at p (fair by default). */
export function sideOdds(p: number, vig = 0): [{ prob: number; odds: number }, { prob: number; odds: number }] {
  const [a, b] = priceOutcomes([clampP(p), 1 - clampP(p)], vig);
  return [a, b];
}

// ---------------- models ----------------

/** Standard normal CDF (Abramowitz-Stegun 7.1.26 erf). */
export function normCdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/** Inverse of normCdf by bisection (plenty for UI pricing). */
export function probit(p: number): number {
  const q = Math.min(0.9999, Math.max(0.0001, p));
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (normCdf(mid) < q) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Final-margin spread (std dev, in points) per points game. */
const MARGIN_SD: Record<string, number> = { basketball: 7, "2k": 12, pingpong: 5, pickleball: 4, cornhole: 6, golf: 4, bowling: 30 };
export const marginSd = (gameTypeId: string) => MARGIN_SD[gameTypeId] ?? 7;

/** Goals model fitted to p: total expected goals fixed, split so P(A | no draw) = p. */
export function soccerFit(p: number, totalGoals = 2 * BASE_GOALS) {
  const target = clampP(p);
  let lo = 0.02;
  let hi = 0.98;
  let s = soccerProbabilities(totalGoals / 2, totalGoals / 2);
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    s = soccerProbabilities(totalGoals * mid, totalGoals * (1 - mid));
    const pa = s.aWins / Math.max(1e-9, s.aWins + s.bWins);
    if (pa < target) lo = mid;
    else hi = mid;
  }
  return s;
}

/** A .5-hooked line: 3 -> 3.5, 3.5 stays. */
export const hook = (n: number) => (Number.isInteger(n) ? n + 0.5 : n);
export const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export const sideName = (s: VoiceSide) => (s.club ? `${s.label} (${s.club})` : s.label).slice(0, 60);

// ---------------- pricing lines ----------------

type Out = { key: string; label: string; prob: number };

function market(key: string, kind: Market["kind"], label: string, outs: Out[], vig: number, extra: Partial<Market> = {}): Market {
  // Keep every side inside what the bet schema accepts (0.5%..99.5%).
  const probs = outs.map((o) => Math.min(0.995, Math.max(0.005, o.prob)));
  const priced = priceOutcomes(probs, vig);
  return { key, kind, label: label.slice(0, 80), outcomes: outs.map((o, i) => ({ key: o.key, label: o.label.slice(0, 60), prob: priced[i].prob, odds: priced[i].odds })), oddsSource: "math", ...extra };
}

/** Default spread for side 0 at p: the favorite gives the expected margin, hooked to .5. */
export function defaultSpread(p: number, sd: number): number {
  const mu = sd * probit(clampP(p));
  const m = Math.floor(Math.abs(mu)) + 0.5;
  return mu >= 0 ? -m : m;
}

/**
 * Price one line from p. Returns the Market the bet is posted with (kinds the bet schema knows),
 * or null when a line can't be priced (e.g. no label).
 */
export function priceLine(l: VoiceLine, d: Pick<VoiceDraft, "sides" | "gameType" | "format">, p: number, vig = 0, index = 0): Market | null {
  const [A, B] = d.sides;
  const a = sideName(A);
  const b = sideName(B);
  const g = gameType(d.gameType);
  const key = `${l.kind}${index ? `_${index}` : ""}`;
  const pp = clampP(p);
  const soccer = () => soccerFit(pp);
  switch (l.kind) {
    case "winner":
      if (d.format === "yesno") return market(key, "custom", l.label, [{ key: "yes", label: A.label || "Yes", prob: pp }, { key: "no", label: B.label || "No", prob: 1 - pp }], vig);
      return market(key, "moneyline", l.label, [{ key: "a", label: a, prob: pp }, { key: "b", label: b, prob: 1 - pp }], vig);
    case "yesno":
      return market(key, "custom", l.label, [{ key: "yes", label: "Yes", prob: d.format === "yesno" ? pp : 0.5 }, { key: "no", label: "No", prob: d.format === "yesno" ? 1 - pp : 0.5 }], vig);
    case "match_result": {
      const s = soccer();
      return market(key, "moneyline", l.label, [{ key: "a", label: a, prob: s.aWins }, { key: "draw", label: "Draw", prob: s.draw }, { key: "b", label: b, prob: s.bWins }], vig);
    }
    case "btts": {
      const s = soccer();
      return market(key, "prop", l.label, [{ key: "yes", label: "Yes", prob: s.btts }, { key: "no", label: "No", prob: 1 - s.btts }], vig);
    }
    case "total": {
      const unit = l.unit || (g.model === "soccer" ? "goals" : "points");
      if (g.model === "soccer" || unit === "goals") {
        const s = soccer();
        const line = l.line != null ? hook(l.line) : fairHalfLine(s.total, 1.5);
        const over = probOver(s.total, line);
        return market(key, "total", l.label, [{ key: "over", label: `Over ${line}`, prob: over }, { key: "under", label: `Under ${line}`, prob: 1 - over }], vig, { line, unit });
      }
      // No scoring model for this game: the stated (or seeded) number is the coin-flip line.
      const line = hook(l.line ?? 10);
      return market(key, "total", l.label, [{ key: "over", label: `Over ${line}`, prob: 0.5 }, { key: "under", label: `Under ${line}`, prob: 0.5 }], vig, { line, unit });
    }
    case "spread": {
      let line: number;
      let cover: number;
      if (g.model === "soccer") {
        const s = soccer();
        line = l.line ?? (pp >= 0.5 ? -0.5 : 0.5);
        // P(goalsA - goalsB + line > 0)
        cover = 0;
        for (let i = 0; i < s.a.length; i++) for (let j = 0; j < s.b.length; j++) if (i - j + line > 0) cover += s.a[i] * s.b[j];
        if (Number.isInteger(line)) {
          // Whole-number spread: a push is possible; price the no-push split.
          let push = 0;
          for (let i = 0; i < s.a.length; i++) for (let j = 0; j < s.b.length; j++) if (i - j + line === 0) push += s.a[i] * s.b[j];
          cover = cover / Math.max(1e-9, 1 - push);
        }
      } else {
        const sd = marginSd(g.id);
        line = l.line ?? defaultSpread(pp, sd);
        cover = normCdf((sd * probit(pp) + line) / sd);
      }
      const unit = l.unit || (g.model === "soccer" ? "goals" : "points");
      return market(key, "moneyline", l.label, [{ key: "a", label: `${A.label} ${signed(line)}`, prob: cover }, { key: "b", label: `${B.label} ${signed(-line)}`, prob: 1 - cover }], vig, { line, unit });
    }
    case "first_to": {
      const n = Math.max(1, Math.round(l.line ?? 3));
      // First to N games is a best-of-(2N-1) series; a points race to 11/21 is just the game winner.
      const prob = n <= 7 ? seriesWinProb(pp, 2 * n - 1) : pp;
      return market(key, "moneyline", l.label, [{ key: "a", label: a, prob }, { key: "b", label: b, prob: 1 - prob }], vig, { line: n });
    }
    case "prop_count": {
      const line = hook(l.line ?? 2.5);
      return market(key, "total", l.label, [{ key: "over", label: `Over ${line}`, prob: 0.5 }, { key: "under", label: `Under ${line}`, prob: 0.5 }], vig, { line, unit: l.unit || "times" });
    }
  }
}

/** Every line on the draft priced from p (keys unique, unpriceable lines dropped). */
export function priceDraftLines(d: Pick<VoiceDraft, "sides" | "gameType" | "format" | "lines">, p: number, vig = 0): Market[] {
  const out: Market[] = [];
  const seen = new Map<string, number>();
  for (const l of d.lines) {
    const n = seen.get(l.kind) ?? 0;
    seen.set(l.kind, n + 1);
    const m = priceLine(l, d, p, vig, n);
    if (m) out.push(m);
  }
  return out;
}

/** One-line explanations for the bet page ("why"). */
export function draftWhy(d: Pick<VoiceDraft, "sides" | "record" | "conditions">, p: number, overridden: boolean): string[] {
  const why: string[] = [];
  const [A, B] = d.sides;
  if (d.record && d.record.games > 0) {
    const owner = d.sides[d.record.sideIndex].label;
    why.push(`${owner} won ${d.record.wins} of ${d.record.games}. Laplace smoothing (w+1)/(n+2) gives ${formatPct(laplace(d.record.wins, d.record.games))} for ${owner}.`);
  } else why.push("No record, so it starts at a coin flip.");
  for (const c of d.conditions) why.push(`${c.text}: ${c.adjustPct > 0 ? "+" : ""}${Math.round(c.adjustPct)} pts for ${A.label}. ${c.reason}`.slice(0, 400));
  why.push(`${overridden ? "Set by hand to" : "Final"}: ${A.label} ${formatPct(p)}, ${B.label} ${formatPct(1 - p)}.`);
  return why.slice(0, 8);
}

