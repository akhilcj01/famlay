/**
 * Pure view helpers for the market UI (bet page, composer preview, pick slip, settle up).
 * No React, no DB. Formatting rules follow team/design/DIRECTION.md §2.1 and §4.
 */
import { pctOf } from "./odds/american";
import { americanToProb, formatAmericanDisplay } from "./odds/american";
import { CATEGORIES, isCategory } from "./categories";
import { CUSTOM_STAKE_GENERIC, customStakeText, formatStake, isCountStake, isCustomStake, stakeTerms } from "./stakes";

const MINUS = "−";

/** Real minus sign (U+2212) for display. */
export const minus = (s: string) => s.replace(/-/g, MINUS);

/** American odds for buttons: "+148", "−149", "EVEN". */
export function fmtOdds(odds: number): string {
  return formatAmericanDisplay(odds);
}

/** Implied probability as a whole percent: 0.462 -> "46%". Clamped to 1..99 so a price never reads 0% or 100%. */
export function fmtImplied(prob: number): string {
  if (!Number.isFinite(prob)) return "–";
  return `${pctOf(prob)}%`;
}

/** Novig-style price: implied probability of the American odds as a decimal, "0.40". */
export function fmtPriceDecimal(odds: number): string {
  return americanToProb(odds).toFixed(2);
}

// ---------- Spreads ----------
//
// Sign convention (everywhere a spread is parsed, stored or shown): the side GIVING points is
// negative. "TJ -2, Akhil +2" means TJ gives 2: TJ's side wins only if TJ wins by more than 2.
// A spread market is a two-way moneyline whose `line` is the FIRST outcome's signed number and
// whose outcome labels carry each side's own sign ("TJ -2" / "Akhil +2").

/** Display a side label with a real minus on its signed number: "TJ -2" -> "TJ −2". Names keep their hyphens. */
export function fmtSideLabel(label: string): string {
  return label.replace(/(^|[\s(])-(?=\d)/g, `$1${MINUS}`);
}

/** Signed spread for display: -2 -> "−2", 2 -> "+2". */
export function fmtSpread(line: number): string {
  return line > 0 ? `+${line}` : line < 0 ? `${MINUS}${Math.abs(line)}` : "0";
}

const sideName = (label: string) => label.replace(/\s*\(?[-+\u2212]\s?\d+(?:\.\d+)?\)?\s*$/, "").trim();

/**
 * Who gives points on a spread market, or null when it isn't one. `line` is the first outcome's
 * signed number, so a negative line means outcome 0 gives and outcome 1 gets.
 */
export function spreadSides(m: { kind: string; line?: number | null; outcomes: { label: string }[] }): { giver: string; getter: string; points: number } | null {
  if (m.kind !== "moneyline" || m.line == null || m.line === 0 || m.outcomes.length !== 2) return null;
  // A spread's sides carry their number ("TJ -2"); a race ("First to 11") keeps its target in `line` with plain names.
  if (!m.outcomes.some((o) => /[-+\u2212]\s?\d+(?:\.\d+)?\)?\s*$/.test(o.label))) return null;
  const [a, b] = m.outcomes.map((o) => sideName(o.label));
  return m.line < 0 ? { giver: a, getter: b, points: -m.line } : { giver: b, getter: a, points: m.line };
}

// ---------- Source tag ----------

/** Short provenance tag under the odds (§4 brief): Live, AI line, Model line, Set by {name}. */
export function sourceTagLabel(source: string | null | undefined, setBy?: string | null): string {
  switch (source) {
    case "live":
      return "Live";
    case "ai":
      return "AI line";
    case "user":
      return setBy ? `Set by ${setBy}` : "Set by a friend";
    default:
      return "Model line";
  }
}

/** Bet-level "why this line" source chip, from Bet.source (math | research+math | ai | ai+web). */
export function whySourceLabel(source: string | null | undefined): string {
  switch (source) {
    case "ai":
      return "AI line";
    case "ai+web":
    case "research+math":
      return "AI + web";
    default:
      return "Model line";
  }
}

// ---------- Movement ----------

export type Move = { dir: "up" | "down" | "flat"; points: number };

