import "server-only";
import { PROP_SERIES, pricesFor, propPrices } from "@/lib/books/player-props";
import { prisma } from "@/lib/db";
import { BOX_LEAGUES, parseBox } from "@/lib/sports/box";
import { fetchGameDetail } from "@/lib/sports/feed";
import { SPANS, closestName, defenceTable, nameKey, periodLeft, quartersOf, resembles, spanValue, valueOf, type Row } from "@/lib/sports/box-read";
import { seasonRows } from "@/lib/sports/box-store";
import { findPlayer, findPlayerLoose, type Player } from "@/lib/sports/players";
import { fullName, propLabel, type LogGame, type NextGame, type PropAsk, type StatLog } from "./props";

/**
 * What the props pages need beyond one player's own game log, put together from the stored box
 * scores and the exchange's prices: quarter and half lines, what the next opponent gives up,
 * tonight's ladder, the list of tonight's props, and a second try at a misspelt name.
 */
const POSITION: Record<string, string> = { G: "guards", F: "forwards", C: "centers" };
const asGame = (r: Row, value: number): LogGame => ({ date: r.date, opponent: r.opp, opponentAbbr: r.opp, home: r.home, minutes: null, value });

/** The player meant: the name as typed, then a forgiving search, then the closest name the app has stored. */
export async function resolvePlayer(said: string): Promise<Player | null> {
  const name = fullName(said);
  // A search hit only counts when it looks like what was typed: the feed will hand back somebody for almost anything.
  const exact = await findPlayer(name);
  if (exact && resembles(name, exact.name)) return exact;
  const names = new Set<string>();
  for (const league of Object.keys(BOX_LEAGUES)) for (const r of await seasonRows(prisma, league).catch(() => [])) names.add(r.name);
  const close = closestName([...names], said);
  if (close) return findPlayer(close);
  const loose = await findPlayerLoose(name);
  return loose && resembles(name, loose.name) ? loose : null;
}

export type Extras = {
  parts: Partial<Record<string, Partial<Record<string, LogGame[]>>>>;
  prices: Partial<Record<string, { line: number; chance: number }[]>>;
  defence: Partial<Record<string, { perGame: number; rank: number; of: number }>>;
  defenceOf: { team: string; to: string } | null;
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
  const out: Extras = { parts: {}, prices: {}, defence: {}, defenceOf: null, quarters: {}, without: [] };
  const quotes = await pricesFor(player.league, player.name).catch(() => ({}) as Awaited<ReturnType<typeof pricesFor>>);
  for (const [stat, p] of Object.entries(quotes)) out.prices[stat] = p.rungs.map((r) => ({ line: r.line, chance: r.chance }));
  if (!BOX_LEAGUES[player.league]) return out;
  const rows = await seasonRows(prisma, player.league).catch(() => [] as Row[]);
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
  const pos = player.league === "nba" ? ([...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "") : "";
  if (player.league === "nba" && !pos) return out;
  for (const s of stats) {
    if (!rows.some((r) => valueOf(r.stats, s.key) != null)) continue;
    const table = defenceTable(rows, s.key, pos);
    const a = table.get(next.opponentAbbr);
    if (a && a.of >= 20 && a.games >= 3) out.defence[s.key] = { perGame: a.perGame, rank: a.rank, of: a.of };
  }
  out.defenceOf = { team: next.opponent, to: POSITION[pos] ?? "opponents" };
  return out;
}

export type TonightRow = { name: string; team: string; line: number; chance: number; hit: number; of: number; seasonHit: number; seasonOf: number; average: number };

export const TONIGHT_LEAGUES = Object.keys(BOX_LEAGUES);
export const tonightStats = (league: string) => Object.keys(PROP_SERIES[league] ?? {});

/**
 * The next slate's props for one stat, with a price: for each player the line where the last ten
 * games have run furthest ahead of what the market is charging, biggest gap first. A gap is a
 * reason to look closer, not a prediction: the market knows the game log too.
 */
export async function tonightBoard(league: string, stat: string, now = Date.now()): Promise<TonightRow[]> {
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
  const out: (TonightRow & { gap: number })[] = [];
  for (const [key, p] of prices) {
    // One slate at a time: the games that close within a day and a half of the first.
    if (Date.parse(p.closes) - soonest > 36 * 3_600_000) continue;
    const games = byName.get(key) ?? [];
    const values = games.map((r) => valueOf(r.stats, stat)).filter((v): v is number => v != null);
    if (values.length < need) continue;
    const last = values.slice(0, 10);
    let best: (TonightRow & { gap: number }) | null = null;
    for (const r of p.rungs) {
      if (r.chance < 0.2 || r.chance > 0.85) continue;
      const hit = last.filter((v) => v > r.line).length;
      const gap = hit / last.length - r.chance;
      if (!best || gap > best.gap) best = { name: games[0].name, team: games[0].team, line: r.line, chance: r.chance, hit, of: last.length, seasonHit: values.filter((v) => v > r.line).length, seasonOf: values.length, average: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10, gap };
    }
    if (best) out.push(best);
  }
  return out.sort((a, b) => b.gap - a.gap).slice(0, 40);
}

export type ParlayLeg = {
  said: string;
  /** Null when the player could not be found in the stored games. */
  name: string | null;
  team: string;
  label: string;
  hit: number;
  of: number;
  seasonHit: number;
  seasonOf: number;
  average: number;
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
    const found = byName.get(nameKey(typed)) ?? byName.get(nameKey(closestName(names, typed) ?? ""));
    const label = propLabel(leg);
    const values = (found?.rows ?? []).map((r) => valueOf(r.stats, leg.stat)).filter((v): v is number => v != null);
    if (!found || !values.length) {
      out.push({ said: leg.name, name: found?.rows[0].name ?? null, team: found?.rows[0].team ?? "", label, hit: 0, of: 0, seasonHit: 0, seasonOf: 0, average: 0, chance: null, between: false });
      continue;
    }
    const did = (v: number) => (leg.under ? v < leg.line : leg.inclusive ? v >= leg.line : v > leg.line);
    const last = values.slice(0, 10);
    // The exchange posts "N or more" lines: 20+ is strike 19.5. A line between two of them is read off the pair either side.
    const strike = leg.inclusive ? leg.line - 0.5 : leg.line;
    const rungs = (await propPrices(found.league, leg.stat, now).catch(() => new Map())).get(nameKey(found.rows[0].name))?.rungs ?? [];
    const exact = rungs.find((r: { line: number }) => r.line === strike);
    const below = [...rungs].reverse().find((r: { line: number }) => r.line < strike);
    const above = rungs.find((r: { line: number }) => r.line > strike);
    const over = exact ? exact.chance : below && above ? below.chance + ((above.chance - below.chance) * (strike - below.line)) / (above.line - below.line) : null;
    out.push({ said: leg.name, name: found.rows[0].name, team: found.rows[0].team, label, hit: last.filter(did).length, of: last.length, seasonHit: values.filter(did).length, seasonOf: values.length, average: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10, chance: over == null ? null : Math.round((leg.under ? 1 - over : over) * 1000) / 1000, between: !exact && over != null });
  }
  return out;
}
