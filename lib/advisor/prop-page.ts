import "server-only";
import { PROP_SERIES, pricesFor, propPrices } from "@/lib/books/player-props";
import { prisma } from "@/lib/db";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { SPANS, closestName, defenceTable, nameKey, resembles, spanValue, valueOf, type Row } from "@/lib/sports/box-read";
import { seasonRows } from "@/lib/sports/box-store";
import { findPlayer, findPlayerLoose, type Player } from "@/lib/sports/players";
import { fullName, type LogGame, type NextGame, type StatLog } from "./props";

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
};

export async function playerExtras(player: Player, stats: StatLog[], next: NextGame | null): Promise<Extras> {
  const out: Extras = { parts: {}, prices: {}, defence: {}, defenceOf: null };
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