/**
 * Movement of an outcome since its opening price, from real price history (OddsTick probs,
 * oldest first). Returns null when there's no history to compare (fewer than 2 distinct
 * points), so the UI hides the Delta and sparkline instead of inventing one.
 */
export function moveFromHistory(history: number[], current?: number): Move | null {
  if (!hasMovement(history)) return null;
  const open = history[0];
  const now = current ?? history[history.length - 1];
  const points = Math.round((now - open) * 100);
  return { dir: points > 0 ? "up" : points < 0 ? "down" : "flat", points: Math.abs(points) };
}

/** True when a price history has at least two distinct values (something to draw). */
export function hasMovement(history: number[]): boolean {
  if (history.length < 2) return false;
  const first = history[0];
  return history.some((v) => Math.abs(v - first) > 1e-6);
}

// ---------- Market shape and color ----------

/**
 * Yes/no color is only for truly binary yes/no or over/under markets (§2.2). Head-to-head and
 * 1X2 stay neutral, no matter the position of the outcome.
 */
export function outcomeTone(outcomeKeys: string[], key: string): "yes" | "no" | "neutral" {
  const keys = outcomeKeys.map((k) => k.toLowerCase());
  const binary = keys.length === 2 && ((keys.includes("yes") && keys.includes("no")) || (keys.includes("over") && keys.includes("under")));
  if (!binary) return "neutral";
  const k = key.toLowerCase();
  return k === "yes" || k === "over" ? "yes" : "no";
}

/** Index of the leading outcome (highest probability; first wins ties). */
export function leadingIndex(probs: number[]): number {
  let best = 0;
  probs.forEach((p, i) => {
    if (p > probs[best]) best = i;
  });
  return best;
}

// ---------- Settlement rule ----------

export type RuleMarket = { kind: string; line?: number | null; unit?: string | null; outcomes: { key: string; label: string }[] };

/** One line: "Settles on: ... Creator confirms." (§4.2 item 4). */
export function settleRuleText(m: RuleMarket, settleMode: string, creator?: string | null): string {
  const keys = m.outcomes.map((o) => o.key.toLowerCase());
  let what: string;
  if (m.kind === "total" || (keys.includes("over") && keys.includes("under"))) {
    what = m.line != null ? `the final ${m.unit || "count"}, over or under ${m.line}` : `the final ${m.unit || "count"}`;
  } else if (spreadSides(m)) {
    const sp = spreadSides(m)!;
    const unit = m.unit && m.unit !== "winner" ? m.unit : "points";
    what = `the final margin, ${sp.giver} giving ${sp.points} ${sp.points === 1 ? unit.replace(/s$/, "") : unit} (${sp.giver} ${fmtSpread(-sp.points)}, ${sp.getter} ${fmtSpread(sp.points)})`;
  } else if (keys.length === 2 && keys.includes("yes") && keys.includes("no")) {
    what = "whether it happens, yes or no";
  } else if (keys.includes("draw")) {
    what = "the final result, a draw is its own side";
  } else {
    what = "who wins";
  }
  const who = settleMode === "VOTE" ? "Majority vote confirms." : creator ? `${creator} confirms.` : "Creator confirms.";
  return `Settles on: ${what}. ${who}`;
}

export const SETTLE_RULE_DETAIL =
  "The creator records the result after it happens. If it's called off or can't be decided, it's a push and nothing changes hands. Anyone in the bet can flag a result they disagree with.";

// ---------- Pick slip ----------

/**
 * "If you win: +14.80 pts · If you lose: −10 pts", from the bet's stake and the price you lock
 * (lib/stakes.ts stakeTerms, the same math settlement uses). Count stakes also get
 * `units` ("You put up 4 meals to win 1") and `suggestPoints` when whole units can't match the odds.
 */
export function slipOutcome(stakeAmount: number, odds: number, stakeType: string, stakeLabel?: string | null): { win: string; lose: string; units?: string; suggestPoints: boolean } {
  // A custom stake is the stated thing, once, whatever the price: the rows say who would owe it.
  if (isCustomStake(stakeType)) {
    const thing = customStakeText(stakeLabel);
    return { win: `You're owed: ${thing}`, lose: `You owe: ${thing}`, suggestPoints: false };
  }
  const t = stakeTerms(stakeAmount, odds, stakeType);
  return {
    win: minus(formatStake(t.win, stakeType, true)),
    lose: minus(formatStake(-t.risk, stakeType, true)),
    ...(t.whole ? { units: `You put up ${formatStake(t.risk, stakeType)} to win ${t.win}` } : {}),
    suggestPoints: t.suggestPoints,
  };
}

