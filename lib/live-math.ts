/**
 * Live updates, the math half. Pure: no DB, no model, no server imports, so lib/bets.ts, the seed
 * script and unit tests can all use it.
 *
 * Someone posts "halftime, 3-2 Colombia" on an open bet. readUpdate pulls out what it can (a score,
 * who leads, how far along the game is) and mathReprice turns that into new fair probabilities for
 * the lines it can reason about:
 *   - winner / moneyline lines from the lead and the time left (Poisson for soccer-like scoring,
 *     a normal margin for high-scoring games, a race for "first to N"),
 *   - totals from what has been scored plus what is still expected, pinned at the clamp once decided,
 *   - spreads, "both teams score" and "wins by N+" props on the same model,
 *   - parlays as the product of their legs' new prices.
 * Anything else is left exactly where it was. The pre-game line (each outcome's opening price) is
 * what implies team strength. lib/live-update.ts tries the model first and falls back to this.
 */
import { compare, poissonVector } from "./odds/distributions";
import { PARLAY_NO, PARLAY_YES, parlayProb, type ParlayLeg } from "./parlay";

export const LIVE_MIN_P = 0.005;
export const LIVE_MAX_P = 0.995;
/** A market counts as moved when any side changed by at least this much. */
export const LIVE_MOVE_EPS = 0.005;
export const LINE_UPDATE_MIN = 2;
export const LINE_UPDATE_MAX = 280;
export const MAX_LINE_UPDATES = 20;

export type LiveOutcome = { key: string; label: string; /** current fair probability */ prob: number; /** opening (pre-game) fair probability, when known */ openProb?: number };
export type LiveMarket = { key: string; kind: string; label: string; line: number | null; legs?: ParlayLeg[] | null; outcomes: LiveOutcome[] };
export type LiveInput = {
  title: string;
  /** Everything the creator said making the bet (private; never rendered). Falls back to the prompt. */
  context: string | null;
  /** The creator's username: "me" / "we" in the context is their side. */
  creator?: string | null;
  /** Who is posting the update: "we" / "they" in the update is relative to them. */
  poster?: string | null;
  markets: LiveMarket[];
  /** Earlier updates on this bet, oldest first. */
  updates: { text: string; summary?: string | null }[];
  /** The new update. */
  text: string;
  /**
   * A real game's state from the scores feed, in place of reading `text`: the score per side (side 0
   * is the main line's first side), how much has been played, and how the sport scores.
   */
  game?: { bySide: [number, number]; elapsed: number; final: boolean; when: string; scoring: "poisson" | "normal"; sigma?: number; win0?: number | null } | null;
};
/** marketKey -> outcomeKey -> new fair probability. Only markets that were re-priced appear. */
export type LiveProbs = Record<string, Record<string, number>>;
export type LiveReprice = { probs: LiveProbs; summary: string; source: "ai" | "math" };

const clampP = (p: number) => Math.min(LIVE_MAX_P, Math.max(LIVE_MIN_P, Number.isFinite(p) ? p : 0.5));

/** Clamp every side to [0.005, 0.995] and renormalize so the market sums to 1 (a few rounds, so the bounds hold). */
export function clampNormalize(probs: number[]): number[] {
  let p = probs.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  for (let round = 0; round < 6; round++) {
    const s = p.reduce((a, b) => a + b, 0);
    p = s > 0 ? p.map((x) => x / s) : p.map(() => 1 / p.length);
    if (p.every((x) => x >= LIVE_MIN_P - 1e-12 && x <= LIVE_MAX_P + 1e-12)) break;
    p = p.map(clampP);
  }
  return p;
}

/** One line, collapsed whitespace, no control characters. Null when it is not 2 to 280 characters. */
export function cleanUpdateText(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t.length >= LINE_UPDATE_MIN && t.length <= LINE_UPDATE_MAX ? t : null;
}

// ---------------------------------------------------------------------------------------------
// Normal distribution helpers

function erf(x: number): number {
  const s = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
const phi = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));

/** Inverse normal CDF (Acklam's rational approximation). */
function probit(p: number): number {
  const q = Math.min(1 - 1e-9, Math.max(1e-9, p));
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425;
  if (q < lo) {
    const r = Math.sqrt(-2 * Math.log(q));
    return (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
  }
  if (q > 1 - lo) {
    const r = Math.sqrt(-2 * Math.log(1 - q));
    return -(((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1);
  }
  const r = q - 0.5;
  const s = r * r;
  return ((((((a[0] * s + a[1]) * s + a[2]) * s + a[3]) * s + a[4]) * s + a[5]) * r) / (((((b[0] * s + b[1]) * s + b[2]) * s + b[3]) * s + b[4]) * s + 1);
}

/** Find x in [lo, hi] with f(x) = target for an increasing f. */
function solveUp(f: (x: number) => number, target: number, lo: number, hi: number): number {
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---------------------------------------------------------------------------------------------
// Reading the update

const WORD_NUM: Record<string, number> = {
  zero: 0, nil: 0, nothing: 0, love: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
};
const ORDINAL: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4, fifth: 5, "5th": 5, sixth: 6, "6th": 6, seventh: 7, "7th": 7, eighth: 8, "8th": 8, ninth: 9, "9th": 9, last: -1, final: -1 };
const ORD = "(first|1st|second|2nd|third|3rd|fourth|4th|fifth|5th|sixth|6th|seventh|7th|eighth|8th|ninth|9th|last|final)";

/** Lowercase, straight quotes, and number words as digits ("three to two" -> "3 to 2", "two nil" -> "2 0"). */
function plain(text: string): string {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2212]/g, "-")
    .replace(/\b(zero|nil|nothing|love|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)\b(?!\s*(?:of|more|or|team|teams|half|halves|all))/g, (w) => String(WORD_NUM[w]))
    .replace(/\s+/g, " ")
    .trim();
}

const RACE = /\b(?:first\s+(?:one\s+)?to|game\s+(?:is\s+)?to|games\s+to|race\s+to|play(?:ing|s)?\s+to|going\s+to|up\s+to|win\s+at)\s+(\d{1,3})\b/;

export type Scoring = "poisson" | "normal" | "race";
export type Reading = {
  /** The two numbers as written, when a full score was found. */
  score: [number, number] | null;
  /** Lead size when only a margin was said ("up 2"). */
  margin: number | null;
  tied: boolean;
  /** Index of the leading side (0 or 1), when it could be told. */
  leader: 0 | 1 | null;
  /** Score per side, [side 0, side 1], when both the score and who has which number are known. */
  bySide: [number, number] | null;
  /** Share of the game already played, 0..1. Null when nothing was said about time. */
  elapsed: number | null;
  final: boolean;
  /** "first to N" target, from the update, the lines or the context. */
  target: number | null;
  /** Short phrase for the summary: "Halftime", "60th minute", "5 minutes left". */
  when: string;
};

type Side = { index: 0 | 1; label: string; aliases: string[] };

const GENERIC = new Set(["team", "the", "yes", "no", "draw", "tie", "over", "under", "me", "you", "and", "side", "a", "b", "fc", "united", "city"]);
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const isDraw = (o: { key: string; label: string }) => /^(draw|tie|x)$/i.test(o.key.trim()) || /^(draw|tie)$/i.test(o.label.trim());
const SIGNED = /\s*\(?([+\-\u2212])\s?(\d+(?:\.\d+)?)\)?\s*$/;

/** Names a side label answers to: the whole label, each member ("A + B"), and a club in parentheses. */
export function sideAliases(label: string): string[] {
  const noSpread = label.replace(SIGNED, "");
  const clubs = [...noSpread.matchAll(/\(([^)]+)\)/g)].map((m) => m[1]);
  const base = noSpread.replace(/\([^)]*\)/g, " ");
  const members = base.split(/\s*(?:\+|&|,|\/|\band\b)\s*/i);
  const out = new Set<string>();
  for (const raw of [base, ...members, ...clubs]) {
    const a = plain(raw).replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
    if (a.length < 2 || GENERIC.has(a)) continue;
    out.add(a);
    const noTeam = a.replace(/^team\s+/, "");
    if (noTeam !== a && noTeam.length >= 2 && !GENERIC.has(noTeam)) out.add(noTeam);
  }
  return [...out];
}

