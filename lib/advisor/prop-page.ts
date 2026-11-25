import "server-only";
import { PROP_SERIES, pricesFor, propPrices } from "@/lib/books/player-props";
import { prisma } from "@/lib/db";
import { BOX_LEAGUES, parseBox } from "@/lib/sports/box";
import { fetchGameDetail, nextGameFor, slateOn } from "@/lib/sports/feed";
import { isTeamWord, type Game } from "@/lib/sports/game";
import { contextLines, eventOf, playerOccasionLines, rivalsOf } from "@/lib/sports/context";
import { standingsOf, taggedGamesOf, type Table, type TaggedGame } from "@/lib/sports/standings";
import { SPANS, allowedLately, statValue, closestName, comparables, defenceTable, nameKey, periodLeft, quartersOf, resembles, spanValue, valueOf, type Comps, type Row } from "@/lib/sports/box-read";
import { seasonRows, storeCoverage } from "@/lib/sports/box-store";
import { findPlayer, findPlayerLoose, playerLog, type Player } from "@/lib/sports/players";
import { POSITION_NAMES } from "@/lib/sports/roster";
import { depthOf, positionOf } from "@/lib/sports/roster-store";
import { slateCandidates, withPositions, type Candidate } from "./prop-model";
import { nameAmong } from "./names";
import { matcher, type SlateScope } from "./slate-scope";
import { dayOfEvent } from "./learn";
import { fullName, parseLog, propLabel, type LogGame, type NextGame, type PropAsk, type StatLog } from "./props";

/**
 * What the props pages need beyond one player's own game log, put together from the stored box
 * scores and the exchange's prices: quarter and half lines, what the next opponent gives up,
 * tonight's ladder, the list of tonight's props, and a second try at a misspelt name.
 */
const asGame = (r: Row, value: number): LogGame => ({ date: r.date, opponent: r.opp, opponentAbbr: r.opp, home: r.home, minutes: null, value });

/** The player meant: the name as typed, then a forgiving search, then the closest name the app has stored. */
export async function resolvePlayer(said: string): Promise<Player | null> {
  const name = fullName(said);
  // A search hit only counts when it looks like what was typed: the feed will hand back somebody for almost anything.
  const exact = await findPlayer(name);
  if (exact && resembles(name, exact.name)) return exact;
  const names = new Set<string>();
  for (const league of Object.keys(BOX_LEAGUES)) for (const r of await seasonRows(prisma, league).catch(() => [])) names.add(r.name);
  const close = nameAmong([...names], said);
  if (close) return findPlayer(close);
  const loose = await findPlayerLoose(name);
  return loose && resembles(name, loose.name) ? loose : null;
}

export type Extras = {
  parts: Partial<Record<string, Partial<Record<string, LogGame[]>>>>;
  prices: Partial<Record<string, { line: number; chance: number }[]>>;
  defence: Partial<Record<string, { perGame: number; rank: number; of: number; /** The same over the opponent's last ten games, when the season has more than that. */ lately?: { perGame: number; games: number } }>>;
  defenceOf: { team: string; to: string } | null;
  /** Stat to what similar players did against the next opponent. */
  comps: Partial<Record<string, Comps>>;
  /** Game day ("2026-11-16") to the regular teammates who did not play that day. An empty list is a full-strength game. */
  absent: Record<string, { team: string[]; opp: string[] }>;
  /** The stored games do not reach back to the start of the season yet, so counts from them are "recent games". */
  partial: boolean;
  /** Stat to each game's four quarters, newest first: what "from here on" is counted from. */
  quarters: Partial<Record<string, number[][]>>;
  /** Regular teammates listed as out for the next game, with the player's numbers with and without them. */
  without: { name: string; status: string; games: number; avg: Partial<Record<string, { without: number; with: number }>> }[];
};

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const mean = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;

/**
 * Teammates the game page lists as out who normally play, and what this player has done in the
 * games they missed. Small samples by nature: the count is always shown next to the number.
 */