// ---------- Amount visibility (§4.6) ----------

/**
 * Who may see stake amounts, nets and win/lose numbers on a bet (§4.6, P1 from QA at 3f37507): the
 * people ON the bet's sides, i.e.
 *  - anyone with a pick on it, and
 *  - anyone named as one of the bet's sides (so a friend sees the stake before committing), and
 *  - its creator only when they are a side themselves: they picked, or they are one of the bet's
 *    named sides (a participant in the bet input or an outcome label, matched to their username;
 *    "me" in the composer becomes the creator's username, see lib/nl/repair.ts).
 * A creator who only organizes or referees ("Lefty vs Righty", no pick) sees no amounts, and
 * neither do members of the bet's group who aren't on it, public-link visitors or signed-out viewers.
 * The bet page and the feed decide with this and load amounts only when true.
 */
export function canSeeAmounts(a: {
  viewerId: string | null | undefined;
  creatorId: string;
  /** Users with a pick on the bet (NOT participantsOf(), which always adds the creator). */
  pickerIds: readonly string[];
  /** The creator's username, to match against `sides`. Omit when the creator isn't the viewer. */
  creatorName?: string | null;
  /** The bet's named sides: betSideNames(). */
  sides?: readonly string[];
  /** The viewer's username: a friend named as one of the sides sees what they would be putting up before they pick. */
  viewerName?: string | null;
}): boolean {
  if (!a.viewerId) return false;
  if (a.pickerIds.includes(a.viewerId)) return true;
  if (a.viewerName && (a.sides ?? []).some((s) => sameSide(s, a.viewerName!))) return true;
  return a.viewerId === a.creatorId && !!a.creatorName && (a.sides ?? []).some((s) => sameSide(s, a.creatorName!));
}

/** Case- and spacing-insensitive name match; a side label's trailing spread ("TJ -2") and possessive ("TJ's") don't count. */
const sideKey = (s: string) =>
  sideName(s)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2019']s$/, "")
    .replace(/^@/, "")
    .replace(/\s+/g, " ")
    .trim();
function sameSide(side: string, username: string): boolean {
  const k = sideKey(side);
  return k.length > 0 && k === sideKey(username);
}

/**
 * A bet's named sides, for canSeeAmounts: the participants of its input (any template: participants,
 * playerA/B, sideA/B) plus its outcome labels. `input` is Bet.input (JSON string) or the parsed object.
 */
export function betSideNames(input: unknown, outcomeLabels: readonly string[] = []): string[] {
  let v: unknown = input;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      v = null;
    }
  }
  const out: string[] = [];
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.participants)) for (const x of o.participants) if (typeof x === "string") out.push(x);
    for (const k of ["playerA", "playerB", "sideA", "sideB"]) if (typeof o[k] === "string") out.push(o[k] as string);
  }
  return [...out, ...outcomeLabels];
}

/** The line a pick slip shows in place of amounts for viewers who can't see them. */
export const AMOUNTS_HIDDEN_NOTE = "Amounts show once you're in the bet.";

export type SlipView =
  | { visible: false; stake: string; note: string }
  | { visible: true; stake: string; win: string; lose: string; units?: string; suggestPoints: boolean };

/**
 * Everything the pick slip prints about the stake, under the same rule as the stake chip.
 * `stakeAmount` is null when the viewer can't see amounts (the server never sent it): then the slip
 * gets "Stakes private" (or "For bragging rights") and one calm note, with no units, no win/lose
 * numbers and no switch-to-points nudge.
 */
export function slipView(stakeType: string, stakeAmount: number | null | undefined, odds: number, stakeLabel?: string | null): SlipView {
  if (stakeAmount == null) return { visible: false, stake: stakeSummary(stakeType, 0, false), note: AMOUNTS_HIDDEN_NOTE };
  return { visible: true, stake: stakeSummary(stakeType, stakeAmount, true, undefined, stakeLabel), ...slipOutcome(stakeAmount, odds, stakeType, stakeLabel) };
}

