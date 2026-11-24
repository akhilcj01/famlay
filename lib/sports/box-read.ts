/**
 * Reading the stored box scores: a stat (or a sum of stats) for a whole game or part of one, what a
 * defence has given up to a position, and which known player a misspelt name most likely means.
 * Pure: rows in, numbers out.
 */
import type { Totals } from "./box";

export type Row = { gameId: string; date: string; playerId: string; name: string; team: string; opp: string; home: boolean; pos: string; minutes: number | null; stats: Totals; periods: Record<string, Totals> };

/** The stored numbers each line is the sum of. */
export const PARTS: Record<string, string[]> = {
  pra: ["points", "rebounds", "assists"],
  pr: ["points", "rebounds"],
  pa: ["points", "assists"],
  ra: ["rebounds", "assists"],
};
const partsOf = (stat: string) => PARTS[stat] ?? [stat];
/** How many of the five counting stats reached ten: two is a double-double, three a triple-double. */
export const tens = (t: Record<string, number>) => ["points", "rebounds", "assists", "steals", "blocks"].filter((k) => (t[k] ?? 0) >= 10).length;
export const valueOf = (t: Totals | undefined, stat: string): number | null => {
  if (!t) return null;
  // Yes or no, as 1 or 0, so it counts like any other line.
  if (stat === "doubleDouble" || stat === "tripleDouble") return "points" in t ? (tens(t) >= (stat === "doubleDouble" ? 2 : 3) ? 1 : 0) : null;
  let sum = 0;
  for (const k of partsOf(stat)) {
    if (!(k in t)) return null;
    sum += t[k];
  }
  return sum;
};

/**
 * A stat from a stored line, for a league. A football box score only lists a player under the
 * categories he did something in, so a back with no catches has no receiving numbers at all: for
 * him that is 0, not unknown. Basketball lines carry every stat, so they read as they are.
 */
const NFL_ZERO: Totals = { passYards: 0, passTds: 0, completions: 0, interceptions: 0, rushYards: 0, rushAttempts: 0, rushTds: 0, recYards: 0, receptions: 0, recTds: 0, touchdowns: 0 };
export const statValue = (league: string, t: Totals | undefined, stat: string): number | null => (league === "nfl" && t ? valueOf({ ...NFL_ZERO, ...t }, stat) : valueOf(t, stat));

/** Parts of a game a line can be for. Halves are two quarters added. */
export const SPANS: { key: string; label: string; periods: string[] }[] = [
  { key: "1", label: "1st quarter", periods: ["1"] },
  { key: "2", label: "2nd quarter", periods: ["2"] },
  { key: "3", label: "3rd quarter", periods: ["3"] },
  { key: "4", label: "4th quarter", periods: ["4"] },
  { key: "1H", label: "1st half", periods: ["1", "2"] },
  { key: "2H", label: "2nd half", periods: ["3", "4"] },
];

/** A stat for part of a game, or null when that game's quarters were not kept for it. */
export function spanValue(row: Row, stat: string, span: string): number | null {
  const want = SPANS.find((s) => s.key === span);
  if (!want) return valueOf(row.stats, stat);
  let sum = 0;
  for (const p of want.periods) {
    const v = valueOf(row.periods[p], stat);
    if (v == null) return null;
    sum += v;
  }
  return sum;
}

export type Allowed = { perGame: number; rank: number; of: number; games: number };

/**
 * What every defence has given up per game, to one position group (basketball: G, F, C) or to
 * everyone (pos ""), for one stat. Rank 1 gives up the least; the last rank gives up the most.
 */
