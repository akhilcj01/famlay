import { LICENSED } from "./odds";

/**
 * Player prop price gaps, the pure half: every book's over and under for each player line, a fair
 * chance from the sharpest prices (Pinnacle first, the middle of the rest beside it, each book's
 * margin taken out), and the places one licensed book or the exchange pays more than that chance is
 * worth. Offshore books and Pinnacle are read only to find the fair chance; they are never shown as
 * a place to bet. No network and no database here; lib/books/feed.ts fetches.
 */

/** The provider's market keys for each league's player lines, and the app's stat name for each. */
export const PROP_MARKETS: Record<string, Record<string, string>> = {
  "basketball/nba": { player_points: "points", player_rebounds: "rebounds", player_assists: "assists", player_threes: "threes" },
  "football/nfl": { player_pass_yds: "passYards", player_rush_yds: "rushYards", player_reception_yds: "recYards", player_receptions: "receptions" },
};

/** Books whose prices set the fair chance: the sharp one and the big ones, offshore included. */
const SHARP = "pinnacle";
const PRICING = new Set([SHARP, "draftkings", "fanduel", "betmgm", "williamhill_us", "betrivers", "espnbet", "fanatics", "betonlineag", "bovada", "lowvig", "betus", "mybookieag"]);
/** Pick'em apps: a fixed payout, so a pick is worth it when its chance clears what a flex entry needs. */
export const PICKEM = new Set(["prizepicks", "underdog"]);
/** A 6-pick flex entry needs about 54.2% a pick to break even; a little cushion on top. */
export const PICKEM_NEED = 0.57;

export type PropQuote = { name: string; stat: string; line: number; book: string; title: string; over: number | null; under: number | null; link: string | null };
export type PropEvent = { id: string; start: string; home: string; away: string; quotes: PropQuote[] };
export type Fair = { p: number; sharp: boolean; books: number };
export type PropEdge = {
  name: string;
  stat: string;
  line: number;
  under: boolean;
  book: string;
  title: string;
  /** American odds, or for the exchange the yes/no price in cents as an American number. */
  price: number;
  /** The fair chance of this side. */
  fair: number;
  /** Back per dollar over time at this price: fair x payout - 1. */
  ev: number;
  books: number;
  sharp: boolean;
  home: string;
  away: string;
  start: string;
  link: string | null;
};
export type PickemPick = { name: string; stat: string; line: number; under: boolean; app: string; fair: number; books: number; sharp: boolean; home: string; away: string; start: string };

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

export const decimalOf = (american: number) => (american > 0 ? 1 + american / 100 : 1 + 100 / -american);

/** One event's odds answer (the provider's /events/{id}/odds) to quotes, one per book, player, stat and line. */
export function parsePropEvent(json: unknown, league: string): PropEvent | null {
  const e = obj(json);
  const id = str(e.id);
  if (!id) return null;
  const markets = PROP_MARKETS[league] ?? {};
  const byKey = new Map<string, PropQuote>();
  for (const b of arr(e.bookmakers)) {
    const book = obj(b);
    const key = str(book.key);
    const title = str(book.title) || key;
    for (const m of arr(book.markets)) {
      const market = obj(m);
      const stat = markets[str(market.key)];
      if (!stat) continue;
      for (const o of arr(market.outcomes)) {
        const out = obj(o);
        const name = str(out.description).trim();
        const line = num(out.point);
        const price = num(out.price);
        const side = str(out.name).toLowerCase();
        if (!name || line == null || price == null || (side !== "over" && side !== "under")) continue;
        const k = `${key}|${name}|${stat}|${line}`;
        const q = byKey.get(k) ?? { name, stat, line, book: key, title, over: null, under: null, link: str(out.link) || str(market.link) || str(book.link) || null };
        q[side] = price;
        byKey.set(k, q);
      }
    }
  }
  return { id, start: str(e.commence_time), home: str(e.home_team), away: str(e.away_team), quotes: [...byKey.values()] };
}

