import "server-only";
import { propPrices } from "@/lib/books/player-props";
import { prisma } from "@/lib/db";
import { BOX_LEAGUES, parseBox } from "@/lib/sports/box";
import { nameKey, periodLeft, quartersOf, restFrom, valueOf, type Row } from "@/lib/sports/box-read";
import { seasonRows } from "@/lib/sports/box-store";
import { fetchGameDetail, slate } from "@/lib/sports/feed";
import { scoreLine, type Game } from "@/lib/sports/game";

/**
 * Games being played right now, for live bets: the score and clock, the feed's live win chance,
 * and for the players on the floor, where each stands, where he usually finishes from this point
 * (his own stored games, quarter by quarter), and how often he has got past the exchange's live
 * line from here when it has one. Nothing is placed: this is the read, the bet is the person's.
 */
export type LiveSpot = {
  name: string;
  team: string;
  stat: string;
  now: number;
  /** Where he usually ends up from here: the middle of his past games' finishes from this point. */
  finish: number;
  /** The exchange's live line nearest even, its chance, and how often he has got past it from here. */
  line: { line: number; chance: number; fromHere: number; games: number } | null;
};
export type LiveGame = { game: Game; spots: LiveSpot[] };

const LIVE_STATS: Record<string, string[]> = { nba: ["points", "rebounds", "assists", "threes"], nfl: ["passYards", "rushYards", "recYards", "receptions"] };
const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

/** Every game under way in the leagues asked for (NBA and NFL), with the players worth a look. */
export async function liveGames(leagues: string[] = Object.keys(BOX_LEAGUES), now = Date.now()): Promise<LiveGame[]> {
  const out: LiveGame[] = [];
  for (const league of leagues) {
    const cfg = BOX_LEAGUES[league];
    if (!cfg) continue;
    const path = `${cfg.sport}/${cfg.path}`;
    const games = (await slate(path, now).catch(() => [] as Game[])).filter((g) => g.state === "in");
    if (!games.length) continue;
    const rows = await seasonRows(prisma, league, now).catch(() => [] as Row[]);
    const byId = new Map<string, Row[]>();
    for (const r of rows) (byId.get(r.playerId) ?? byId.set(r.playerId, []).get(r.playerId)!).push(r);
    const ladders = new Map<string, Awaited<ReturnType<typeof propPrices>>>();
    for (const stat of LIVE_STATS[league] ?? []) ladders.set(stat, await propPrices(league, stat, now).catch(() => new Map()));
    for (const g of games.slice(0, 8)) {
      const page = await fetchGameDetail(path, g.id, now).catch(() => null);
      const box = page?.json ? parseBox(league, page.json, { live: true }) : null;
      const game = page?.game ?? g;
      const left = /half|end of/i.test(game.detail) ? 0 : periodLeft(league, game.clock);
      const spots: LiveSpot[] = [];
      // The players getting real minutes or touches tonight.
      const active = (box?.rows ?? []).filter((r) => (league === "nba" ? (r.minutes ?? 0) >= 8 : true));
      for (const r of active) {
        const past = byId.get(r.playerId) ?? [];
        for (const stat of LIVE_STATS[league] ?? []) {
          const have = valueOf(r.stats, stat);
          if (have == null) continue;
          const quarters = quartersOf(past, stat);
          const usual = past.map((p) => valueOf(p.stats, stat)).filter((v): v is number => v != null);
          if (quarters.length < 8 || !usual.length || median(usual) < (league === "nba" ? (stat === "points" ? 8 : 2) : 15)) continue;
          const rests = quarters.map((q) => restFrom(q, game.period, left));
          const finish = Math.round((have + median(rests)) * 10) / 10;
          const rungs = ladders.get(stat)?.get(nameKey(r.name))?.rungs ?? [];
          const even = [...rungs].filter((x) => x.line > have).sort((a, b) => Math.abs(a.chance - 0.5) - Math.abs(b.chance - 0.5))[0];
          const line = even ? { line: even.line, chance: even.chance, fromHere: rests.filter((x) => have + x > even.line).length / rests.length, games: rests.length } : null;
          spots.push({ name: r.name, team: r.team, stat, now: have, finish, line });
        }
      }
      // Lines first, the biggest gap between how often he gets there from here and the live price; then the rest by finish.
      spots.sort((a, b) => (b.line ? b.line.fromHere - b.line.chance : -1) - (a.line ? a.line.fromHere - a.line.chance : -1));
      out.push({ game, spots: spots.slice(0, 6) });
    }
  }
  return out;
}

/** The facts for Fam, one per line. */
export function liveFacts(list: LiveGame[], label: (stat: string) => string): string[] {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const facts: string[] = [];
  for (const { game, spots } of list) {
    const g = game;
    facts.push(`LIVE ${g.away.short} at ${g.home.short}: ${scoreLine(g)} (${g.away.score}-${g.home.score}, ${g.home.score}-${g.away.score})${g.liveHomeWin != null ? `. Live win chance ${g.home.short} ${pct(g.liveHomeWin)}, ${g.away.short} ${pct(1 - g.liveHomeWin)}` : ""}${g.spreadHome != null ? `. Pre-game: ${g.home.short} ${g.spreadHome > 0 ? "+" : ""}${g.spreadHome}` : ""}${g.total != null ? `, total ${g.total}` : ""}`);
    for (const s of spots) {
      const l = s.line;
      facts.push(`${s.name} (${s.team}) has ${s.now} ${label(s.stat)} so far and usually finishes around ${s.finish} from this point${l ? `. The exchange's live line ${Math.ceil(l.line)}+ is at ${pct(l.chance)}; from this point he has got there in ${Math.round(l.fromHere * l.games)} of ${l.games} past games (${pct(l.fromHere)})` : ""}`);
    }
  }
  return facts;
}

/** The same, short, for when the write-up cannot be used: each game, then its clearest lines. */
export function livePlain(list: LiveGame[], label: (stat: string) => string): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  return list
    .map(({ game: g, spots }) => {
      const head = `${g.away.short} at ${g.home.short}: ${scoreLine(g)}.`;
      const lines = spots
        .filter((s) => s.line)
        .slice(0, 3)
        .map((s) => `${s.name} ${Math.ceil(s.line!.line)}+ ${label(s.stat)}: has ${s.now}, got there from this point in ${pct(s.line!.fromHere)} of his games against a live price of ${pct(s.line!.chance)}`);
      return [head, ...lines.map((l) => `${l}.`)].join(" ");
    })
    .join("\n\n");
}
