/**
 * Suggested lines: what else there is to bet on besides who wins. Pure and client-safe, so the
 * ticket shows them while the user is still talking and re-prices them when the main line moves.
 *
 *   suggestLines(parse)             -> the lines this bet's activity supports, priced from its main line
 *   withSuggestions(parse, extra?)  -> the parse with those lines added (and any earlier ones re-priced)
 *
 * Every suggestion is derived from the main line's chance, never from thin air:
 *   soccer / FIFA      a Poisson match (lib/odds/models.ts) whose skill gap is solved so the winner
 *                      line matches: total goals, a goal handicap, both teams to score, each side's goals
 *   a game to N        a point-by-point race solved the same way: total points, a point handicap
 *   best of N          the same race in games: total games, a game handicap
 *   golf               a stroke handicap from a normal spread of the score difference
 * Activities with no natural second line (poker, chores, trivia, eating ...) get none. Suggested
 * lines carry `suggested: true`; lines the user stated are never dropped, replaced or re-priced.
 */
import { fairHalfLine, probOver } from "../odds/distributions";
import { expectedGoals, soccerProbabilities } from "../odds/models";
import { genericTeam, teamByName, type TeamRating } from "../odds/teams";
import { round6 } from "./odds";
import { isSideMarket } from "./price";
import type { VoiceBetParse, VoiceLine, VoiceSide } from "./types";

/** At most this many suggested lines on one ticket (the main line is extra). */
export const MAX_SUGGESTED = 4;
const MAX_LINES = 12;
const MIN = 0.03;
const MAX = 0.97;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const clip = (p: number) => Math.min(MAX, Math.max(MIN, Number.isFinite(p) ? p : 0.5));
const two = (a: string, b: string, pa: number) => {
  const p = round6(clip(pa));
  return [
    { label: a, chance: p },
    { label: b, chance: round6(1 - p) },
  ];
};
const overUnder = (label: string, line: number, unit: string, over: number): VoiceLine => ({ market_type: "over_under", label, line, unit, sides: two(`Over ${line}`, `Under ${line}`, over), suggested: true });

/** The winner line a two-sided bet hangs on, and the first side's chance on it. */
export function mainLine(parse: Pick<VoiceBetParse, "sides" | "lines">): { index: number; p: number } | null {
  if (parse.sides.length !== 2) return null;
  const [a, b] = parse.sides;
  const index = parse.lines.findIndex((l) => !l.suggested && isSideMarket(l) && l.sides.length === 2 && l.sides.some((s) => same(s.label, a.label)) && l.sides.some((s) => same(s.label, b.label)));
  if (index < 0) return null;
  const p = parse.lines[index].sides.find((s) => same(s.label, a.label))!.chance;
  return Number.isFinite(p) && p > 0 && p < 1 ? { index, p } : null;
}