/** The bet's two sides: the first winner-type line with exactly two real sides (a draw may ride along). */
export function mainSides(markets: LiveMarket[]): { market: LiveMarket; sides: [Side, Side] } | null {
  // A plain winner line first; a spread only when there is nothing else (its price is not the pre-game win chance).
  for (const spreads of [false, true]) {
    for (const m of markets) {
      if (m.legs?.length) continue;
      if (m.kind !== "moneyline" && m.kind !== "winner") continue;
      const real = m.outcomes.filter((o) => !isDraw(o));
      if (real.length !== 2 || m.outcomes.length > 3) continue;
      if (real.some((o) => /^(yes|no|over|under)\b/i.test(o.label.trim()))) continue;
      if (real.some((o) => SIGNED.test(o.label)) !== spreads) continue;
      const sides = real.map((o, i) => ({ index: i as 0 | 1, label: o.label, aliases: sideAliases(o.label) })) as [Side, Side];
      if (!sides[0].aliases.length || !sides[1].aliases.length) continue;
      if (sides[0].aliases.some((a) => sides[1].aliases.includes(a))) continue;
      return { market: m, sides };
    }
  }
  return null;
}

const sideOf = (sides: [Side, Side], name: string | null | undefined): 0 | 1 | null => {
  const n = name ? plain(name).replace(/[^a-z0-9' ]+/g, " ").trim() : "";
  if (!n) return null;
  const hit = sides.filter((s) => s.aliases.includes(n));
  return hit.length === 1 ? hit[0].index : null;
};

type Mention = { side: 0 | 1; at: number; end: number };
/** A pronoun nobody could place: it still holds its spot, so a name next to it is not handed to someone further away. */
type Blocker = { side: null; at: number; end: number };

function mentionsIn(text: string, sides: [Side, Side], firstPerson: 0 | 1 | null): Mention[] {
  const out: Mention[] = [];
  const all = sides.flatMap((s) => s.aliases.map((a) => ({ a, side: s.index }))).sort((x, y) => y.a.length - x.a.length);
  const taken: [number, number][] = [];
  const free = (at: number, end: number) => taken.every(([s, e]) => end <= s || at >= e);
  for (const { a, side } of all) {
    const re = new RegExp(`(?<![a-z0-9])${esc(a)}(?:'s)?(?![a-z0-9])`, "g");
    for (const m of text.matchAll(re)) {
      const at = m.index ?? 0;
      const end = at + m[0].length;
      if (!free(at, end)) continue;
      taken.push([at, end]);
      out.push({ side, at, end });
    }
  }
  if (firstPerson != null) {
    for (const m of text.matchAll(/(?<![a-z0-9'])(we're|we are|we|us|our team|our|i'm|i am|i|me|my team|my)(?![a-z0-9'])/g)) {
      const at = m.index ?? 0;
      if (free(at, at + m[0].length)) out.push({ side: firstPerson, at, end: at + m[0].length });
    }
    const other = (1 - firstPerson) as 0 | 1;
    for (const m of text.matchAll(/(?<![a-z0-9'])(they're|they are|they|them|their)(?![a-z0-9'])/g)) {
      const at = m.index ?? 0;
      if (free(at, at + m[0].length)) out.push({ side: other, at, end: at + m[0].length });
    }
  }
  return out.sort((x, y) => x.at - y.at);
}

const STOP = new Set(
  (
    "the and but for with from this that these those then than they them their there here have has had was were are is be been being will would could should can not its it's " +
    "game games match matches play playing played plays team teams side sides score scores scored goal goals point points line lines bet bets odds over under total totals win wins winning winner lose loses losing loser " +
    "first second third fourth half quarter minute minutes left final time halftime today tonight tomorrow who what when where why how " +
    "buys dinner lunch loser pays meal meals drinks beer think thinks know better best worse good bad more less much many some any all each every one two three four five six seven eight nine ten " +
    "against versus vs because since always never usually really just like going gonna want wants got get gets take takes pick picks picked chose using use"
  ).split(" "),
);
const SEPARATOR = /(?<![a-z0-9])(?:vs\.?|versus|against|verse|verses|while|but)(?![a-z0-9])|[.,;!?\n]/g;
const PRONOUN = /(?<![a-z0-9'])(we're|we are|we|us|our|i'm|i am|i|me|my|they're|they are|they|them|their)(?![a-z0-9'])/g;

/**
 * In-game team names from the context: "me and AJ are playing as Colombia against TJ and Rishi as
 * Argentina" gives Colombia to the side with AJ and Argentina to the side with Rishi. A name goes to
 * the nearest person mention that is not across a "vs" / "against" / sentence break from it, and only
 * when every place it appears agrees.
 */
export function teamNamesFromContext(context: string | null | undefined, sides: [Side, Side], creator?: string | null): Record<string, 0 | 1> {
  const raw = (context ?? "").normalize("NFKC").replace(/[\u2018\u2019]/g, "'");
  if (!raw.trim()) return {};
  const lower = raw.toLowerCase();
  const creatorSide = sideOf(sides, creator);
  const people: (Mention | Blocker)[] = mentionsIn(lower, sides, creatorSide);
  if (!people.length) return {};
  if (creatorSide == null) for (const m of lower.matchAll(PRONOUN)) people.push({ side: null, at: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
  const breaks = [...lower.matchAll(SEPARATOR)].map((m) => m.index ?? 0);
  const known = new Set(sides.flatMap((s) => s.aliases));
  const votes = new Map<string, Set<0 | 1>>();
  const consider = (found: string, at: number) => {
    // A trailing full stop belongs to the sentence, not the name (and it is a break we must still see).
    const name = found.replace(/[.'-]+$/, "");
    const key = name.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
    if (key.length < 3 || known.has(key) || key.split(" ").every((w) => STOP.has(w) || w.length < 2)) return;
    if (people.some((p) => at < p.end && at + name.length > p.at)) return;
    const end = at + name.length;
    let best: { side: 0 | 1 | null; gap: number } | null = null;
    for (const p of people) {
      const [a, b] = p.end <= at ? [p.end, at] : [end, p.at];
      if (b < a || breaks.some((x) => x >= a && x < b)) continue;
      const gap = b - a;
      if (!best || gap < best.gap) best = { side: p.side, gap };
    }
    if (!best || best.side == null || best.gap > 80) return;
    const set = votes.get(key) ?? new Set<0 | 1>();
    set.add(best.side);
    votes.set(key, set);
  };
  // Capitalized names anywhere ("Colombia", "Real Madrid"), and whatever follows "as" / "using" / "picked".
  for (const m of raw.matchAll(/(?<![A-Za-z0-9'])([A-Z][A-Za-z0-9'.-]*(?:[ \t]+[A-Z][A-Za-z0-9'.-]*){0,2})/g)) {
    const at = m.index ?? 0;
    consider(m[1], at);
    // "Colombia TJ": a name run together with a person still gets read word by word.
    if (/[ \t]/.test(m[1])) for (const w of m[1].matchAll(/[^ \t]+/g)) consider(w[0], at + (w.index ?? 0));
  }
  for (const m of lower.matchAll(/(?<![a-z0-9'])(?:as|using|picked|chose|choosing|playing with|plays with|is on|are on|am on)\s+(?:the\s+)?([a-z][a-z0-9'-]{2,}(?:\s+[a-z][a-z0-9'-]{2,})?)/g)) {
    const at = (m.index ?? 0) + m[0].length - m[1].length;
    const [first, second] = m[1].split(" ");
    consider(first, at);
    if (second && !STOP.has(second)) consider(m[1], at);
  }
  const out: Record<string, 0 | 1> = {};
  for (const [name, set] of votes) if (set.size === 1) out[name] = [...set][0];
  return out;
}

const LEN_BY_SPORT: [RegExp, number][] = [
  [/\b(soccer|fifa|fc ?\d\d|futbol|goals?|premier league|champions league)\b/, 90],
  [/\b(basketball|nba|2k|hoops)\b/, 48],
  [/\b(football|nfl|madden|hockey|nhl)\b/, 60],
];

function gameMinutes(about: string): number {
  for (const [re, n] of LEN_BY_SPORT) if (re.test(about)) return n;
  return 60;
}

function scoringOf(about: string, score: [number, number] | null, target: number | null): Scoring {
  if (target != null) return "race";
  if (/\b(soccer|fifa|fc ?\d\d|futbol|goals?|hockey|nhl|rocket league|water polo|penalt\w*)\b/.test(about)) return "poisson";
  if (/\b(basketball|nba|2k|hoops|points|football|nfl|madden|touchdowns?|rugby|cricket|runs)\b/.test(about)) return "normal";
  return score && Math.max(...score) > 9 ? "normal" : "poisson";
}

function readClock(t: string, minutes: number): { elapsed: number | null; final: boolean; when: string } {
  const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
  if (/\b(final score|full[- ]?time|game over|it's over|its over|finished|ended|just ended|ft)\b/.test(t) || (/\bfinal\b/.test(t) && !/\bfinal\s+(quarter|minutes?|seconds?|stretch|third|period|set|round|frame|hole|inning|play|drive|possession)\b/.test(t)))
    return { elapsed: 1, final: true, when: "Final" };
  if (/\b(overtime|extra time|penalties|penalty shootout|shootout|sudden death)\b/.test(t) || /(?<![a-z])ot(?![a-z])/.test(t)) return { elapsed: 0.97, final: false, when: "Overtime" };

  // "5 minutes left", optionally inside a period: "5 minutes left in the third".
  const leftN = /(\d{1,3})\s*(?:minutes?|mins?|min)\s*(?:left|remaining|to go|to play)/.exec(t)?.[1] ?? (/\ba minute (?:left|remaining|to go)\b/.test(t) ? "1" : null);
  const inPeriod = new RegExp(`\\b(?:in|of)\\s+(?:the\\s+)?${ORD}\\s*(quarter|half|period)?`).exec(t);
  if (leftN != null) {
    const n = Number(leftN);
    const when = `${n} minute${n === 1 ? "" : "s"} left`;
    if (inPeriod) {
      const unit = inPeriod[2] === "half" ? 2 : inPeriod[2] === "period" ? 3 : 4;
      const idx = ORDINAL[inPeriod[1]] === -1 ? unit : Math.min(unit, ORDINAL[inPeriod[1]]);
      const per = minutes / unit;
      return { elapsed: clamp01((idx - 1 + clamp01(1 - n / per)) / unit), final: false, when: `${when} in the ${inPeriod[1]}${inPeriod[2] ? ` ${inPeriod[2]}` : ""}` };
    }
    return { elapsed: clamp01(Math.max(0.05, 1 - n / minutes)), final: false, when };
  }
  if (/\b\d{1,2}\s*(?:seconds?|secs?)\s*(?:left|remaining|to go)\b/.test(t)) return { elapsed: 0.99, final: false, when: "Seconds left" };
  if (/\b(half[- ]?time|at the half|the half|at half|halfway|half way|midway)\b/.test(t) || /(?<![a-z])ht(?![a-z])/.test(t)) return { elapsed: 0.5, final: false, when: "Halftime" };

  const minute = /(\d{1,3})(?:st|nd|rd|th)?\s*(?:minute|min\b|')/.exec(t) ?? /\bminute\s+(\d{1,3})\b/.exec(t);
  if (minute) {
    const n = Number(minute[1]);
    const sfx = n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
    return { elapsed: clamp01(n / minutes), final: false, when: `${n}${sfx} minute` };
  }

  const period = new RegExp(`\\b(end of|after|start of|beginning of|early in|early|late in|late|midway through|going into|heading into)?\\s*(?:the\\s+)?${ORD}\\s*(quarter|half|period|inning|set)\\b`).exec(t) ?? /\b(end of|after|start of)?\s*()q([1-4])\b/.exec(t);
  if (period) {
    const isQ = period[3] != null && /^[1-4]$/.test(period[3]);
    const unitName = isQ ? "quarter" : period[3];
    const unit = unitName === "half" ? 2 : unitName === "period" ? 3 : unitName === "inning" ? 9 : unitName === "set" ? 3 : 4;
    const raw = isQ ? Number(period[3]) : ORDINAL[period[2]];
    const idx = raw === -1 ? unit : Math.min(unit, raw);
    const how = period[1] ?? "";
    const pos = /end of|after/.test(how) ? 1 : /start of|beginning of|going into|heading into/.test(how) ? 0 : /early/.test(how) ? 0.2 : /late/.test(how) ? 0.85 : 0.5;
    const name = isQ ? `Q${raw}` : `${period[2]} ${unitName}`;
    const elapsed = clamp01((idx - 1 + pos) / unit);
    if (elapsed >= 1) return { elapsed: 1, final: true, when: "Final" };
    return { elapsed, final: false, when: `${how ? `${how[0].toUpperCase()}${how.slice(1)} the` : "In the"} ${name}`.replace(/\s+/g, " ") };
  }
  const holes = /\b(?:through|after|thru)\s+(\d{1,2})\s*(?:holes?)?\b/.exec(t);
  if (holes && /\b(hole|holes|golf|round|front nine|back nine)\b/.test(t)) return { elapsed: clamp01(Number(holes[1]) / 18), final: false, when: `Through ${holes[1]}` };
  if (/\b(just started|just kicked off|kick(?:ed)?[- ]?off|tip(?:ped)?[- ]?off|opening minutes|first few minutes)\b/.test(t)) return { elapsed: 0.05, final: false, when: "Early" };
  if (/\b(early|early on)\b/.test(t)) return { elapsed: 0.2, final: false, when: "Early" };
  if (/\b(late|almost over|nearly over|closing minutes|dying minutes|about to end|winding down)\b/.test(t)) return { elapsed: 0.88, final: false, when: "Late" };
  return { elapsed: null, final: false, when: "" };
}

const LEAD_WORD = /(?<![a-z])(winning|leading|leads|lead|ahead|in front|on top|beating|beat|won|wins|win|cruising|dominating|up)(?![a-z])/g;
const TRAIL_WORD = /(?<![a-z])(losing|trailing|trails|trail|behind|lost|loses|lose|getting beat|getting cooked|getting smoked|getting destroyed|down)(?![a-z])/g;

/** Everything the math can get out of one update. `sides` come from mainSides; teams from the context. */
export function readUpdate(text: string, opts: { sides?: [Side, Side] | null; teams?: Record<string, 0 | 1>; posterSide?: 0 | 1 | null; about?: string; target?: number | null } = {}): Reading {
  const t = plain(text);
  const about = `${plain(opts.about ?? "")} ${t}`;
  const said = RACE.exec(t);
  const target = said ? Number(said[1]) : (opts.target ?? null);
  // Take the "first to 11" phrase out so its number is never read as half of a score.
  const body = t.replace(new RegExp(RACE.source, "g"), " ");

  // Score: "3-2", "3 to 2", "3:2". Not part of a decimal, a line, a time or a count of minutes.
  let score: [number, number] | null = null;
  for (const m of body.matchAll(/(?<![\d.+])(\d{1,3})\s*(?:-|:|to)\s*(\d{1,3})(?![\d.]|\s*(?:minutes?|mins?|seconds?|secs?|left|percent|%|st\b|nd\b|rd\b|th\b))/g)) {
    score = [Number(m[1]), Number(m[2])];
    break;
  }
  let tied = false;
  let margin: number | null = null;
  const level = /\b(?:tied|tie|level|even|all square|drawn|deadlocked)(?:\s+up)?(?:\s+(?:at|on))?\s+(\d{1,3})\b/.exec(body) ?? /\b(\d{1,3})[\s-]+(?:all|apiece|each|a piece)\b/.exec(body);
  if (!score && level) score = [Number(level[1]), Number(level[1])];
  if (score && score[0] === score[1]) tied = true;
  else if (!score && /\b(tied|tie game|level|all square|deadlocked|drawing)\b/.test(body)) tied = true;
  const by = /\b(?:up|ahead|leading|leads|lead|winning|down|behind|trailing|trails|losing)\s+(?:by\s+)?(\d{1,3}|a goal|a point|a bucket|a run)\b(?!\s*(?:-|:|to)\s*\d)/.exec(body);
  if (!score && by) margin = /^\d/.test(by[1]) ? Number(by[1]) : 1;

  const clock = readClock(body, gameMinutes(about));

  // Who leads.
  let leader: 0 | 1 | null = null;
  let bySide: [number, number] | null = null;
  const sides = opts.sides ?? null;
  if (sides) {
    const withTeams: [Side, Side] = [
      { ...sides[0], aliases: [...sides[0].aliases, ...Object.entries(opts.teams ?? {}).filter(([, s]) => s === 0).map(([n]) => n)] },
      { ...sides[1], aliases: [...sides[1].aliases, ...Object.entries(opts.teams ?? {}).filter(([, s]) => s === 1).map(([n]) => n)] },
    ];
    const ms = mentionsIn(body, withTeams, opts.posterSide ?? null);
    const other = (s: 0 | 1) => (1 - s) as 0 | 1;
    const nearest = (at: number, end: number): Mention | null => {
      const before = ms.filter((m) => m.end <= at).pop();
      const after = ms.find((m) => m.at >= end);
      if (before && after) return at - before.end <= after.at - end + 6 ? before : after;
      return before ?? after ?? null;
    };

    // "Colombia 3, Argentina 2": each side with its own number.
    const own: Partial<Record<0 | 1, number>> = {};
    for (const m of ms) {
      const n = /^\s*(?:has|have|with|on|at|got|:|-)?\s*(\d{1,3})(?![\d.]|\s*(?:-|:|to)\s*\d)/.exec(body.slice(m.end, m.end + 14));
      if (n && own[m.side] == null) own[m.side] = Number(n[1]);
    }
    if (own[0] != null && own[1] != null) {
      bySide = [own[0], own[1]];
      score = score ?? [own[0], own[1]];
      tied = own[0] === own[1];
      leader = tied ? null : own[0] > own[1] ? 0 : 1;
    } else if (!tied) {
      // "losing to Colombia": the name after "to" is the one in front.
      const loseTo = /(?<![a-z])(?:losing|lost|trailing|down|behind)\b[^.;,]{0,24}?\bto\s+/.exec(body);
      const afterTo = loseTo ? ms.find((m) => m.at >= loseTo.index + loseTo[0].length - 1 && m.at <= loseTo.index + loseTo[0].length + 4) : null;
      const leadHits = [...body.matchAll(LEAD_WORD)];
      const trailHits = [...body.matchAll(TRAIL_WORD)];
      if (afterTo) leader = afterTo.side;
      else if (trailHits.length) {
        const w = trailHits[0];
        const who = nearest(w.index ?? 0, (w.index ?? 0) + w[0].length);
        if (who) leader = other(who.side);
      } else if (leadHits.length) {
        const w = leadHits[0];
        const who = nearest(w.index ?? 0, (w.index ?? 0) + w[0].length);
        if (who) leader = who.side;
      } else if (score && ms.length) {
        const distinct = [...new Set(ms.map((m) => m.side))];
        if (distinct.length === 1) leader = distinct[0]; // "3-2 Colombia": the side named has the lead
        else leader = score[0] >= score[1] ? ms[0].side : other(ms[0].side); // "Colombia vs Argentina, 3-2": numbers in the order named
      } else if (margin != null && ms.length && new Set(ms.map((m) => m.side)).size === 1) leader = ms[0].side;
      if (leader != null && score) bySide = leader === 0 ? [Math.max(...score), Math.min(...score)] : [Math.min(...score), Math.max(...score)];
    }
    if (tied && score) bySide = [score[0], score[1]];
  } else if (tied && score) bySide = [score[0], score[1]];

  return { score, margin, tied, leader, bySide, elapsed: clock.elapsed, final: clock.final, target, when: clock.when };
}

// ---------------------------------------------------------------------------------------------
// Models

/** P(X + d > Y), P(X + d = Y), P(X + d < Y) for independent count pmfs and a (possibly fractional) head start d for X. */
function compareShift(a: number[], b: number[], d: number): { win: number; tie: number; lose: number } {
  if (d === 0) {
    const c = compare(a, b);
    return { win: c.aWins, tie: c.tie, lose: c.bWins };
  }
  let win = 0;
  let tie = 0;
  let lose = 0;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      const p = a[i] * b[j];
      const v = i + d - j;
      if (v > 1e-9) win += p;
      else if (v < -1e-9) lose += p;
      else tie += p;
    }
  return { win, tie, lose };
}

const POIS_MAX = 28;
const pois = (lambda: number) => (lambda <= 1e-9 ? [1] : poissonVector(lambda, POIS_MAX));
const pOver = (dist: number[], need: number) => dist.reduce((s, p, k) => (k > need ? s + p : s), 0);

/** Default full-game expected goals for a casual soccer-like game (lib/odds/models.ts BASE_GOALS, both sides). */
const DEFAULT_GOALS = 3.1;
/** How much the pace so far counts against the pre-game rate: nothing at kickoff, 30% at the half, capped at half. */
const paceWeight = (elapsed: number) => Math.min(0.5, 0.6 * elapsed);

/** Probability the first side wins a race where it needs `a` more points and the other needs `b`, at `p` per point. */
export function raceProb(a: number, b: number, p: number): number {
  if (a <= 0) return 1;
  if (b <= 0) return 0;
  let total = 0;
  let coef = 1; // C(a - 1 + k, k)
  for (let k = 0; k < b; k++) {
    if (k > 0) coef = (coef * (a - 1 + k)) / k;
    total += coef * Math.pow(p, a) * Math.pow(1 - p, k);
  }
  return Math.min(1, Math.max(0, total));
}

type Model = {
  scoring: Scoring;
  /** P(side 0 finishes with margin + h > 0), tie (= 0), lose, from here. */
  margin: (h: number) => { win: number; tie: number; lose: number };
  /** P(final game total > line), or null when the score so far is unknown. */
  totalOver: ((line: number) => number) | null;
  /** P(side i's own final total > line). */
  sideOver: ((side: 0 | 1, line: number) => number) | null;
  /** P(both sides end with at least one). */
  bothScore: number | null;
};

const open2 = (o: LiveOutcome[]) => {
  const [a, b] = o.map((x) => x.openProb ?? x.prob);
  return a + b > 0 ? a / (a + b) : 0.5;
};

function gameTotalMarket(markets: LiveMarket[], sides: [Side, Side] | null): { line: number; overOpen: number } | null {
  for (const m of markets) {
    const t = totalShape(m, sides);
    if (t?.scope === "game") return { line: t.line, overOpen: t.over.openProb ?? t.over.prob };
  }
  return null;
}

/** Is this an over/under on the score itself (the game's, or one side's)? Corners, cards and player props are not. */
function totalShape(m: LiveMarket, sides: [Side, Side] | null): { scope: "game" | 0 | 1; line: number; over: LiveOutcome; under: LiveOutcome } | null {
  if (m.legs?.length || m.outcomes.length !== 2) return null;
  const over = m.outcomes.find((o) => /^over$/i.test(o.key) || /^over\b/i.test(o.label.trim()));
  const under = m.outcomes.find((o) => /^under$/i.test(o.key) || /^under\b/i.test(o.label.trim()));
  if (!over || !under) return null;
  const line = m.line ?? Number(/(\d+(?:\.\d+)?)/.exec(over.label)?.[1] ?? NaN);
  if (!Number.isFinite(line)) return null;
  const label = plain(`${m.label}`);
  if (/\b(corners?|cards?|fouls?|shots?|assists?|rebounds?|saves?|yards?|passes|tackles|offsides?|minutes?|time|turnovers?|steals?|blocks?|threes|three pointers|aces|kills|deaths)\b/.test(label)) return null;
  if (sides) {
    const hit = mentionsIn(label, sides, null);
    const distinct = [...new Set(hit.map((h) => h.side))];
    if (distinct.length === 1) return { scope: distinct[0], line, over, under };
    if (distinct.length === 2) return { scope: "game", line, over, under };
  }
  // No side named: it is the game total only when nothing else (a player's name) is in the label.
  const rest = label
    .replace(/\d+(?:\.\d+)?/g, " ")
    .replace(/\b(total|totals|combined|game|match|both|teams?|sides?|over|under|o\/u|ou|goals?|points?|runs?|score|scored|final|full|time|in|the|of|a|an|line|number|how|many|will|be|there|or|more|less|than|at|least)\b/g, " ")
    .replace(/[^a-z]+/g, " ")
    .trim();
  return rest ? null : { scope: "game", line, over, under };
}

function buildModel(input: LiveInput, r: Reading, main: { market: LiveMarket; sides: [Side, Side] } | null, about: string): Model | null {
  const scoring = input.game?.scoring ?? scoringOf(about, r.score, r.target);
  const f = r.final ? 1 : Math.min(0.995, Math.max(0, r.elapsed ?? 0.5));
  const rem = 1 - f;
  const real = main ? main.market.outcomes.filter((o) => !isDraw(o)) : null;
  const pOpen = real ? Math.min(0.97, Math.max(0.03, open2(real))) : 0.5;
  const sA = r.bySide?.[0] ?? null;
  const sB = r.bySide?.[1] ?? null;
  // Lead of side 0: from the score per side, else from a bare margin with a known leader, else unknown.
  const lead = sA != null && sB != null ? sA - sB : r.tied ? 0 : r.margin != null && r.leader != null ? (r.leader === 0 ? r.margin : -r.margin) : null;
  const soFar = r.score ? r.score[0] + r.score[1] : null;
  const total = gameTotalMarket(input.markets, main?.sides ?? null);

  if (scoring === "race") {
    const T = r.target!;
    if (sA == null || sB == null || !(T > 0)) return null;
    const p = solveUp((x) => raceProb(T, T, x), pOpen, 0.02, 0.98);
    const win = raceProb(T - sA, T - sB, p);
    return { scoring, margin: (h) => (h === 0 ? { win, tie: 0, lose: 1 - win } : { win: NaN, tie: 0, lose: NaN }), totalOver: null, sideOver: null, bothScore: null };
  }

  if (scoring === "poisson") {
    const overOpen = total ? Math.min(0.97, Math.max(0.03, total.overOpen)) : null;
    const muPre = total && overOpen != null ? solveUp((mu) => pOver(pois(mu), total.line), overOpen, 0.05, 30) : DEFAULT_GOALS;
    const share = solveUp(
      (s) => {
        const c = compare(pois(muPre * s), pois(muPre * (1 - s)));
        return c.aWins + c.tie / 2;
      },
      pOpen,
      0.02,
      0.98,
    );
    // What is left: the pre-game rate, nudged toward the pace the game has actually shown.
    const pace = soFar != null && f >= 0.15 ? soFar / f : null;
    const muFull = pace != null ? (1 - paceWeight(f)) * muPre + paceWeight(f) * pace : muPre;
    const muRem = Math.max(0, rem * muFull);
    const a = pois(muRem * share);
    const b = pois(muRem * (1 - share));
    const sum = pois(muRem);
    return {
      scoring,
      margin: (h) => (lead == null ? { win: NaN, tie: NaN, lose: NaN } : compareShift(a, b, lead + h)),
      totalOver: soFar == null ? null : (line) => pOver(sum, line - soFar),
      sideOver: sA == null || sB == null ? null : (side, line) => pOver(side === 0 ? a : b, line - (side === 0 ? sA : sB)),
      bothScore: sA == null || sB == null ? null : (sA > 0 ? 1 : 1 - a[0]) * (sB > 0 ? 1 : 1 - b[0]),
    };
  }

  // High-scoring games: the final margin is roughly normal around the current lead plus the favorite's edge over what is left.
  const expTotal = total?.line ?? (soFar != null && f >= 0.15 ? soFar / f : null);
  const sigma = input.game?.sigma ?? (expTotal ? Math.min(20, Math.max(4, 0.9 * Math.sqrt(expTotal))) : 12);
  const edge = sigma * probit(pOpen);
  const sdTotalFull = expTotal ? 1.3 * Math.sqrt(expTotal) : 15;
  const muPre = total ? total.line + probit(Math.min(0.97, Math.max(0.03, total.overOpen))) * sdTotalFull : expTotal;
  const pace = soFar != null && f >= 0.15 ? soFar / f : null;
  const muFull = muPre != null && pace != null ? (1 - paceWeight(f)) * muPre + paceWeight(f) * pace : (muPre ?? pace);
  const marginFn = (h: number) => {
    if (lead == null) return { win: NaN, tie: NaN, lose: NaN };
    const d = lead + h;
    if (rem <= 1e-6) return { win: d > 0 ? 1 : 0, tie: d === 0 ? 1 : 0, lose: d < 0 ? 1 : 0 };
    const win = phi((d + edge * rem) / (sigma * Math.sqrt(rem)));
    return { win, tie: 0, lose: 1 - win };
  };
  const over = (mean: number, have: number, line: number) => {
    if (have > line) return 1;
    if (rem <= 1e-6) return 0;
    const sd = Math.max(1, 1.3 * Math.sqrt(Math.max(mean, 1)));
    return phi((have + mean - line) / sd);
  };
  return {
    scoring,
    margin: marginFn,
    totalOver: soFar == null || muFull == null ? null : (line) => over(rem * muFull, soFar, line),
    sideOver: sA == null || sB == null || muFull == null ? null : (side, line) => over((rem * muFull) / 2 + ((side === 0 ? 1 : -1) * edge * rem) / 2, side === 0 ? sA : sB, line),
    bothScore: null,
  };
}

/** Which of the bet's two sides an outcome label is (by any shared name), or null. */
function outcomeSide(label: string, sides: [Side, Side]): 0 | 1 | null {
  const mine = sideAliases(label);
  const hit = sides.filter((s) => s.aliases.some((a) => mine.includes(a)));
  return hit.length === 1 ? hit[0].index : null;
}

const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
const tidy = (label: string) => label.replace(/\s+/g, " ").trim().replace(/(^|[\s(])-(?=\d)/g, "$1\u2212");

export type LiveMove = { market: string; side: string; from: number; to: number; decided: boolean };

/** The biggest-moving side of each re-priced market: the `first` market (the winner line) leads, then the largest moves, parlays last. */
export function movesOf(markets: LiveMarket[], probs: LiveProbs, eps = LIVE_MOVE_EPS, first?: string | null): LiveMove[] {
  const out: (LiveMove & { rank: number; size: number })[] = [];
  for (const m of markets) {
    const next = probs[m.key];
    if (!next) continue;
    const parlay = !!m.legs?.length;
    let best: LiveOutcome | null = null;
    for (const o of m.outcomes) {
      if (next[o.key] == null) continue;
      // A parlay is always read from its "all legs hit" side.
      if (parlay) {
        if (o.key === PARLAY_YES || !best) best = o;
        continue;
      }
      if (!best || next[o.key] - o.prob > next[best.key] - best.prob) best = o;
    }
    if (!best || Math.abs(next[best.key] - best.prob) < eps) continue;
    const side = parlay ? m.label : m.outcomes.length === 2 && /^(yes|no)$/i.test(best.label.trim()) ? `${m.label}: ${best.label}` : best.label;
    out.push({ market: m.label, side: tidy(side), from: best.prob, to: next[best.key], decided: next[best.key] >= LIVE_MAX_P - 1e-6, rank: parlay ? 2 : m.key === first ? 0 : 1, size: Math.abs(next[best.key] - best.prob) });
  }
  return out.sort((a, b) => a.rank - b.rank || b.size - a.size).map(({ market, side, from, to, decided }) => ({ market, side, from, to, decided }));
}

/** Which markets actually moved (any side by at least eps). */
export function movedKeys(markets: LiveMarket[], probs: LiveProbs, eps = LIVE_MOVE_EPS): string[] {
  return markets.filter((m) => probs[m.key] && m.outcomes.some((o) => probs[m.key][o.key] != null && Math.abs(probs[m.key][o.key] - o.prob) >= eps)).map((m) => m.key);
}

/** One sentence from the moves alone (labels and percents only, so nothing private can ride along). */
export function describeMoves(lead: string, moves: LiveMove[], none = "No line moved."): string {
  const trimmed = lead.trim().replace(/[.:,\s]+$/, "");
  const head = trimmed ? `${trimmed[0].toUpperCase()}${trimmed.slice(1)}` : "";
  if (!moves.length) return head ? `${head}. ${none}` : none;
  const shown = moves.slice(0, 2).map((m) => (m.decided ? `${m.side} is all but decided` : `${m.side} ${pct(m.from)} to ${pct(m.to)}`));
  const more = moves.length - shown.length;
  const body = `${shown.join(", ")}${more > 0 ? `, and ${more} more ${more === 1 ? "line" : "lines"} moved` : ""}.`;
  return (head ? `${head}: ${body}` : `${body[0].toUpperCase()}${body.slice(1)}`).slice(0, 240);
}

/**
 * Add every parlay's new price: the product of its legs' probabilities after the update (a leg that
 * did not move keeps its current price). Parlays are always derived, whatever was passed in for them.
 */
export function withParlays(markets: LiveMarket[], probs: LiveProbs): LiveProbs {
  const out: LiveProbs = {};
  for (const m of markets) if (!m.legs?.length && probs[m.key]) out[m.key] = probs[m.key];
  for (const m of markets) {
    if (!m.legs?.length) continue;
    const legs: number[] = [];
    for (const l of m.legs) {
      const leg = markets.find((x) => x.key === l.key && !x.legs?.length);
      const o = leg?.outcomes.find((x) => x.key === l.outcome);
      if (!leg || !o) {
        legs.length = 0;
        break;
      }
      legs.push(out[leg.key]?.[o.key] ?? o.prob);
    }
    if (!legs.length) continue;
    const p = parlayProb(legs);
    const yes = m.outcomes.find((o) => o.key === PARLAY_YES) ?? m.outcomes[0];
    const no = m.outcomes.find((o) => o.key === PARLAY_NO) ?? m.outcomes[1];
    if (!yes || !no || m.outcomes.length !== 2) continue;
    out[m.key] = { [yes.key]: p, [no.key]: 1 - p };
  }
  return out;
}

/** What the update said, for the summary: "Halftime, 3-2". */
export function leadIn(r: Reading): string {
  const score = r.score ? `${Math.max(...r.score)}-${Math.min(...r.score)}` : r.tied ? "tied" : r.margin != null ? `a lead of ${r.margin}` : "";
  return [r.when, score].filter(Boolean).join(", ");
}

/**
 * The math fallback. Never throws; with nothing to go on it returns no moves and a summary that
 * says so. `reading` is returned for tests and for the summary.
 */
export function mathReprice(input: LiveInput): LiveReprice & { reading: Reading } {
  const markets = input.markets;
  const main = mainSides(markets);
  const about = plain(`${input.title} ${input.context ?? ""} ${markets.map((m) => m.label).join(" ")}`);
  const teams = main ? teamNamesFromContext(`${input.context ?? ""}. ${input.title}`, main.sides, input.creator) : {};
  const fromLines = markets.map((m) => RACE.exec(plain(m.label))).find(Boolean) ?? RACE.exec(about);
  const g = input.game;
  const [g0, g1] = g?.bySide ?? [0, 0];
  const r: Reading = g
    ? { score: [g0, g1], margin: null, tied: g0 === g1, leader: g0 === g1 ? null : g0 > g1 ? 0 : 1, bySide: main ? [g0, g1] : null, elapsed: g.elapsed, final: g.final, target: null, when: g.when }
    : readUpdate(input.text, { sides: main?.sides ?? null, teams, posterSide: main ? sideOf(main.sides, input.poster) : null, about, target: fromLines ? Number(fromLines[1]) : null });

  const probs: LiveProbs = {};
  const nothing = !r.score && r.margin == null && !r.tied;
  const model = nothing ? null : buildModel(input, r, main, about);
  const finite = (x: { win: number; tie: number; lose: number }) => Number.isFinite(x.win) && Number.isFinite(x.lose);

  if (model) {
    for (const m of markets) {
      if (m.legs?.length) continue;
      // Totals on the score.
      const t = totalShape(m, main?.sides ?? null);
      if (t) {
        const over = t.scope === "game" ? model.totalOver?.(t.line) : model.sideOver?.(t.scope, t.line);
        if (over == null || !Number.isFinite(over)) continue;
        const [po, pu] = clampNormalize([over, 1 - over]);
        probs[m.key] = { [t.over.key]: po, [t.under.key]: pu };
        continue;
      }
      if (!main) continue;
      const label = plain(m.label);
      const yes = m.outcomes.find((o) => /^yes$/i.test(o.key) || /^yes$/i.test(o.label.trim()));
      const no = m.outcomes.find((o) => /^no$/i.test(o.key) || /^no$/i.test(o.label.trim()));
      if (yes && no && m.outcomes.length === 2) {
        // "Both teams score" and "X wins by 2+".
        if (/\bboth\b.*\bscore|\bbtts\b/.test(label) && model.bothScore != null) {
          const [py, pn] = clampNormalize([model.bothScore, 1 - model.bothScore]);
          probs[m.key] = { [yes.key]: py, [no.key]: pn };
        } else {
          const by = /\b(?:wins?|winning|win)\s+by\s+(\d{1,3})\s*(?:\+|or more|plus)?/.exec(label);
          const who = by ? [...new Set(mentionsIn(label, main.sides, null).map((x) => x.side))] : [];
          if (by && who.length === 1) {
            const n = Number(by[1]);
            const res = model.margin(who[0] === 0 ? -(n - 0.5) : n - 0.5);
            if (!finite(res)) continue;
            const p = who[0] === 0 ? res.win : res.lose;
            const [py, pn] = clampNormalize([p, 1 - p]);
            probs[m.key] = { [yes.key]: py, [no.key]: pn };
          }
        }
        continue;
      }
      if (m.kind !== "moneyline" && m.kind !== "winner") continue;
      // "First to score", "first goal", "who wins the first half": not the game's winner, and the
      // score alone does not say who it was. Left for the model or for a person.
      if (/\bfirst\s+(?:to\s+score|goal|basket|bucket|point|blood|touchdown|half|quarter|set|round|game|hole|hand)\b|\bscores?\s+first\b|\bnext\s+(?:goal|point|basket|score)\b|\b(?:1st|2nd|second)\s+half\b|\bquarter\b|\bperiod\b/.test(label)) continue;
      // Winner and spread lines between the bet's two sides.
      const real = m.outcomes.filter((o) => !isDraw(o));
      const draw = m.outcomes.find(isDraw);
      if (real.length !== 2 || m.outcomes.length > 3) continue;
      const s0 = outcomeSide(real[0].label, main.sides);
      const s1 = outcomeSide(real[1].label, main.sides);
      if (s0 == null || s1 == null || s0 === s1) continue;
      const sign = SIGNED.exec(real[0].label);
      const handicapFirst = sign ? (sign[1] === "+" ? 1 : -1) * Number(sign[2]) : 0;
      if (!sign && SIGNED.test(real[1].label)) continue;
      // margin() is from side 0's view; flip when this line lists the sides the other way round.
      const res = model.margin(s0 === 0 ? handicapFirst : -handicapFirst);
      if (!finite(res)) continue;
      const first = s0 === 0 ? res.win : res.lose;
      const second = s0 === 0 ? res.lose : res.win;
      if (r.final && res.tie > 0.5 && !draw) continue; // level at the whistle with no draw side: not decided yet
      let next = draw ? clampNormalize([first, res.tie, second]) : clampNormalize([first + res.tie / 2, second + res.tie / 2]);
      // The feed's own in-game win chance (it sees possession, fouls, who is on the floor) beats the
      // score-and-clock model for the plain winner line. A draw keeps the share the model gave it.
      const w = g && !g.final && m.key === main.market.key && !sign && typeof g.win0 === "number" && g.win0 >= 0 && g.win0 <= 1 ? (s0 === 0 ? g.win0 : 1 - g.win0) : null;
      if (w != null) next = draw ? clampNormalize([w * (1 - next[1]), next[1], (1 - w) * (1 - next[1])]) : clampNormalize([w, 1 - w]);
      probs[m.key] = draw ? { [real[0].key]: next[0], [draw.key]: next[1], [real[1].key]: next[2] } : { [real[0].key]: next[0], [real[1].key]: next[1] };
    }
  }

  // Keep only real moves, then derive the parlays from them.
  const moved = new Set(movedKeys(markets, probs));
  for (const k of Object.keys(probs)) if (!moved.has(k)) delete probs[k];
  const all = withParlays(markets, probs);
  for (const k of Object.keys(all)) if (!moved.has(k) && !movedKeys(markets, { [k]: all[k] }).length) delete all[k];

  const moves = movesOf(markets, all, LIVE_MOVE_EPS, main?.market.key);
  let none = "No line moved: no score or lead to read in that.";
  if (!nothing) {
    if (r.leader == null && !r.tied) none = "No line moved: that gives a score but not who is ahead.";
    else if (r.target != null && !r.bySide) none = "No line moved: a race to a number needs both scores.";
    // From the scores feed the reading is complete, so no move means the price was already there.
    else none = input.game ? "No line moved: the price already reflects this." : "No line moved: nothing here can be priced off the score.";
  }
  const assumed = !nothing && r.elapsed == null && moves.length ? " Assumes about half the game is left." : "";
  return { probs: all, summary: `${describeMoves(leadIn(r), moves, none)}${assumed}`.slice(0, 280), source: "math", reading: r };
}