/** One book's two prices to its chance of the over, its margin taken out. */
export function noVig(over: number, under: number): number {
  const a = 1 / decimalOf(over);
  const b = 1 / decimalOf(under);
  return a / (a + b);
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The fair chance of the over from every book quoting both sides of the same line: Pinnacle's own
 * number weighed with the middle of the others when it has one, else the middle of at least three.
 */
export function fairOf(quotes: PropQuote[]): Fair | null {
  const two = quotes.filter((q) => PRICING.has(q.book) && q.over != null && q.under != null);
  const sharp = two.find((q) => q.book === SHARP);
  const rest = two.filter((q) => q.book !== SHARP).map((q) => noVig(q.over!, q.under!));
  if (sharp) {
    const s = noVig(sharp.over!, sharp.under!);
    return { p: rest.length ? 0.6 * s + 0.4 * median(rest) : s, sharp: true, books: rest.length + 1 };
  }
  return rest.length >= 3 ? { p: median(rest), sharp: false, books: rest.length } : null;
}

const keyOf = (q: { name: string; stat: string; line: number }) => `${q.name}|${q.stat}|${q.line}`;

/** Every line with a fair chance, grouped from all the books' quotes. */
export function fairLines(e: PropEvent): { name: string; stat: string; line: number; fair: Fair; quotes: PropQuote[] }[] {
  const groups = new Map<string, PropQuote[]>();
  for (const q of e.quotes) (groups.get(keyOf(q)) ?? groups.set(keyOf(q), []).get(keyOf(q))!).push(q);
  return [...groups.values()].flatMap((quotes) => {
    const fair = fairOf(quotes);
    return fair ? [{ name: quotes[0].name, stat: quotes[0].stat, line: quotes[0].line, fair, quotes }] : [];
  });
}

export type EdgeOptions = {
  /** Least back per dollar worth showing. */
  minEv?: number;
  /** More than this is far likelier a stale or broken price than a gift, so it is left out. */
  maxEv?: number;
  /** The asker's own books; null for every licensed one. */
  books?: Set<string> | null;
  /** The exchange's prices for the same lines, by the player's name key: yes bid and ask in dollars. */
  exchange?: (name: string, stat: string, line: number) => { bid: number; ask: number } | null;
};

/** The exchange's fee on one contract at this price (7% of p x (1 - p)). */
export const exchangeFee = (p: number) => 0.07 * p * (1 - p);

/** The best licensed price on each side of each line that pays more than its fair chance is worth, best first. */
export function propEdges(events: PropEvent[], o: EdgeOptions = {}): PropEdge[] {
  const minEv = o.minEv ?? 0.025;
  const maxEv = o.maxEv ?? 0.2;
  const out: PropEdge[] = [];
  for (const e of events) {
    for (const l of fairLines(e)) {
      // A near-certain line is too thin to trust, and books shade those the most.
      if (l.fair.p < 0.15 || l.fair.p > 0.85) continue;
      for (const under of [false, true]) {
        const fair = under ? 1 - l.fair.p : l.fair.p;
        let best: PropEdge | null = null;
        for (const q of l.quotes) {
          const price = under ? q.under : q.over;
          if (price == null || !LICENSED.has(q.book) || (o.books && !o.books.has(q.book))) continue;
          const ev = fair * decimalOf(price) - 1;
          if (ev >= minEv && ev <= maxEv && (!best || ev > best.ev))
            best = { name: l.name, stat: l.stat, line: l.line, under, book: q.book, title: q.title, price, fair, ev, books: l.fair.books, sharp: l.fair.sharp, home: e.home, away: e.away, start: e.start, link: q.link };
        }
        // The exchange: yes at its ask for the over, no at one minus its bid for the under, after its fee.
        const x = !o.books || o.books.has("kalshi") ? o.exchange?.(l.name, l.stat, l.line) : null;
        if (x) {
          const cost = under ? 1 - x.bid : x.ask;
          if (cost > 0.02 && cost < 0.98) {
            const paid = cost + exchangeFee(cost);
            const ev = fair / paid - 1;
            if (ev >= minEv && ev <= maxEv && (!best || ev > best.ev))
              best = { name: l.name, stat: l.stat, line: l.line, under, book: "kalshi", title: "Kalshi", price: Math.round(cost * 100), fair, ev, books: l.fair.books, sharp: l.fair.sharp, home: e.home, away: e.away, start: e.start, link: null };
          }
        }
        if (best) out.push(best);
      }
    }
  }
  return out.sort((a, b) => b.ev - a.ev);
}

/** Pick'em lines whose fair chance clears what a flex entry needs, likeliest first. */
export function pickemPicks(events: PropEvent[], need = PICKEM_NEED): PickemPick[] {
  const out: PickemPick[] = [];
  for (const e of events)
    for (const l of fairLines(e))
      for (const q of l.quotes) {
        if (!PICKEM.has(q.book)) continue;
        for (const under of [false, true]) {
          const fair = under ? 1 - l.fair.p : l.fair.p;
          if ((under ? q.under : q.over) != null && fair >= need && fair <= 0.8) out.push({ name: l.name, stat: l.stat, line: l.line, under, app: q.title, fair, books: l.fair.books, sharp: l.fair.sharp, home: e.home, away: e.away, start: e.start });
        }
      }
  return out.sort((a, b) => b.fair - a.fair);
}