export function defenceTable(rows: Row[], stat: string, pos: string): Map<string, Allowed> {
  const byTeam = new Map<string, Map<string, number>>();
  for (const r of rows) {
    if (pos && r.pos !== pos) continue;
    const v = valueOf(r.stats, stat);
    const games = byTeam.get(r.opp) ?? new Map<string, number>();
    // A game counts even when nobody at the position did anything in it.
    games.set(r.gameId, (games.get(r.gameId) ?? 0) + (v ?? 0));
    byTeam.set(r.opp, games);
  }
  const list = [...byTeam].map(([team, games]) => ({ team, games: games.size, perGame: [...games.values()].reduce((a, b) => a + b, 0) / games.size })).sort((a, b) => a.perGame - b.perGame);
  return new Map(list.map((x, i) => [x.team, { perGame: Math.round(x.perGame * 10) / 10, rank: i + 1, of: list.length, games: x.games }]));
}

/**
 * The same number over a defence's most recent games only (rows come newest first): what it has
 * been giving up lately, which a season average hides after an injury or a trade. Null with fewer
 * than three such games.
 */
export function allowedLately(rows: Row[], team: string, stat: string, pos: string, last = 10): { perGame: number; games: number } | null {
  const games: string[] = [];
  for (const r of rows) if (r.opp === team && !games.includes(r.gameId) && games.length < last) games.push(r.gameId);
  if (games.length < 3) return null;
  const a = defenceTable(rows.filter((r) => r.opp === team && games.includes(r.gameId)), stat, pos).get(team);
  return a ? { perGame: a.perGame, games: a.games } : null;
}

const plain = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
export const nameKey = (s: string) => plain(s.replace(/\s+(jr|sr|ii|iii|iv)\.?$/i, ""));

function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = keep;
    }
  }
  return prev[b.length];
}
/** Edit distance where two letters typed in the wrong order ("tatmu") count as one slip, not two. */
function slips(a: string, b: string): number {
  let best = distance(a, b);
  for (let i = 0; i + 1 < a.length && best > 1; i++) {
    if (a[i] === a[i + 1]) continue;
    best = Math.min(best, 1 + distance(a.slice(0, i) + a[i + 1] + a[i] + a.slice(i + 2), b));
  }
  return best;
}

/** Whether a found player's name looks like what was typed: some typed word starts, or nearly is, one of the name's words. */
export function resembles(said: string, name: string): boolean {
  const words = nameKey(name).split(" ");
  const like = (w: string) => words.some((n) => n.startsWith(w) || w.startsWith(n) || (w.length >= 5 && slips(w, n) <= 1));
  const typed = nameKey(said).split(" ").filter((w) => w.length >= 3);
  // With a first and last name typed, the last one has to fit: "Scotty Barnes" is not Scotty Pippen.
  // And the first one too, loosely ("luca", "steph" pass): "Zarion Bartholomew" is not Gavin Bartholomew.
  if (typed.length > 1) {
    const first = typed[0];
    const firstFits = words.some((n) => n.startsWith(first) || first.startsWith(n) || slips(first, n) <= (first.length >= 6 ? 2 : 1));
    return like(typed[typed.length - 1]) && firstFits;
  }
  return typed.some(like);
}

/**
 * The known player a misspelt name most likely means ("jokc", "lebron jmaes", "mahomse"), or null
 * when nothing is close or two players are equally close.
 */
export function closestName(names: string[], said: string): string | null {
  const q = nameKey(said);
  if (q.length < 4) return null;
  const single = !q.includes(" ");
  let best: string | null = null;
  let bestAt = Infinity;
  let tie = false;
  for (const name of names) {
    const full = nameKey(name);
    // A lone word may be the first name ("gianis") or the last ("jokc").
    // A last name is the likelier meaning, so a first name has to be a clearly better fit to win.
    // Several words are also compared run together, since speech breaks names oddly ("luca don chick").
    const d = single ? Math.min(slips(q, full.split(" ")[0]) + 0.5, slips(q, full.split(" ").slice(1).join(" ") || full)) : Math.min(slips(q, full), slips(q.replace(/ /g, ""), full.replace(/ /g, "")));
    if (d < bestAt) (best = name), (bestAt = d), (tie = false);
    else if (d === bestAt && name !== best) tie = true;
  }
  const allowed = q.length >= 9 ? 3 : q.length >= 6 ? 2 : 1;
  return best && Math.floor(bestAt) <= allowed && !tie ? best : null;
}