/** The quiet row under a count stake when rounding drifts >25% from fair (§4.3). */
export function countStakeMismatch(stakeType: string): string | null {
  if (!isCountStake(stakeType) || isCustomStake(stakeType)) return null;
  return `Whole ${(STAKE_NAME[stakeType] ?? "unit").toLowerCase()} can't match these odds closely.`;
}

/** True when any of these prices would trip the "Switch to points" row for this stake. */
export function anySuggestPoints(stakeAmount: number, odds: number[], stakeType: string): boolean {
  return isCountStake(stakeType) && odds.some((o) => stakeTerms(stakeAmount, o, stakeType).suggestPoints);
}

// ---------- Make a line: price stepper ----------

/** Step American odds by ±delta, skipping the dead zone between −100 and +100. */
export function stepAmerican(odds: number, delta: number): number {
  let next = odds + delta;
  if (odds >= 100 && next < 100) next = -100 - (100 - next);
  else if (odds <= -100 && next > -100) next = 100 + (next + 100);
  if (next > -100 && next < 100) next = delta > 0 ? 100 : -100;
  // Keep inside what a proposal can carry (2%..98%).
  return Math.max(-4900, Math.min(4900, next));
}

/** Snap a total line onto .5 steps ("Pick a line ending in .5"). */
export function snapHalf(line: number): number {
  return Math.max(0.5, Math.floor(line) + 0.5);
}

// ---------- Settle up ----------

/** "Nov 13" */
export function shortDate(d: Date | string): string {
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/**
 * Countdown for "Not settled?" (undo of mark-paid): "23h left", "14m left", or null once the
 * window has closed. Hours round down so the label never promises more time than is left.
 */
export function undoLeft(paidAt: Date | string, now: Date | number = Date.now(), windowMs = 24 * 60 * 60 * 1000): string | null {
  const end = new Date(paidAt).getTime() + windowMs;
  const left = end - (typeof now === "number" ? now : now.getTime());
  if (left <= 0) return null;
  const mins = Math.floor(left / 60000);
  if (mins >= 60) return `${Math.floor(mins / 60)}h left`;
  return `${Math.max(1, mins)}m left`;
}

// ---------- Streaks ----------

/** Typographic streak, "W-3" / "L-1" (§2.1). */
export function streakText(s: { kind: "W" | "L"; count: number }): string {
  return `${s.kind}-${s.count}`;
}

// ---------- Monograms ----------

export const IDENTITY_COLORS = ["#7A8CFF", "#FF9F5A", "#4FD1C5", "#E879F9", "#F6D365", "#94A3B8", "#60A5FA", "#F87171"] as const;

/** Deterministic identity color for a player or group id. Never used for meaning. */
export function identityColor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return IDENTITY_COLORS[h % IDENTITY_COLORS.length];
}

/** 1-2 letter monogram: "Akhil" -> "A", "Sunday Run Club" -> "SR", "tj_23" -> "T". */
export function monogram(name: string, letters = 1): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .split(/[\s_-]+/)
    .filter(Boolean);
  if (!words.length) return "?";
  if (letters === 1 || words.length === 1) return words[0].slice(0, letters).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

// ---------- Friends price ladder ----------

export type LadderPick = { outcomeId: string; odds: number; user: { id: string; username: string } };
export type LadderRow = {
  id: string;
  outcomeId: string;
  /** market the row would lock into (a friend's offered line can live on another market) */
  marketId: string;
  side: string;
  odds: number;
  who: { id: string; username: string }[];
  /** current posted price: can be taken */
  current: boolean;
  offeredBy?: string | null;
};

/**
 * Friends' prices on one market (§4.2a), from real data only: the current posted price per
 * outcome, friends' ACTIVE lines that match it, then the distinct odds friends locked at.
 * Rows are grouped by side; within a side the best price for the taker (highest payout) comes
 * first, and current rows lead older ones at a tie.
 */
