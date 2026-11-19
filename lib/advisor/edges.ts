import "server-only";
import { propEvents, propEventsAt } from "@/lib/books/feed";
import { american } from "@/lib/books/odds";
import { propPrices } from "@/lib/books/player-props";
import { pickemPicks, propEdges, type PickemPick, type PropEdge } from "@/lib/books/prop-edges";
import { prisma } from "@/lib/db";
import { nameKey } from "@/lib/sports/box-read";
import type { ReasonedLeg } from "./build-parlay";
import { logCalls } from "./calls";
import { etDay as dayOf } from "./fam-bet";
import { statLabel, type StatKey } from "./props";

/**
 * Tonight's player prop price gaps: where a licensed book or the exchange pays more than the sharp
 * books' fair chance is worth. Each one is written down (source "edge") and graded the next morning
 * like every other line, so the record shows whether shopping prices actually pays.
 */
export type Edges = { edges: PropEdge[]; pickem: PickemPick[]; at: Date | null; games: number; /** Everyone with a priced line, so a named player with no gap can be told so. */ players: string[] };

const LEAGUES: { path: string; short: string }[] = [
  { path: "basketball/nba", short: "nba" },
  { path: "football/nfl", short: "nfl" },
];

const etDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)).replace(/-/g, "");

export async function tonightEdges(o: { books?: Set<string> | null; now?: number; leagues?: string[] } = {}): Promise<Edges> {
  const now = o.now ?? Date.now();
  const edges: PropEdge[] = [];
  const pickem: PickemPick[] = [];
  let games = 0;
  const players = new Set<string>();
  let at: Date | null = null;
  for (const l of LEAGUES.filter((x) => !o.leagues || o.leagues.includes(x.short))) {
    const events = await propEvents(l.path, now).catch(() => []);
    if (!events.length) continue;
    games += events.length;
    for (const e of events) for (const q of e.quotes) players.add(q.name);
    const t = await propEventsAt(events);
    if (t && (!at || t < at)) at = t;
    const stats = [...new Set(events.flatMap((e) => e.quotes.map((q) => q.stat)))];
    const ladders = new Map(await Promise.all(stats.map(async (s) => [s, await propPrices(l.short, s, now).catch(() => new Map())] as const)));
    const exchange = (name: string, stat: string, line: number) => {
      const rung = ladders.get(stat)?.get(nameKey(name))?.rungs.find((r: { line: number }) => Math.abs(r.line - line) < 0.01);
      return rung ? { bid: rung.bid, ask: rung.ask } : null;
    };
    const found = propEdges(events, { books: o.books ?? null, exchange });
    edges.push(...found);
    pickem.push(...pickemPicks(events));
    // Written down for the morning grade: what was paid (as the market's number) against the fair chance.
    void logCalls(
      prisma,
      found.map((e) => {
        const paid = e.book === "kalshi" ? e.price / 100 : 1 / (e.price > 0 ? 1 + e.price / 100 : 1 + 100 / -e.price);
        return { source: "edge", league: l.short, day: etDay(e.start), name: e.name, stat: e.stat, line: e.line, under: e.under, market: e.under ? 1 - paid : paid, estimate: e.under ? 1 - e.fair : e.fair };
      }),
    ).catch(() => 0);
  }
  edges.sort((a, b) => b.ev - a.ev);
  return { edges, pickem, at, games, players: [...players] };
}

const short = (team: string) => team.split(" ").at(-1) ?? team;
const timeOf = (iso: string, tz?: string | null) => new Intl.DateTimeFormat("en-US", { timeZone: tz || "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** "Damian Lillard under 3.5 threes", "OG Anunoby 2+ threes". */
export const edgeTitle = (e: { name: string; stat: string; line: number; under: boolean }) => `${e.name} ${e.under ? `under ${e.line}` : `${Math.ceil(e.line)}+`} ${statLabel(e.stat as StatKey)}`;

/** Price as people read it: "-120" at a book, "56¢" on the exchange. */
export const priceSaid = (e: PropEdge) => (e.book === "kalshi" ? `${e.price}¢` : american(e.price));

/** A gap as a card with its reasons. */
export function edgeLeg(e: PropEdge, tz?: string | null): ReasonedLeg {
  const league = e.stat === "points" || e.stat === "rebounds" || e.stat === "assists" || e.stat === "threes" ? "NBA" : "NFL";
  const fairFrom = e.sharp ? `Pinnacle and ${e.books - 1} other book${e.books - 1 === 1 ? "" : "s"}` : `${e.books} books`;
  const worth = e.book === "kalshi" ? `${e.price}¢ plus the fee` : `${priceSaid(e)} (worth ${pct(1 / (e.price > 0 ? 1 + e.price / 100 : 1 + 100 / -e.price))})`;
  return {
    kind: "prop",
    league,
    title: edgeTitle(e),
    game: `${short(e.away)} at ${short(e.home)} · ${timeOf(e.start, tz)}`,
    chance: e.fair,
    market: e.fair,
    price: e.book === "kalshi" ? null : e.price,
    book: e.title,
    start: e.start,
    ...(Number.isFinite(Date.parse(e.start)) ? { bet: { prop: { league: league.toLowerCase(), day: dayOf(Date.parse(e.start)), name: e.name, stat: e.stat, line: e.line, under: e.under } } } : {}),
    why: [`${fairFrom}, with their margins taken out, put it at ${pct(e.fair)}. ${e.title} pays ${worth}.`, `About ${(e.ev * 100).toFixed(1)}¢ back per dollar over time. It still misses ${pct(1 - e.fair)} of the time.`],
  };
}
