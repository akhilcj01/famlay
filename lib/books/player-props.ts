import "server-only";
import { nameKey } from "@/lib/sports/box-read";

/**
 * Player prop prices from Kalshi's public market data (no key, no cost): for tonight's games, each
 * player's ladder of lines ("20+ points", "25+ points") with what the market is paying for yes.
 * Read at most once every three minutes per stat. Never throws; an empty answer means no prices.
 */
const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
const TTL = 3 * 60_000;

export const PROP_SERIES: Record<string, Record<string, string>> = {
  nba: { points: "KXNBAPTS", rebounds: "KXNBAREB", assists: "KXNBAAST", threes: "KXNBA3PT", pra: "KXNBAPRA", pr: "KXNBAPR", pa: "KXNBAPA", ra: "KXNBARA", steals: "KXNBASTL", blocks: "KXNBABLK", doubleDouble: "KXNBA2D", tripleDouble: "KXNBA3D" },
  nfl: { passYards: "KXNFLPASSYDS", passTds: "KXNFLPASSTDS", completions: "KXNFLPASSCOMP", interceptions: "KXNFLPASSINT", rushYards: "KXNFLRSHYDS", rushAttempts: "KXNFLRSHATT", recYards: "KXNFLRECYDS", receptions: "KXNFLREC", touchdowns: "KXNFLANYTD" },
  nhl: { goals: "KXNHLGOAL", assists: "KXNHLAST", points: "KXNHLPTS" },
};

export type Rung = { /** Over this: "20+" is 19.5. */ line: number; /** The market's chance of yes, 0 to 1. */ chance: number; bid: number; ask: number };
export type PlayerPrices = { name: string; /** The game, as the market names it: "26NOV17NYKTOR". */ event: string; closes: string; rungs: Rung[] };

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const money = (x: unknown): number | null => {
  const n = typeof x === "number" ? x : Number.parseFloat(str(x));
  return Number.isFinite(n) ? n : null;
};

/** One market row to a rung, or null when it is not a "N+ of a stat" line with a two-sided price. */
export function rungOf(market: unknown): { name: string; event: string; closes: string; rung: Rung } | null {
  const m = obj(market);
  const title = str(m.title) || str(m.yes_sub_title);
  const name = title.split(":")[0].trim();
  const strike = money(m.floor_strike);
  const bid = money(m.yes_bid_dollars);
  const ask = money(m.yes_ask_dollars);
  // An "anytime touchdown" market has no strike: it is one or more.
  const line = strike ?? (/touchdown|goal/i.test(title) && !/\d\+/.test(title) ? 0.5 : null);
  if (!title.includes(":") || name.length < 3 || line == null || bid == null || ask == null) return null;
  // No bid, no offer, or a gap too wide to call a price.
  if (bid <= 0 || ask >= 1 || ask <= bid || ask - bid > 0.2) return null;
  const event = str(m.event_ticker).split("-").slice(1).join("-");
  return { name, event, closes: str(m.close_time), rung: { line, chance: Math.round(((bid + ask) / 2) * 1000) / 1000, bid, ask } };
}

/** Group market rows by player, keeping each player's soonest game, lines low to high. */
export function ladders(markets: unknown[]): Map<string, PlayerPrices> {
  const out = new Map<string, PlayerPrices>();
  for (const m of markets) {
    const r = rungOf(m);
    if (!r) continue;
    const key = nameKey(r.name);
    const have = out.get(key);
    if (!have || r.closes < have.closes) out.set(key, { name: r.name, event: r.event, closes: r.closes, rungs: [r.rung] });
    else if (r.event === have.event) have.rungs.push(r.rung);
  }
  for (const p of out.values()) p.rungs.sort((a, b) => a.line - b.line);
  return out;
}

const kept = new Map<string, { at: number; players: Map<string, PlayerPrices> }>();

/** Every player's ladder for one stat in one league, by plain name. */
export async function propPrices(league: string, stat: string, now = Date.now()): Promise<Map<string, PlayerPrices>> {
  const series = PROP_SERIES[league]?.[stat];
  if (!series || process.env.SCORES_FEED === "off") return new Map();
  const hit = kept.get(series);
  if (hit && now - hit.at < TTL) return hit.players;
  const markets: unknown[] = [];
  let cursor = "";
  try {
    for (let page = 0; page < 6; page++) {
      const r = await fetch(`${KALSHI}/markets?series_ticker=${series}&status=open&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`, { signal: AbortSignal.timeout(6_000), cache: "no-store", headers: { accept: "application/json" } });
      if (!r.ok) break;
      const json = obj(await r.json());
      markets.push(...arr(json.markets));
      cursor = str(json.cursor);
      if (!cursor || !arr(json.markets).length) break;
    }
  } catch {
    return hit?.players ?? new Map();
  }
  const players = ladders(markets);
  kept.set(series, { at: now, players });
  return players;
}

/** One player's ladders for every stat the league has prices for. */
export async function pricesFor(league: string, name: string): Promise<Record<string, PlayerPrices>> {
  const key = nameKey(name);
  const stats = Object.keys(PROP_SERIES[league] ?? {});
  const all = await Promise.all(stats.map((s) => propPrices(league, s)));
  return Object.fromEntries(stats.flatMap((s, i) => (all[i].get(key) ? [[s, all[i].get(key)!]] : [])));
}