export function withoutTeammates(mine: Row[], rows: Row[], summary: unknown, stats: string[]): Extras["without"] {
  if (!mine.length) return [];
  const team = mine[0].team;
  const out: Extras["without"] = [];
  for (const side of arr(obj(summary).injuries).map(obj)) {
    if (str(obj(side.team).abbreviation) !== team) continue;
    for (const inj of arr(side.injuries).map(obj)) {
      const status = str(inj.status);
      const id = str(obj(inj.athlete).id);
      if (!/^out|doubtful/i.test(status) || !id || id === mine[0].playerId) continue;
      const his = rows.filter((r) => r.playerId === id && r.team === team);
      const played = new Set(his.map((r) => r.gameId));
      // Someone whose absence changes things: real minutes in basketball, real yards in football.
      const weight = his.length ? mean(his.map((r) => r.minutes ?? (r.stats.passYards ?? 0) + (r.stats.rushYards ?? 0) + (r.stats.recYards ?? 0))) : 0;
      if (weight < (his.some((r) => r.minutes != null) ? 18 : 25)) continue;
      const withHim = mine.filter((r) => played.has(r.gameId));
      const withoutHim = mine.filter((r) => !played.has(r.gameId));
      // A regular: in at least 40% of this player's games. And absent from at least two, or there is nothing to say.
      if (played.size < mine.length * 0.4 || withoutHim.length < 2 || !withHim.length) continue;
      const avg: Extras["without"][number]["avg"] = {};
      for (const k of stats) {
        const a = withoutHim.map((r) => valueOf(r.stats, k)).filter((v): v is number => v != null);
        const b = withHim.map((r) => valueOf(r.stats, k)).filter((v): v is number => v != null);
        if (a.length && b.length) avg[k] = { without: mean(a), with: mean(b) };
      }
      out.push({ name: str(obj(inj.athlete).displayName), status: status.toLowerCase(), games: withoutHim.length, avg });
    }
  }
  return out.sort((a, b) => b.games - a.games).slice(0, 3);
}

export type LiveLine = { state: "pre" | "in" | "post"; period: number; clock: string; detail: string; /** Share of the current period still to play. */ left: number; stats: Record<string, number>; minutes: number | null; /** The player's team's lead (negative when behind). */ margin: number };

/** A player's numbers so far in a game being played, or null when the game or the player cannot be read. */
export async function liveLine(path: string, gameId: string, playerId: string): Promise<LiveLine | null> {
  const league = path.split("/")[1] ?? "";
  if (!BOX_LEAGUES[league] || BOX_LEAGUES[league].path !== league) return null;
  const found = await fetchGameDetail(path, gameId).catch(() => null);
  if (!found?.json) return null;
  const { game } = found;
  const row = parseBox(league, found.json, { live: true })?.rows.find((r) => r.playerId === playerId);
  // Before the tip, or a player yet to check in: nothing so far, which is still an answer.
  const lead = game.home.score - game.away.score;
  return { state: game.state, period: game.period, clock: game.clock, detail: game.detail, left: /half|end of/i.test(game.detail) ? 0 : periodLeft(league, game.clock), stats: row?.stats ?? {}, minutes: row?.minutes ?? null, margin: row ? (row.home ? lead : -lead) : 0 };
}

export async function playerExtras(player: Player, stats: StatLog[], next: NextGame | null, game?: { path: string; id: string } | null): Promise<Extras> {
  const out: Extras = { parts: {}, prices: {}, defence: {}, defenceOf: null, quarters: {}, without: [], partial: false, absent: {}, comps: {} };
  const quotes = await pricesFor(player.league, player.name).catch(() => ({}) as Awaited<ReturnType<typeof pricesFor>>);
  for (const [stat, p] of Object.entries(quotes)) out.prices[stat] = p.rungs.map((r) => ({ line: r.line, chance: r.chance }));
  if (!BOX_LEAGUES[player.league]) return out;
  const depth = await depthOf(prisma, player.league).catch(() => null);
  const rows = withPositions(await seasonRows(prisma, player.league).catch(() => [] as Row[]), depth);
  out.partial = !(await seasonStored(player.league)).complete;
  const mine = rows.filter((r) => r.playerId === player.id);
  for (const span of SPANS) {
    for (const s of stats) {
      const games = mine.flatMap((r) => {
        const v = spanValue(r, s.key, span.key);
        return v == null ? [] : [asGame(r, v)];
      });
      // Offered once most of the player's games have their quarters, so a rate is not built on a handful.
      if (games.length >= 3 && games.length >= mine.length * 0.6) (out.parts[span.key] ??= {})[s.key] = games;
    }
  }
  // Who was missing from each of his games, on both sides: a team's regulars (real minutes, or real
  // yards, in at least 40% of its games) with no line that day.
  if (mine.length) {
    const byMinutes = mine.some((r) => r.minutes != null);
    const regularsOf = (team: string) => {
      const games = new Set<string>();
      const mates = new Map<string, { name: string; games: Set<string>; weight: number }>();
      for (const r of rows) {
        if (r.team !== team) continue;
        games.add(r.gameId);
        if (r.playerId === player.id) continue;
        const m = mates.get(r.playerId) ?? { name: r.name, games: new Set<string>(), weight: 0 };
        m.games.add(r.gameId);
        m.weight += r.minutes ?? (r.stats.passYards ?? 0) + (r.stats.rushYards ?? 0) + (r.stats.recYards ?? 0);
        mates.set(r.playerId, m);
      }
      return [...mates.values()].filter((m) => m.games.size >= games.size * 0.4 && m.weight / m.games.size >= (byMinutes ? 18 : 25));
    };
    const teams = new Map<string, ReturnType<typeof regularsOf>>();
    const missing = (team: string, gameId: string) => (teams.get(team) ?? teams.set(team, regularsOf(team)).get(team)!).filter((m) => !m.games.has(gameId)).map((m) => m.name);
    for (const r of mine) out.absent[r.date.slice(0, 10)] = { team: missing(r.team, r.gameId), opp: missing(r.opp, r.gameId) };
  }
  for (const s of stats) {
    const q = quartersOf(mine, s.key);
    if (q.length >= 3) out.quarters[s.key] = q;
  }
  if (game) {
    const page = await fetchGameDetail(game.path, game.id).catch(() => null);
    if (page?.json) out.without = withoutTeammates(mine, rows, page.json, stats.map((s) => s.key));
  }
  if (!next) return out;
  // Basketball: against the player's own position group. Football: against everyone, since the box score has no positions.
  const counts = new Map<string, number>();
  for (const r of mine) if (r.pos) counts.set(r.pos, (counts.get(r.pos) ?? 0) + 1);
  // The depth chart's position where it has him (five in basketball; QB, RB, WR, TE in football), else the box score's group.
  const pos = positionOf(depth, player.id) || (player.league === "nba" ? ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "") : "");
  if (player.league === "nba" && !pos) return out;
  for (const s of stats) {
    if (!rows.some((r) => valueOf(r.stats, s.key) != null)) continue;
    const like = comparables(rows, player.id, next.opponentAbbr, s.key, pos);
    if (like) out.comps[s.key] = like;
    const table = defenceTable(rows, s.key, pos);
    const a = table.get(next.opponentAbbr);
    const lately = a && a.games > 10 ? allowedLately(rows, next.opponentAbbr, s.key, pos) : null;
    if (a && a.of >= 20 && a.games >= 3) out.defence[s.key] = { perGame: a.perGame, rank: a.rank, of: a.of, ...(lately ? { lately } : {}) };
  }
  out.defenceOf = { team: next.opponent, to: POSITION_NAMES[pos] ?? "opponents" };
  return out;
}