export function ladderRows(
  market: { id: string; outcomes: { id: string; label: string; odds: number }[]; picks: LadderPick[] },
  offered: { marketId: string; offeredBy: string; outcomes: { id: string; label: string; odds: number }[]; picks: LadderPick[] }[] = [],
): LadderRow[] {
  const rows: LadderRow[] = [];
  for (const o of market.outcomes) {
    const at = market.picks.filter((p) => p.outcomeId === o.id && p.odds === o.odds).map((p) => p.user);
    rows.push({ id: `cur:${o.id}`, outcomeId: o.id, marketId: market.id, side: o.label, odds: o.odds, who: at, current: true });
  }
  for (const f of offered) {
    for (const o of f.outcomes) {
      if (!market.outcomes.some((mo) => mo.label.trim().toLowerCase() === o.label.trim().toLowerCase())) continue;
      const at = f.picks.filter((p) => p.outcomeId === o.id).map((p) => p.user);
      rows.push({ id: `off:${o.id}`, outcomeId: o.id, marketId: f.marketId, side: o.label, odds: o.odds, who: at, current: true, offeredBy: f.offeredBy });
    }
  }
  const older = new Map<string, LadderRow>();
  for (const p of market.picks) {
    const o = market.outcomes.find((x) => x.id === p.outcomeId);
    if (!o || p.odds === o.odds) continue;
    const k = `${p.outcomeId}:${p.odds}`;
    const row = older.get(k) ?? { id: `old:${k}`, outcomeId: p.outcomeId, marketId: market.id, side: o.label, odds: p.odds, who: [], current: false };
    row.who.push(p.user);
    older.set(k, row);
  }
  rows.push(...older.values());
  const sideIndex = (r: LadderRow) => market.outcomes.findIndex((o) => o.label.trim().toLowerCase() === r.side.trim().toLowerCase());
  // Grouped by side in market order; within a side, best price for the taker (highest payout) first.
  return rows.sort((a, b) => sideIndex(a) - sideIndex(b) || b.odds - a.odds || Number(b.current) - Number(a.current));
}

// ---------- Stake chip ----------

const STAKE_NAME: Record<string, string> = { MONEY: "Money", MEALS: "Meals", CENTS: "Cents", CUSTOM: CUSTOM_STAKE_GENERIC };

/**
 * Stake chip copy (§4.2 item 2): "For bragging rights", "Money · $10 per pick", "Meals · whole units".
 * Count stakes (meals) aren't a flat amount per pick: the odds set how many whole units each side
 * puts up (lib/stakes.ts stakeTerms), so the chip says "whole units", or, when one price is known
 * (`odds`), the actual split: "4 meals to win 1". Amounts only for participants.
 * A custom stake reads as its text ("Loser washes the car"); that text is stake information, so it
 * is passed (and shown) only where amounts are: everyone else gets "Stakes private".
 */
export function stakeSummary(stakeType: string, stakeAmount: number, showAmount = true, odds?: number, stakeLabel?: string | null): string {
  if (!STAKE_NAME[stakeType]) return "For bragging rights";
  if (!showAmount) return "Stakes private";
  if (isCustomStake(stakeType)) return customStakeText(stakeLabel);
  if (isCountStake(stakeType)) {
    if (odds == null) return `${STAKE_NAME[stakeType]} · whole units`;
    const t = stakeTerms(stakeAmount, odds, stakeType);
    return `${formatStake(t.risk, stakeType)} to win ${t.win}`;
  }
  return `${STAKE_NAME[stakeType]} · ${formatStake(stakeAmount, stakeType)} per pick`;
}

/** Stake type as a short text chip for list cards (§2.4): no amounts, no glyphs. */
export function stakeTypeLabel(stakeType: string): string {
  return { MONEY: "IOU money", MEALS: "Meals", CENTS: "Cents", CUSTOM: CUSTOM_STAKE_GENERIC }[stakeType] ?? "Bragging";
}

/**
 * Feed copy for a stored activity row. Older BET_CREATED rows read "· 1 meal a pick", which is no
 * longer how count stakes work; show "· meals, whole units" instead. Signed odds in the text
 * ("locked TJ -362") get a real minus. Display only: the stored text is untouched.
 */
export function activityText(text: string): string {
  return fmtSideLabel(text.replace(/ · \d+(?:\.\d+)? meals? a pick\b/g, " · meals, whole units"));
}

/** Category as a typographic chip label, no pictograms: "Sports", "Video games". */
export function categoryText(c: string): string {
  return isCategory(c) ? CATEGORIES[c].label : "Custom";
}