/** Solve a monotone f(x) = target on [lo, hi] by bisection. */
function solve(f: (x: number) => number, target: number, lo: number, hi: number): number {
  for (let i = 0; i < 48; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function clubRating(parse: Pick<VoiceBetParse, "teams">, side: VoiceSide): TeamRating {
  const t = parse.teams?.find((x) => same(x.side, side.label) || (side.members ?? []).some((m) => same(m, x.side)));
  return (t ? teamByName(t.label) : undefined) ?? genericTeam(t?.label ?? "Team");
}

function soccerLines(parse: VoiceBetParse, p: number): VoiceLine[] {
  const [A, B] = parse.sides;
  const ta = clubRating(parse, A);
  const tb = clubRating(parse, B);
  // The skill gap that makes this match's winner line (draws aside) equal the ticket's.
  const winShare = (skill: number) => {
    const { lambdaA, lambdaB } = expectedGoals(ta, tb, skill);
    const s = soccerProbabilities(lambdaA, lambdaB);
    return s.aWins / (s.aWins + s.bWins);
  };
  const skill = solve(winShare, Math.min(0.97, Math.max(0.03, p)), -14, 14);
  const { lambdaA, lambdaB } = expectedGoals(ta, tb, skill);
  const s = soccerProbabilities(lambdaA, lambdaB);
  const flipped = soccerProbabilities(lambdaB, lambdaA);
  const favA = p >= 0.5;
  const fav = favA ? A : B;
  const dog = favA ? B : A;
  const totalLine = fairHalfLine(s.total, 1.5);
  const aLine = fairHalfLine(s.a, 0.5);
  const bLine = fairHalfLine(s.b, 0.5);
  return [
    overUnder("Total goals", totalLine, "goals", probOver(s.total, totalLine)),
    { market_type: "spread", label: "Goal handicap", line: -1.5, line_on: fav.label, unit: "goals", sides: two(`${fav.label} -1.5`, `${dog.label} +1.5`, favA ? s.aBy2 : flipped.aBy2), suggested: true },
    { market_type: "yes_no", label: "Both teams to score", line: null, unit: "yes_no", sides: two("Yes", "No", s.btts), suggested: true },
    overUnder(`${A.label} goals`, aLine, "goals", probOver(s.a, aLine)),
    overUnder(`${B.label} goals`, bLine, "goals", probOver(s.b, bLine)),
  ];
}

/** n choose k in floating point. */
function choose(n: number, k: number): number {
  let c = 1;
  for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1);
  return c;
}

/** A race to `n`: the chance A gets there first when A takes each point with chance q. */
const raceWin = (n: number, q: number) => {
  let sum = 0;
  for (let k = 0; k < n; k++) sum += choose(n - 1 + k, k) * q ** n * (1 - q) ** k;
  return sum;
};

function raceLines(parse: VoiceBetParse, p: number, n: number, unit: string): VoiceLine[] {
  const [A, B] = parse.sides;
  const q = solve((x) => raceWin(n, x), Math.min(0.97, Math.max(0.03, p)), 0.001, 0.999);
  // aWinsWith[k]: A wins and B finished on k; bWinsWith[k]: the other way round.
  const aWinsWith = Array.from({ length: n }, (_, k) => choose(n - 1 + k, k) * q ** n * (1 - q) ** k);
  const bWinsWith = Array.from({ length: n }, (_, k) => choose(n - 1 + k, k) * (1 - q) ** n * q ** k);
  const games = unit === "wins" || unit === "games";
  const out: VoiceLine[] = [];
  // Total: n plus the loser's score. The half-line closest to a coin flip.
  let best: { line: number; over: number } | null = null;
  for (let k = 0; k < n - 1; k++) {
    let over = 0;
    for (let j = k + 1; j < n; j++) over += aWinsWith[j] + bWinsWith[j];
    if (!best || Math.abs(over - 0.5) < Math.abs(best.over - 0.5)) best = { line: n + k + 0.5, over };
  }
  if (best && best.over > MIN && best.over < MAX) out.push(overUnder(games ? "Total games" : `Total ${unit}`, best.line, games ? "games" : unit, best.over));
  // Handicap: the favorite wins by more than m.5, for the m that is closest to a coin flip.
  const favA = p >= 0.5;
  const favWins = favA ? aWinsWith : bWinsWith;
  let cover: { m: number; p: number } | null = null;
  for (let m = 1; m < n; m++) {
    let c = 0;
    for (let k = 0; k <= n - 1 - m; k++) c += favWins[k];
    if (!cover || Math.abs(c - 0.5) < Math.abs(cover.p - 0.5)) cover = { m, p: c };
  }
  if (cover && cover.p > MIN && cover.p < MAX) {
    const fav = favA ? A : B;
    const dog = favA ? B : A;
    const h = cover.m + 0.5;
    const label = games ? "Game handicap" : unit === "goals" ? "Goal handicap" : unit === "points" ? "Point handicap" : `${unit[0].toUpperCase()}${unit.slice(1)} handicap`;
    out.push({ market_type: "spread", label, line: -h, line_on: fav.label, unit: games ? "games" : unit, sides: two(`${fav.label} -${h}`, `${dog.label} +${h}`, cover.p), suggested: true });
  }
  return out;
}

/** Standard normal CDF (Abramowitz and Stegun 7.1.26). */
function phi(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** Golf: the score difference is roughly normal; two casual players are about 7 strokes apart in spread over 18. */
function golfLines(parse: VoiceBetParse, p: number, holes: number): VoiceLine[] {
  const [A, B] = parse.sides;
  const sd = 7 * Math.sqrt(holes / 18);
  const favA = p >= 0.5;
  const pf = favA ? p : 1 - p;
  const mu = solve((m) => phi(m / sd), Math.min(0.97, pf), 0, 6 * sd);
  let cover: { h: number; p: number } | null = null;
  for (let h = 1.5; h <= 12.5; h += 1) {
    const c = 1 - phi((h - mu) / sd);
    if (!cover || Math.abs(c - 0.5) < Math.abs(cover.p - 0.5)) cover = { h, p: c };
  }
  if (!cover || cover.p <= MIN || cover.p >= MAX) return [];
  const fav = favA ? A : B;
  const dog = favA ? B : A;
  return [{ market_type: "spread", label: "Stroke handicap", line: -cover.h, line_on: fav.label, unit: "strokes", sides: two(`${fav.label} -${cover.h}`, `${dog.label} +${cover.h}`, cover.p), suggested: true }];
}

/**
 * The extra lines this bet supports, priced from its main line. Empty when the bet is not a
 * two-sided contest, is a parlay, is still missing something, or its activity has no natural one.
 */
export function suggestLines(parse: VoiceBetParse): VoiceLine[] {
  if (parse.behavior !== "create" || parse.game === "parlay") return [];
  const main = mainLine(parse);
  if (!main) return [];
  const target = parse.lines.find((l) => !l.suggested && l.market_type === "first_to" && l.line != null && Number.isInteger(l.line));
  try {
    if (target && target.line! >= 2 && target.line! <= 60) return raceLines(parse, main.p, target.line!, (target.unit || "points").toLowerCase());
    if (parse.activity === "fifa") return soccerLines(parse, main.p);
    if (parse.activity === "golf") {
      const holes = /^(\d{1,2}) holes$/.exec(parse.game ?? "");
      return golfLines(parse, main.p, holes ? Math.max(1, Math.min(36, Number(holes[1]))) : 18);
    }
  } catch {
    // A model that cannot be solved for this line offers nothing rather than a wrong number.
  }
  return [];
}

const FILLER = new Set("the a an of in on at for to and or total combined both overall match game full time final number count how many team teams over under ou line".split(" "));
/** What a line counts, stripped of numbers and filler: "Combined team goals over 4.5" and "Total goals" are both "goals". */
const subject = (l: VoiceLine) => new Set(norm(`${l.label} ${l.market_type === "over_under" ? (l.unit ?? "") : ""}`).split(" ").filter((w) => w && !/^\d/.test(w) && !FILLER.has(w)).map((w) => w.replace(/s$/, "")));
const aggregate = (l: VoiceLine) => /\b(?:total|combined|overall|both teams?|altogether)\b/i.test(l.label);

/**
 * Is a line like this already on the ticket (so a suggestion would only repeat it)? The same label,
 * the main line under another name, a second handicap, or the same count at another number: two
 * over/unders are the same bet when they count the same thing ("Total goals" and "Combined goals",
 * "Team RN goals" and "Team RN goals scored").
 */
function covered(lines: VoiceLine[], cand: VoiceLine): boolean {
  if (isSideMarket(cand) && /\b(?:wins?|winner|to win|beats?)\b/i.test(cand.label) && lines.some((l) => !l.suggested && isSideMarket(l))) return true;
  if (cand.market_type === "yes_no" && /\b(?:wins?|to win|beats?)\b/i.test(cand.label) && !/\bby\b|\bboth\b/i.test(cand.label) && lines.some((l) => !l.suggested && isSideMarket(l))) return true;
  const cs = subject(cand);
  return lines.some((l) => {
    if (norm(l.label) === norm(cand.label)) return true;
    if (cand.market_type === "spread" && l.market_type === "spread") return true;
    if (cand.market_type === "over_under" && l.market_type === "over_under") {
      const ls = subject(l);
      const shared = [...cs].filter((w) => ls.has(w)).length;
      if (aggregate(cand) && aggregate(l) && (shared > 0 || !cs.size || !ls.size)) return true;
      if (cs.size && ls.size && shared === Math.min(cs.size, ls.size) && aggregate(cand) === aggregate(l)) return true;
    }
    return false;
  });
}

/**
 * Add the suggested lines to a parse. Safe to call again after the main line moves: suggestions
 * already on the ticket keep their place and take the new prices, new ones are appended, and
 * nothing the user stated is touched.
 *
 * `rebuild` (the server's final pass) lays the suggestions out afresh instead: the first two
 * generated lines, then up to two the model proposed (kept as given), then the rest, so the
 * model's ideas are not crowded out. Four suggested lines at most, and never the same bet twice.
 */
export function withSuggestions(parse: VoiceBetParse, opts: { rebuild?: boolean } = {}): VoiceBetParse {
  if (parse.behavior !== "create") return parse;
  const made = suggestLines(parse);
  const fresh = new Map(made.map((l) => [norm(l.label), l]));
  const others = opts.rebuild ? parse.lines.filter((l) => l.suggested && !fresh.has(norm(l.label))) : [];
  const lines = opts.rebuild ? parse.lines.filter((l) => !l.suggested) : parse.lines.map((l) => (l.suggested && fresh.has(norm(l.label)) ? fresh.get(norm(l.label))! : l));
  const room = () => lines.length < MAX_LINES && lines.filter((l) => l.suggested).length < MAX_SUGGESTED;
  const add = (l: VoiceLine): boolean => {
    if (!room() || l.sides.length < 2 || covered(lines, l)) return false;
    lines.push({ ...l, suggested: true });
    return true;
  };
  // With the model's ideas on hand: two generated lines, then up to two of its own that are not
  // already covered, then whatever room is left for the rest.
  made.slice(0, others.length ? 2 : made.length).forEach(add);
  let own = 0;
  const later: VoiceLine[] = [];
  for (const l of others) {
    if (own < 2 && add(l)) own++;
    else later.push(l);
  }
  if (others.length) made.slice(2).forEach(add);
  later.forEach(add);
  if (lines.length === parse.lines.length && JSON.stringify(lines) === JSON.stringify(parse.lines)) return parse;
  return { ...parse, lines };
}