export type TonightRow = {
  name: string;
  team: string;
  line: number;
  chance: number;
  hit: number;
  of: number;
  seasonHit: number;
  seasonOf: number;
  average: number;
  /** His game: when it starts (ISO), who it is against and where, and which game it is. Absent when the game was not found. */
  start?: string;
  opp?: string;
  home?: boolean;
  game?: string;
};

export const TONIGHT_LEAGUES = Object.keys(BOX_LEAGUES);
export const tonightStats = (league: string) => Object.keys(PROP_SERIES[league] ?? {}).filter((s) => s !== "doubleDouble" && s !== "tripleDouble");

/**
 * The next slate's props for one stat, with a price: for each player the line where the last ten
 * games have run furthest ahead of what the market is charging, biggest gap first. A gap is a
 * reason to look closer, not a prediction: the market knows the game log too.
 */
/** Whether the stored games cover the whole season so far, for labelling counts made from them. */
export async function seasonStored(league: string): Promise<{ days: number; of: number; complete: boolean }> {
  return BOX_LEAGUES[league] ? storeCoverage(prisma, league) : { days: 0, of: 0, complete: true };
}

export async function tonightBoard(league: string, stat: string, now = Date.now(), /** The market chances a line may have to be listed. */ range: [number, number] = [0.2, 0.85], /** How many, best first: the page filters by start time before it cuts. */ limit = 40): Promise<TonightRow[]> {
  if (!BOX_LEAGUES[league]) return [];
  const [prices, rows] = await Promise.all([propPrices(league, stat, now), seasonRows(prisma, league, now).catch(() => [] as Row[])]);
  if (!prices.size || !rows.length) return [];
  const byName = new Map<string, Row[]>();
  for (const r of rows) {
    const k = nameKey(r.name);
    (byName.get(k) ?? byName.set(k, []).get(k)!).push(r);
  }
  const soonest = Math.min(...[...prices.values()].map((p) => Date.parse(p.closes)).filter(Number.isFinite));
  const need = league === "nfl" ? 5 : 8;
  // Each player's game from the schedule, for its start time and opponent; one already under way is left out.
  const slates = new Map<string, Promise<Awaited<ReturnType<typeof slateOn>>>>();
  const gameOf = async (day: string, team: string) => {
    if (!slates.has(day)) slates.set(day, slateOn(`${BOX_LEAGUES[league].sport}/${BOX_LEAGUES[league].path}`, day, now).catch(() => []));
    return (await slates.get(day)!).find((g) => g.home.abbr === team || g.away.abbr === team) ?? null;
  };
  const out: (TonightRow & { gap: number })[] = [];
  for (const [key, p] of prices) {
    // One slate at a time: the games that close within a day and a half of the first.
    if (Date.parse(p.closes) - soonest > 36 * 3_600_000) continue;
    const games = byName.get(key) ?? [];
    const values = games.map((r) => statValue(league, r.stats, stat)).filter((v): v is number => v != null);
    if (values.length < need) continue;
    const last = values.slice(0, 10);
    const day = dayOfEvent(p.event) ?? new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.parse(p.closes) || now)).replace(/-/g, "");
    const game = await gameOf(day, games[0].team);
    if (game && game.state !== "pre") continue;
    const where = game ? { start: game.start, opp: game.home.abbr === games[0].team ? game.away.abbr : game.home.abbr, home: game.home.abbr === games[0].team, game: game.id } : {};
    let best: (TonightRow & { gap: number }) | null = null;
    for (const r of p.rungs) {
      if (r.chance < range[0] || r.chance > range[1]) continue;
      const hit = last.filter((v) => v > r.line).length;
      const gap = hit / last.length - r.chance;
      if (!best || gap > best.gap) best = { name: games[0].name, team: games[0].team, line: r.line, chance: r.chance, hit, of: last.length, seasonHit: values.filter((v) => v > r.line).length, seasonOf: values.length, average: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10, gap, ...where };
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => b.gap - a.gap).slice(0, limit);
}