/** Minutes in a period, for working out how much of one is left. */
const PERIOD_SECONDS: Record<string, number> = { nba: 12 * 60, nfl: 15 * 60 };

/** The share of the current period still to play, from a clock like "8:12" or "45.3". Halftime and breaks are 0. */
export function periodLeft(league: string, clock: string): number {
  const m = /^(?:(\d{1,2}):)?(\d{1,2})(?:\.\d)?$/.exec(clock.trim());
  const total = PERIOD_SECONDS[league];
  if (!m || !total) return 0;
  return Math.max(0, Math.min(1, (Number(m[1] ?? 0) * 60 + Number(m[2])) / total));
}

/**
 * What a player went on to get from a point in a past game: the later quarters in full, plus the
 * unplayed share of the quarter in progress. `quarters` is that game's four quarters in order.
 */
export function restFrom(quarters: number[], period: number, left: number): number {
  let sum = 0;
  for (let q = 1; q <= 4; q++) sum += q > period ? quarters[q - 1] : q === period ? quarters[q - 1] * left : 0;
  return Math.round(sum * 10) / 10;
}

/** A stat's four quarters for each game that has all four, newest first. */
export function quartersOf(rows: Row[], stat: string): number[][] {
  const out: number[][] = [];
  for (const r of rows) {
    const q = ["1", "2", "3", "4"].map((p) => valueOf(r.periods[p], stat));
    if (q.every((v): v is number => v != null)) out.push(q as number[]);
  }
  return out;
}

export type Comp = { name: string; team: string; date: string; home: boolean; value: number; /** That player's own season average in the stat. */ usual: number };
export type Comps = { games: Comp[]; /** What they averaged in these games, and what they usually average. */ got: number; usual: number; /** How many beat their own average. */ beat: number; of: number; /** The band of season averages counted as similar. */ from: number; to: number };

/**
 * What players like this one did against a team: same position group where the box score has one,
 * a similar season average in the stat (within a quarter of his, or two either way for small
 * numbers), and a real role (their average is not built on a game or two). Each of their games
 * against that team is set beside what they usually do, since that is the fair comparison.
 */
export function comparables(rows: Row[], playerId: string, opp: string, stat: string, pos: string): Comps | null {
  const by = new Map<string, { sum: number; n: number; pos: string }>();
  for (const r of rows) {
    const v = valueOf(r.stats, stat);
    if (v == null) continue;
    const p = by.get(r.playerId) ?? { sum: 0, n: 0, pos: r.pos };
    p.sum += v;
    p.n++;
    by.set(r.playerId, p);
  }
  const me = by.get(playerId);
  if (!me || me.n < 3) return null;
  const mine = me.sum / me.n;
  const band = Math.max(2, mine * 0.25);
  const games: Comp[] = [];
  for (const r of rows) {
    if (r.opp !== opp || r.playerId === playerId || (pos && r.pos !== pos)) continue;
    const him = by.get(r.playerId);
    const v = valueOf(r.stats, stat);
    if (!him || v == null || him.n < 4) continue;
    // His usual is taken without this game, so a big night here does not raise the bar it is measured against.
    const usual = (him.sum - v) / (him.n - 1);
    if (Math.abs(usual - mine) > band) continue;
    games.push({ name: r.name, team: r.team, date: r.date, home: r.home, value: v, usual: Math.round(usual * 10) / 10 });
  }
  if (games.length < 2) return null;
  const mean = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;
  return { games: games.slice(0, 40), got: mean(games.map((g) => g.value)), usual: mean(games.map((g) => g.usual)), beat: games.filter((g) => g.value > g.usual).length, of: games.length, from: Math.round((mine - band) * 10) / 10, to: Math.round((mine + band) * 10) / 10 };
}