/** Words in a question that are never a player, though some are first names or surnames. */
const NOT_A_PLAYER = new Set("the and for his him her who how are was not can get got out any all one two now day leg bet hit put let see say way run big low top too did has had its but you yes why new old per reb ast pts vs nba nfl odd lot few may win won sgp mvp max ace will chance grant mark cash duke price royal justice christian double triple against about hows whats does tonight today tomorrow best good great safe safer smart more long strong love sure player players pick picks prop props parlay parlays legs bets line lines play plays night give some want need build make find show tell what which with from that this those these them have they their over under plus points rebounds assists threes yards point game games team teams most likely risky different other another else again week take back look looking think should could would ball house wall rose green white brown young black king hart banks hunter miles also still just like going gonna tho though really much many well even than then when where there here hard easy sharp dunk shot shots block blocks steal steals drop keep swap lose cut each both same next last first second third".split(" "));

/**
 * The players a sentence names, from the stored games: a nickname, a full name, a surname, or the
 * first name of someone who plays real minutes. Where a name fits several, the one who plays most.
 */
/** Words after a name that make it about the player: a stat, a number, a line. */
const ABOUT_HIM = /^(?:'?s )?(?:\d|over\b|under\b|o\d|u\d|points?|pts|rebounds?|rebs?|boards|assists?|asts?|threes?|3s|3 pointers|blocks?|steals?|pra|double|triple|yards?|yds|tds?|touchdowns?|receptions?|catches|props?|line\b|lines\b|stats?|averag|minutes)/;

export async function playersNamed(said: string, now = Date.now()): Promise<{ name: string; league: string; team: string }[]> {
  const words = said.toLowerCase().replace(/[’']/g, "").replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  type P = { name: string; league: string; team: string; minutes: number; games: number; first: string; last: string };
  const all = new Map<string, P>();
  for (const league of Object.keys(BOX_LEAGUES)) {
    for (const r of await seasonRows(prisma, league, now).catch(() => [] as Row[])) {
      const k = nameKey(r.name);
      const have = all.get(k);
      if (have) (have.minutes += r.minutes ?? 0), have.games++;
      else {
        const parts = r.name.toLowerCase().replace(/[’']/g, "").replace(/[^a-z ]/g, " ").replace(/ (?:jr|sr|ii|iii|iv)$/, "").split(/\s+/).filter(Boolean);
        all.set(k, { name: r.name, league, team: r.team, minutes: r.minutes ?? 0, games: 1, first: parts[0] ?? "", last: parts[parts.length - 1] ?? "" });
      }
    }
  }
  const out: P[] = [];
  const used = new Set<number>();
  const add = (p: P | undefined, at: number[]) => {
    if (!p) return false;
    if (!out.includes(p)) out.push(p);
    at.forEach((i) => used.add(i));
    return true;
  };
  // Two words first: a nickname said in two ("greek freak") or a full name ("rudy gobert").
  for (let i = 0; i + 1 < words.length; i++) {
    const pair = `${words[i]} ${words[i + 1]}`;
    const nick = fullName(pair);
    add(all.get(nameKey(nick !== pair ? nick : pair)), [i, i + 1]);
  }
  const most = (ps: P[]) => ps.sort((a, b) => b.minutes - a.minutes)[0];
  for (const [i, w] of words.entries()) {
    if (used.has(i)) continue;
    const nick = fullName(w);
    if (nick !== w && add(all.get(nameKey(nick)), [i])) continue;
    if (w.length < 3 || NOT_A_PLAYER.has(w)) continue;
    // "The Washington game" is the Wizards, not P.J. Washington: a last name that is also a team's
    // place or nickname only means the player when a stat or a number follows it.
    if (isTeamWord(w) && !ABOUT_HIM.test(words.slice(i + 1, i + 3).join(" "))) continue;
    const players = [...all.values()];
    if (add(most(players.filter((p) => p.last === w)), [i])) continue;
    // A first name alone only for someone who plays a lot: "Luka", not every Josh.
    if (w.length >= 4) add(most(players.filter((p) => p.first === w && p.league === "nba" && p.games >= 3 && p.minutes / p.games >= 26)), [i]);
  }
  return out.slice(0, 4).map(({ name, league, team }) => ({ name, league, team }));
}

/**
 * A line for a player asked about with no number ("how's Luka points + reb"): the posted line the
 * market has closest to even, or with no price, about what he averages. The stat is the one said,
 * or else his main one.
 */
export async function lineFor(player: { name: string; league: string }, stat: string | null, now = Date.now()): Promise<PropAsk | null> {
  const rows = (await seasonRows(prisma, player.league, now).catch(() => [] as Row[])).filter((r) => nameKey(r.name) === nameKey(player.name));
  const mean = (k: string) => {
    const vs = rows.map((r) => valueOf(r.stats, k)).filter((v): v is number => v != null);
    return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
  };
  // Football has no one main stat: a quarterback throws, a back runs. Whichever he has most of.
  const key = stat ?? (player.league === "nfl" ? (["passYards", "rushYards", "recYards"].map((k) => [k, mean(k) ?? 0] as const).sort((a, b) => b[1] - a[1])[0][0]) : "points");
  const yesNo = key === "doubleDouble" || key === "tripleDouble";
  const rungs = (await propPrices(player.league, key, now).catch(() => new Map<string, { rungs: { line: number; chance: number }[] }>())).get(nameKey(player.name))?.rungs ?? [];
  const even = [...rungs].sort((a, b) => Math.abs(a.chance - 0.5) - Math.abs(b.chance - 0.5))[0];
  const avg = mean(key);
  if (!yesNo && !even && avg == null) return null;
  const line = yesNo ? 1 : even ? Math.ceil(even.line) : Math.max(1, Math.round(avg as number));
  return { name: player.name, stat: key as PropAsk["stat"], line, under: false, inclusive: true, versus: null };
}

export type PropPick = Candidate;
export const PICK_STATS: Record<string, string[]> = { nba: ["points", "rebounds", "assists", "threes"], nfl: ["passYards", "rushYards", "recYards", "receptions"] };
const PICK_RANGE: Record<string, [number, number]> = { safer: [0.58, 0.88], balanced: [0.42, 0.75], longshot: [0.15, 0.42] };
/** A pick is on someone with a real role: 24 minutes a game in basketball, so one bad rotation night does not sink it. */
export const ROLE = (c: Candidate) => c.minutes == null || c.minutes >= 24;
/** How a line is ranked for each style: the safest by the app's own chance, the rest by how far that chance is above the market's. */
export const SCORE: Record<string, (c: Candidate) => number> = {
  safer: (c) => c.estimate + 0.5 * (c.estimate - c.chance),
  balanced: (c) => c.estimate - c.chance + 0.1 * c.estimate,
  longshot: (c) => c.estimate / c.chance,
};

/** Words in a request for props that are never a player being named, though some are surnames. */
const NOT_A_NAME = new Set("best good great safe safer smart more long strong love sure player players pick picks prop props parlay parlays leg legs bet bets line lines play plays day night tonight today tomorrow give some any want need build make find show tell what which with from that this those these them have they their about over under plus points rebounds assists threes yards point game games team teams most likely risky spicy different other another else again week sunday monday thursday saturday friday tuesday wednesday top free money value worth take back look looking think should could would".split(" "));

/**
 * Props chosen by the app when someone asks for some without naming a player: from the next
 * slate's priced lines (lib/advisor/prop-model.ts), ranked by the app's own chance, which already
 * weighs his recent games, the opponent against his position, teammates who are out and his own
 * injury status. One line a player, no more than two players from a team, spread across stats
 * when none was named. Anyone listed out or doubtful is never picked; the safer style also skips
 * anyone questionable.
 */
export async function propPicks(
  o: {
    league: string | null;
    stat: string | null;
    count: number;
    style: string;
    skip?: string[];
    /** The request, to notice a player named in it ("Luka props"). */
    said?: string;
    /** Only these games ("the 7:30 games"), and one pick from each when it says so. */
    scope?: SlateScope | null;
    /** The asker's time zone, for reading the times they said. */
    tz?: string | null;
  },
  now = Date.now(),
): Promise<{
  league: string;
  picks: PropPick[];
  /** The request named these players, so the picks are theirs alone. */
  about: string[];
  /** Every line that was weighed, for writing down. */
  weighed: Candidate[];
  /** Games in the scope asked for that had a priced line, and every start on offer (to say what there is when none matched). */
  games: number;
  starts: string[];
} | null> {
  const words = (o.said ?? "").toLowerCase().replace(/[^a-z' ]/g, " ").split(/\s+/).filter(Boolean);
  // A nickname ("dame", "greek freak") counts as the name it stands for.
  const nick = [...words, ...words.slice(1).map((w, k) => `${words[k]} ${w}`)].map((w) => fullName(w)).filter((n, k, all) => n.includes(" ") && all.indexOf(n) === k && n !== n.toLowerCase()).map(nameKey);
  // A team's place or nickname ("washington", "memphis") is the team here, not a player with that last name.
  const lastNames = new Set(words.filter((w, k) => w.length >= 4 && !NOT_A_NAME.has(w) && !(isTeamWord(w) && !ABOUT_HIM.test(words.slice(k + 1, k + 3).join(" ")))));
  const named = (name: string) => nick.includes(nameKey(name)) || lastNames.has(name.toLowerCase().replace(/[^a-z' ]/g, "").replace(/ (?:jr|sr|ii|iii|iv)$/, "").split(" ").slice(-1)[0]);
  const leagues = (o.league ? [o.league] : TONIGHT_LEAGUES).filter((l) => BOX_LEAGUES[l] && (!o.stat || PROP_SERIES[l]?.[o.stat]));
  const skip = new Set((o.skip ?? []).map(nameKey));
  const style = PICK_RANGE[o.style] ? o.style : "balanced";
  const [lo, hi] = PICK_RANGE[style];
  const score = SCORE[style];
  let best: { league: string; picks: PropPick[]; about: string[]; weighed: Candidate[]; games: number; starts: string[] } | null = null;
  const allStarts: string[] = [];
  for (const league of leagues) {
    const stats = o.stat ? [o.stat] : (PICK_STATS[league] ?? tonightStats(league).slice(0, 4));
    const weighed = await slateCandidates(league, stats, { now }).catch(() => [] as Candidate[]);
    const starts = [...new Set(weighed.map((r) => r.start))];
    allStarts.push(...starts);
    const wanted = matcher(o.scope ?? null, weighed.map((r) => ({ start: r.start, names: r.teams })), o.tz ?? undefined, now);
    const all = weighed.filter((r) => wanted(r.start, r.teams) && r.chance >= lo && r.chance <= hi && ROLE(r) && !skip.has(nameKey(r.name)) && !(style === "safer" && r.features.sit > 0)).sort((a, b) => score(b) - score(a));
    const games = new Set(weighed.filter((r) => wanted(r.start, r.teams)).map((r) => r.game)).size;
    // "A line for each game": one pick from every game in scope, however many that is.
    const perGame = !!o.scope?.perGame;
    const count = perGame ? Math.min(15, new Set(all.map((r) => r.game)).size) : o.count;
    // A player named in the request: his lines only, the best one a stat.
    const theirs = weighed.filter((r) => named(r.name)).sort((a, b) => score(b) - score(a)).filter((r, i, list) => list.findIndex((x) => x.name === r.name && x.stat === r.stat) === i);
    if (theirs.length) return { league, picks: theirs.slice(0, Math.max(o.count, Math.min(3, theirs.length))), about: [...new Set(theirs.map((r) => r.name))], weighed, games, starts };
    const picks: PropPick[] = [];
    const take = (ok: (r: PropPick) => boolean, o: { perTeam?: number; again?: boolean } = {}) => {
      for (const r of all) {
        if (picks.length >= count) return;
        if (picks.some((p) => p.name === r.name && (!o.again || p.stat === r.stat)) || picks.filter((p) => p.team === r.team && p.name !== r.name).length >= (o.perTeam ?? 2) || (perGame && picks.some((p) => p.game === r.game)) || !ok(r)) continue;
        picks.push(r);
      }
    };
    // First the lines the app rates above the market, no stat more than its share; then whatever is left.
    const share = Math.ceil(count / stats.length);
    take((r) => r.estimate >= r.chance && picks.filter((p) => p.stat === r.stat).length < share);
    take((r) => r.estimate >= r.chance);
    take(() => true);
    // A small slate (one football game has two teams): more than two from a team, then a second stat
    // for a player already in, before coming up short of the count asked for.
    take((r) => r.estimate >= r.chance - 0.03, { perTeam: 99 });
    take((r) => r.estimate >= r.chance - 0.03, { perTeam: 99, again: true });
    if (picks.length && picks.length >= count) return { league, picks, about: [], weighed, games, starts };
    if (picks.length > (best?.picks.length ?? 0)) best = { league, picks, about: [], weighed, games, starts };
  }
  return best ?? (o.scope ? { league: o.league ?? leagues[0] ?? "nba", picks: [], about: [], weighed: [], games: 0, starts: [...new Set(allStarts)] } : null);
}

export type ParlayLeg = {
  said: string;
  /** Null when the player could not be found in the stored games. */
  name: string | null;
  team: string;
  /** His league, from his stored games ("nfl"). */
  league?: string;
  label: string;
  hit: number;
  of: number;
  seasonHit: number;
  seasonOf: number;
  average: number;
  /** The stat in each of those last games, newest first. */
  recent: number[];
  /** Every line the exchange posts for this player and stat ("10 or more"), with its chance and how often he got there lately. */
  ladder: { line: number; chance: number; hit: number; of: number }[];
  stat: string;
  /** The exchange's chance of this leg, when it has a price at or around this line. */
  chance: number | null;
  /** The price was read between two posted lines rather than at this exact one. */
  between: boolean;
};

/**
 * Each leg of a parlay of player lines, looked up from the stored games and the exchange: how often
 * it has hit, and what the market says its chance is. Names come as typed or as speech heard them.
 */
export async function propParlay(legs: PropAsk[], now = Date.now()): Promise<ParlayLeg[]> {
  const byName = new Map<string, { league: string; rows: Row[] }>();
  const names: string[] = [];
  for (const league of Object.keys(BOX_LEAGUES)) {
    for (const r of await seasonRows(prisma, league, now).catch(() => [] as Row[])) {
      const k = nameKey(r.name);
      const have = byName.get(k);
      if (have) have.rows.push(r);
      else (byName.set(k, { league, rows: [r] }), names.push(r.name));
    }
  }
  const out: ParlayLeg[] = [];
  for (const leg of legs) {
    const typed = fullName(leg.name);
    const found = byName.get(nameKey(typed)) ?? byName.get(nameKey(nameAmong(names, typed) ?? ""));
    const label = propLabel(leg);
    let values = (found?.rows ?? []).map((r) => statValue(found!.league, r.stats, leg.stat)).filter((v): v is number => v != null);
    let who = found ? { name: found.rows[0].name, team: found.rows[0].team, league: found.league } : null;
    // Few stored games, or a store still filling up (a new database): the player's own game log has the whole season.
    if (values.length < 8 || (found && !(await seasonStored(found.league)).complete)) {
      const player = await resolvePlayer(who?.name ?? typed).catch(() => null);
      const json = player ? await playerLog(player).catch(() => null) : null;
      const log = json ? parseLog(json, leg.stat) : null;
      if (player && log && log.length > values.length) {
        values = log.map((g) => g.value);
        who = { name: player.name, team: who?.team || player.team, league: player.league };
      }
    }
    if (!who || !values.length) {
      out.push({ said: leg.name, name: who?.name ?? null, team: who?.team ?? "", league: who?.league, label, hit: 0, of: 0, seasonHit: 0, seasonOf: 0, average: 0, recent: [], ladder: [], stat: leg.stat, chance: null, between: false });
      continue;
    }
    const did = (v: number) => (leg.under ? v < leg.line : leg.inclusive ? v >= leg.line : v > leg.line);
    const last = values.slice(0, 10);
    // The exchange posts "N or more" lines: 20+ is strike 19.5. A line between two of them is read off the pair either side.
    const strike = leg.inclusive ? leg.line - 0.5 : leg.line;
    const rungs = (await propPrices(who.league, leg.stat, now).catch(() => new Map())).get(nameKey(who.name))?.rungs ?? [];
    const exact = rungs.find((r: { line: number }) => r.line === strike);
    const below = [...rungs].reverse().find((r: { line: number }) => r.line < strike);
    const above = rungs.find((r: { line: number }) => r.line > strike);
    const over = exact ? exact.chance : below && above ? below.chance + ((above.chance - below.chance) * (strike - below.line)) / (above.line - below.line) : null;
    out.push({ said: leg.name, name: who.name, team: who.team, league: who.league, label, recent: last, stat: leg.stat, ladder: rungs.map((r: { line: number; chance: number }) => ({ line: Math.ceil(r.line), chance: r.chance, hit: last.filter((v) => v > r.line).length, of: last.length })), hit: last.filter(did).length, of: last.length, seasonHit: values.filter(did).length, seasonOf: values.length, average: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10, chance: over == null ? null : Math.round((leg.under ? 1 - over : over) * 1000) / 1000, between: !exact && over != null });
  }
  return out;
}

/**
 * What the matchup says about one player's stat in his next game, as plain facts: what the
 * opponent gives up to his position, how similar players did against them, and who is out.
 */
export async function matchupFacts(name: string, stat: string, label: string): Promise<string[]> {
  const player = await resolvePlayer(name).catch(() => null);
  if (!player || !BOX_LEAGUES[player.league]) return [];
  const match = player.team ? await nextGameFor(player.team).catch(() => null) : null;
  const g = match?.game ?? null;
  if (!g) return [`${player.name}: no game found in the coming days`];
  const atHome = g.home.name === player.team;
  const other = atHome ? g.away : g.home;
  const next: NextGame = { opponent: other.name, opponentAbbr: other.abbr, home: atHome, day: "" };
  const extra = await playerExtras(player, [{ key: stat as StatLog["key"], label, games: [] }], next, { path: g.league, id: g.id });
  const facts = [`${player.name} (${player.position || "position unknown"}) plays ${atHome ? "at home against" : "at"} ${other.name} next`];
  const allowed = extra.defence[stat];
  if (allowed && extra.defenceOf) facts.push(`${other.name} against ${extra.defenceOf.to}: opposing ${extra.defenceOf.to} combine for ${allowed.perGame} ${label} a game. ${allowed.rank - 1} of the other ${allowed.of - 1} teams allow fewer and ${allowed.of - allowed.rank} allow more${allowed.lately ? `. Over their last ${allowed.lately.games} games it is ${allowed.lately.perGame} a game` : ""}`);
  const like = extra.comps[stat];
  if (like && extra.defenceOf) facts.push(`Similar players against ${other.name} (${extra.defenceOf.to} averaging ${like.from} to ${like.to} ${label}): they averaged ${like.got} in ${like.of} games against ${like.usual} usually; ${like.beat} of ${like.of} beat their own average. Game by game: ${like.games.slice(0, 8).map((c) => `${c.name} ${c.value} (usually ${c.usual})`).join(", ")}`);
  else facts.push(`No similar players have a stored game against ${other.name} yet for ${label}`);
  for (const w of extra.without) if (w.avg[stat]) facts.push(`${w.name} is ${w.status} for ${player.team}: without him ${player.name} averages ${w.avg[stat]!.without} ${label} over ${w.games} games, ${w.avg[stat]!.with} with him`);
  facts.push(...(await occasionFacts(player, g, atHome, stat, label).catch(() => [])));
  return facts;
}

/** The kind of game it is (Cup, playoffs, a division rival) and his numbers in games like it. */
async function occasionFacts(player: Player, g: Game, atHome: boolean, stat: string, label: string): Promise<string[]> {
  const mineAbbr = atHome ? g.home.abbr : g.away.abbr;
  const other = atHome ? g.away.abbr : g.home.abbr;
  const [table, tagged, rows] = await Promise.all([
    standingsOf(g.league).catch(() => new Map() as Table),
    g.context?.note ? taggedGamesOf(g.league, mineAbbr).catch(() => [] as TaggedGame[]) : ([] as TaggedGame[]),
    seasonRows(prisma, player.league).catch(() => []),
  ]);
  const lines = contextLines(g, table).filter((l) => !/^[A-Z]{2,4}: /.test(l));
  const games = rows.filter((r) => r.playerId === player.id).flatMap((r) => {
    const v = statValue(player.league, r.stats, stat);
    return v == null ? [] : [{ gameId: r.gameId, opp: r.opp, value: v }];
  });
  const kind = eventOf(g.context?.note);
  const event = kind ? { name: kind, ids: new Set(tagged.filter((t) => t.id !== g.id && eventOf(t.note) === kind).map((t) => t.id)) } : null;
  const shared = rivalsOf(table, mineAbbr, other);
  const rivals = shared ? { name: shared.name, teams: new Set(shared.teams) } : null;
  return [...lines, ...playerOccasionLines({ name: player.name, label, games, event, rivals })];
}

/** What the player page adds to his next game: the league's tag, his team's earlier games of that event, and the rival group. */
export async function nextGameExtras(g: Game, atHome: boolean): Promise<Pick<NextGame, "tag" | "event" | "rivals">> {
  const mine = atHome ? g.home.abbr : g.away.abbr;
  const other = atHome ? g.away.abbr : g.home.abbr;
  const kind = eventOf(g.context?.note);
  const [table, tagged] = await Promise.all([standingsOf(g.league).catch(() => new Map() as Table), kind ? taggedGamesOf(g.league, mine).catch(() => [] as TaggedGame[]) : ([] as TaggedGame[])]);
  const earlier = tagged.filter((t) => t.id !== g.id && t.won != null && eventOf(t.note) === kind);
  return { tag: g.context?.note ?? null, event: kind && earlier.length ? { name: kind, games: earlier.map((t) => ({ opp: t.opp, date: t.date })) } : null, rivals: rivalsOf(table, mine, other) };
}
