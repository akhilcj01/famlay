import { americanToDecimal } from "../odds/american";
import { impliedOf, leagueOf, type Game } from "../sports/game";

/**
 * Sportsbook prices for real games, the pure half: reading the odds provider's JSON, finding the
 * event that is the game a bet follows, the books' consensus (each book's margin taken out, then the
 * middle book), and the price list for one selection with the best book first. No network and no
 * database here; lib/books/feed.ts does the fetching and caching.
 */

/** Our league path -> the provider's sport key. A league missing here has no book prices. */
export const SPORT_KEYS: Record<string, string> = {
  "basketball/nba": "basketball_nba",
  "basketball/wnba": "basketball_wnba",
  "basketball/mens-college-basketball": "basketball_ncaab",
  "basketball/womens-college-basketball": "basketball_wncaab",
  "football/nfl": "americanfootball_nfl",
  "football/college-football": "americanfootball_ncaaf",
  "hockey/nhl": "icehockey_nhl",
  "baseball/mlb": "baseball_mlb",
  "soccer/eng.1": "soccer_epl",
  "soccer/esp.1": "soccer_spain_la_liga",
  "soccer/ger.1": "soccer_germany_bundesliga",
  "soccer/ita.1": "soccer_italy_serie_a",
  "soccer/fra.1": "soccer_france_ligue_one",
  "soccer/usa.1": "soccer_usa_mls",
  "soccer/mex.1": "soccer_mexico_ligamx",
  "soccer/uefa.champions": "soccer_uefa_champs_league",
};

export type MarketKey = "h2h" | "spreads" | "totals";
export type BookOutcome = { name: string; price: number; point: number | null; link: string | null };
export type BookMarket = { key: MarketKey; outcomes: BookOutcome[]; link: string | null };
export type Book = { key: string; title: string; link: string | null; markets: BookMarket[]; /** When this book last changed its prices (ms), when the provider says. */ updated?: number };
export type BookEvent = {
  id: string;
  start: string;
  home: string;
  away: string;
  books: Book[];
  /** A free exchange's live fair chances for this game (lib/books/kalshi.ts), fresher than the books. */
  exchange?: { homeWin: number; draw: number | null; total?: Curve | null; margin?: Curve | null };
};
/** The chance a quantity ends above x, at each x a market quotes (x ascending). See lib/books/kalshi.ts. */
export type Curve = { x: number; p: number; bid: number; ask: number }[];

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
/** Only plain https links to a book are ever shown. */
const link = (x: unknown): string | null => {
  const s = str(x).trim();
  // Some books need the bettor's state in the address ("sports.{state}.betmgm.com"): that one
  // placeholder is kept and filled in by linkFor; any other braces make it unusable.
  if (!s || s.length > 600 || /[{}]|%7B|%7D/i.test(s.replace(/\{state\}/g, ""))) return null;
  try {
    return new URL(s.replace(/\{state\}/g, "xx")).protocol === "https:" ? s : null;
  } catch {
    return null;
  }
};

export const US_STATES = ["AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY"] as const;
export const isState = (x: unknown): x is (typeof US_STATES)[number] => typeof x === "string" && (US_STATES as readonly string[]).includes(x);

/** A book's link for someone in `state`: the placeholder filled in, or no link when their state is not known. */
export function linkFor(link: string | null, state: string | null | undefined): string | null {
  if (!link || !link.includes("{state}")) return link;
  return isState(state) ? link.replace(/\{state\}/g, state.toLowerCase()) : null;
}

/** Every link in these events made good for one person's state (or dropped when it cannot be). */
export function localize(events: BookEvent[], state: string | null | undefined): BookEvent[] {
  return events.map((e) => ({
    ...e,
    books: e.books.map((b) => ({ ...b, link: linkFor(b.link, state), markets: b.markets.map((m) => ({ ...m, link: linkFor(m.link, state), outcomes: m.outcomes.map((o) => ({ ...o, link: linkFor(o.link, state) })) })) })),
  }));
}

const MARKETS: MarketKey[] = ["h2h", "spreads", "totals"];

/**
 * The books the app shows and prices from: sportsbooks licensed by US states, and the regulated or
 * US-facing exchanges. The provider also returns offshore books (Bovada, BetOnline, MyBookie,
 * BetUS and the like); those are never shown, linked or counted. A book not on this list is left
 * out until someone adds it on purpose.
 */
export const LICENSED = new Set([
  "draftkings", "fanduel", "betmgm", "williamhill_us", "betrivers", "espnbet", "fanatics", "hardrockbet", "ballybet", "betparx", "thescore", "windcreek", "fliff", "rebet",
  "kalshi", "polymarket_us", "novig", "prophetx",
]);

/** What each one is called, in the order they are offered when a user picks theirs. */
export const BOOK_NAMES: [string, string][] = [
  ["draftkings", "DraftKings"],
  ["fanduel", "FanDuel"],
  ["betmgm", "BetMGM"],
  ["williamhill_us", "Caesars"],
  ["espnbet", "ESPN BET"],
  ["fanatics", "Fanatics"],
  ["betrivers", "BetRivers"],
  ["hardrockbet", "Hard Rock Bet"],
  ["ballybet", "Bally Bet"],
  ["betparx", "betPARX"],
  ["thescore", "theScore Bet"],
  ["windcreek", "Wind Creek"],
  ["fliff", "Fliff"],
  ["rebet", "ReBet"],
  ["kalshi", "Kalshi"],
  ["polymarket_us", "Polymarket"],
  ["novig", "Novig"],
  ["prophetx", "ProphetX"],
];

/** A saved list of books ("draftkings,fanduel") as a set of known keys, or null for "all of them". */
export function bookKeys(raw: string | null | undefined): Set<string> | null {
  const keys = (raw ?? "").split(",").map((k) => k.trim()).filter((k) => LICENSED.has(k));
  return keys.length && keys.length < LICENSED.size ? new Set(keys) : null;
}

/**
 * A board with only the prices from the books a user has. The fair chance on each pick still comes
 * from every book (that is what makes it fair); what changes is which price is offered as the best
 * one. A pick none of their books prices is dropped, and a game with no picks left goes with it.
 */
export function onlyBooks(board: BoardEvent[], keys: Set<string> | null): BoardEvent[] {
  if (!keys) return board;
  return board.flatMap((e) => {
    const picks = e.picks.flatMap((p) => {
      const prices = p.prices.filter((x) => keys.has(x.book));
      return prices.length ? [{ ...p, prices }] : [];
    });
    return picks.length ? [{ ...e, picks, books: new Set(picks.flatMap((p) => p.prices.map((x) => x.book))).size }] : [];
  });
}

/** The provider's odds list for one sport (American prices). Anything malformed is dropped. */
export function parseOdds(json: unknown): BookEvent[] {
  return arr(json).flatMap((e) => {
    const ev = obj(e);
    const id = str(ev.id);
    const home = str(ev.home_team);
    const away = str(ev.away_team);
    if (!id || !home || !away) return [];
    const books = arr(ev.bookmakers).flatMap((b) => {
      const bk = obj(b);
      const key = str(bk.key);
      if (!key || !LICENSED.has(key)) return [];
      const markets = arr(bk.markets).flatMap((m) => {
        const mk = obj(m);
        const mkey = str(mk.key) as MarketKey;
        if (!MARKETS.includes(mkey)) return [];
        const outcomes = arr(mk.outcomes).flatMap((o) => {
          const oc = obj(o);
          const name = str(oc.name);
          const price = num(oc.price);
          if (!name || price == null || impliedOf(price) == null) return [];
          return [{ name, price, point: num(oc.point), link: link(oc.link) }];
        });
        return outcomes.length >= 2 ? [{ key: mkey, outcomes, link: link(mk.link) }] : [];
      });
      const updated = Date.parse(str(bk.last_update));
      return markets.length ? [{ key, title: str(bk.title) || key, link: link(bk.link), markets, ...(Number.isFinite(updated) ? { updated } : {}) }] : [];
    });
    return [{ id, start: str(ev.commence_time), home, away, books }];
  });
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** The same club under two feeds' spellings: equal, one inside the other, or city plus nickname. */
/** Spellings two feeds disagree on: "Alcorn St" and "Alcorn State", "Saint" and "St", "&" and "and". */
const canon = (s: string) =>
  plain(s.replace(/&/g, " and "))
    .replace(/\b(state|saint)\b/g, "st")
    .replace(/\buniversity\b/g, "")
    .replace(/\s+/g, " ")
    .trim();

function sameTeam(book: string, t: Game["home"]): boolean {
  const b = canon(book);
  const names = [t.name, `${t.location} ${t.mascot}`, t.short].map(canon).filter((n) => n.length >= 3);
  if (names.some((n) => n === b)) return true;
  const full = canon(t.name);
  return full.length >= 5 && (b.includes(full) || full.includes(b));
}

/** The provider's event for this game: both teams, the same way round, starting within a day and a half. */
export function matchEvent(game: Game, events: BookEvent[]): BookEvent | null {
  const start = Date.parse(game.start);
  return (
    events.find((e) => {
      if (!sameTeam(e.home, game.home) || !sameTeam(e.away, game.away)) return false;
      const t = Date.parse(e.start);
      return !Number.isFinite(start) || !Number.isFinite(t) || Math.abs(t - start) < 36 * 3_600_000;
    }) ?? null
  );
}

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** How recently a book must have changed its prices to be compared during a live game. */
const LIVE_FRESH = 120_000;

/** The number most books post (ties go to the lower one). */
const mode = (xs: number[]): number | null => {
  const n = new Map<number, number>();
  for (const x of xs) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
};

const marketOf = (b: Book, key: MarketKey) => b.markets.find((m) => m.key === key);

export type Consensus = {
  /** How many books priced the winner. */
  books: number;
  homeWin: number | null;
  draw: number | null;
  total: number | null;
  spreadHome: number | null;
  /** The books' fair chance of the over at `total`, and of the home side covering `spreadHome`. */
  totalOverP: number | null;
  spreadHomeP: number | null;
};

/**
 * What the books as a group say: each book's winner prices with its margin taken out, then the
 * middle book, so one stale or odd book cannot move the number. Total and spread are the middle line.
 */
export function consensus(e: BookEvent): Consensus {
  const home: number[] = [];
  const draw: number[] = [];
  const totals: number[] = [];
  const spreads: number[] = [];
  for (const b of e.books) {
    const h2h = marketOf(b, "h2h");
    if (h2h) {
      const p = h2h.outcomes.map((o) => impliedOf(o.price) ?? 0);
      const sum = p.reduce((a, c) => a + c, 0);
      const at = (name: string) => h2h.outcomes.findIndex((o) => o.name === name);
      const hi = at(e.home);
      // A margin under zero or over 25% is not a real two-sided price.
      if (hi >= 0 && at(e.away) >= 0 && sum > 0.98 && sum < 1.25) {
        home.push(p[hi] / sum);
        const di = at("Draw");
        if (di >= 0) draw.push(p[di] / sum);
      }
    }
    const tp = marketOf(b, "totals")?.outcomes.find((o) => o.name === "Over")?.point;
    if (tp != null) totals.push(tp);
    const sp = marketOf(b, "spreads")?.outcomes.find((o) => o.name === e.home)?.point;
    if (sp != null) spreads.push(sp);
  }
  // The number most books post, so there is a real two-sided price at it (hockey's 1.5 is rarely even).
  const total = mode(totals);
  const spreadHome = mode(spreads);
  return {
    books: home.length,
    homeWin: median(home),
    draw: median(draw),
    total,
    spreadHome,
    totalOverP: total == null ? null : fairFor(e, { market: "totals", side: "over" }, total),
    spreadHomeP: spreadHome == null ? null : fairFor(e, { market: "spreads", side: "home" }, spreadHome),
  };
}

/**
 * The game with the books' numbers laid over the scores feed's. Before the start they are the
 * posted line; once it is being played the same prices are the books' live view, so they become the
 * live win chance and the pre-game line is left as it was.
 */
export function withBooks(game: Game, e: BookEvent | null): Game {
  if (!e) return game;
  const c = consensus(e);
  // Lopsided games often have a spread and total posted but no price to win outright: keep those.
  const lines: Partial<Game> = game.state === "pre" ? { ...(c.total != null ? { total: c.total, totalOverP: c.totalOverP } : {}), ...(c.spreadHome != null ? { spreadHome: c.spreadHome, spreadHomeP: c.spreadHomeP } : {}) } : {};
  const x = e.exchange ?? null;
  const agreed = c.books >= 2 && c.homeWin != null;
  // The exchange's ladders ride along on the game (any "over N" or "by N" can be priced from them),
  // and before the start they supply the total and the spread when no book has posted one.
  const half = (curve: Curve | null | undefined) => {
    const best = curve && curve.length >= 2 ? [...curve].sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5))[0] : null;
    return best && Math.abs(best.p - 0.5) <= 0.2 ? best : null;
  };
  if (x?.total || x?.margin) {
    game = { ...game, curves: { total: x.total ?? null, margin: x.margin ?? null } };
    const t = half(x.total);
    const m = half(x.margin);
    if (game.state === "pre" && c.total == null && t) Object.assign(lines, { total: t.x, totalOverP: t.p });
    // The home side "wins by more than x" at a coin flip: it is giving x.
    if (game.state === "pre" && c.spreadHome == null && m) Object.assign(lines, { spreadHome: -m.x, spreadHomeP: m.p });
  }
  // Two books make a consensus; a regulated exchange's two-sided price stands on its own.
  if (!agreed && !x) return Object.keys(lines).length ? { ...game, ...lines } : game;
  if (game.state === "pre") {
    const draw = leagueOf(game.league)?.draw ? (agreed ? c.draw : (x?.draw ?? null)) : null;
    return { ...game, ...lines, preHomeWin: agreed ? (c.homeWin as number) : (x as { homeWin: number }).homeWin, preDraw: draw ?? game.preDraw };
  }
  // During the game the exchange is read every minute and the books every ten: the exchange leads.
  return game.state === "in" ? { ...game, liveHomeWin: x ? x.homeWin : c.homeWin } : game;
}

export type Selection = { market: MarketKey; side: "home" | "away" | "draw" | "over" | "under" };
export type BookPrice = { book: string; title: string; price: number; point: number | null; link: string | null };

/**
 * Every book's price for one selection, best for the bettor first. Winner prices rank by payout.
 * Totals and spreads rank by the number first (a lower total is better for the over, more points
 * are better on a spread), then by payout, since books post different numbers.
 */
export function pricesFor(e: BookEvent, sel: Selection): BookPrice[] {
  const name = sel.side === "home" ? e.home : sel.side === "away" ? e.away : sel.side === "draw" ? "Draw" : sel.side === "over" ? "Over" : "Under";
  const rows = e.books.flatMap((b) => {
    const m = marketOf(b, sel.market);
    const o = m?.outcomes.find((x) => x.name === name);
    if (!m || !o) return [];
    if (sel.market !== "h2h" && o.point == null) return [];
    return [{ book: b.key, title: b.title, price: o.price, point: sel.market === "h2h" ? null : o.point, link: o.link ?? m.link ?? b.link }];
  });
  const pay = (r: BookPrice) => americanToDecimal(r.price);
  const better = sel.side === "over" ? -1 : 1;
  return rows.sort((a, b) => (sel.market === "h2h" ? 0 : better * ((b.point ?? 0) - (a.point ?? 0))) || pay(b) - pay(a) || a.title.localeCompare(b.title));
}

/** "+145", "−110". */
/** "+150", "−110"; a long parlay's "+960,322" gets its commas. */
export const american = (n: number) => `${n > 0 ? "+" : "−"}${Math.abs(Math.round(n)) >= 10_000 ? Math.abs(Math.round(n)).toLocaleString("en-US") : Math.abs(Math.round(n))}`;

// ---------------- the lines board and parlays ----------------

/** The books' fair chance of one selection at one number: each book's margin out, then the middle book. */
export function fairFor(e: BookEvent, sel: Selection, point: number | null): number | null {
  const name = sel.side === "home" ? e.home : sel.side === "away" ? e.away : sel.side === "draw" ? "Draw" : sel.side === "over" ? "Over" : "Under";
  const ps: number[] = [];
  for (const b of e.books) {
    const m = marketOf(b, sel.market);
    const o = m?.outcomes.find((x) => x.name === name);
    if (!m || !o || (sel.market !== "h2h" && o.point !== point)) continue;
    const imp = m.outcomes.map((x) => impliedOf(x.price) ?? 0);
    const sum = imp.reduce((a, c) => a + c, 0);
    if (sum > 0.98 && sum < 1.25) ps.push((impliedOf(o.price) ?? 0) / sum);
  }
  return median(ps);
}

export type BoardPick = {
  /** Stable within a board: "<event>:<market>:<side>". */
  id: string;
  group: "Winner" | "Total" | "Spread";
  label: string;
  point: number | null;
  /** Books offering exactly this selection at this number, best price first. */
  prices: BookPrice[];
  fair: number | null;
};
export type BoardEvent = { id: string; start: string; live: boolean; home: string; away: string; books: number; picks: BoardPick[] };

const signedPoint = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n)}`;

/** A game that started this long ago is over (overtime and extra innings included): it is never shown. */
export const OVER_AFTER = 5 * 3_600_000;

/** One sport's games laid out for the lines board: each side to win, the usual total, the usual spread. */
export function boardOf(events: BookEvent[], now = Date.now()): BoardEvent[] {
  return events
    .filter((e) => e.books.length > 0)
    .filter((e) => {
      const t = Date.parse(e.start);
      return !Number.isFinite(t) || t > now - OVER_AFTER;
    })
    .map((e) => {
      const started = Date.parse(e.start);
      const live = Number.isFinite(started) && started <= now;
      // During a game a price a few minutes old is a different game's price. Only books that changed
      // their prices in the last two minutes (the provider says when), and the exchange's quote read
      // just now, are compared. The exchange's price inside an old sportsbook read gets no pass:
      // otherwise last night's pre-game number shows as a live price.
      if (live) e = { ...e, books: e.books.filter((b) => (b.key === "kalshi" && !!e.exchange) || b.updated == null || now - b.updated < LIVE_FRESH) };
      const picks: BoardPick[] = [];
      const add = (group: BoardPick["group"], sel: Selection, label: string, point: number | null) => {
        const prices = pricesFor(e, sel).filter((p) => sel.market === "h2h" || p.point === point);
        // While a game is being played the books' prices in hand can be minutes old; the exchange is
        // read every minute, so its price is the fair one for who wins.
        const x = live && sel.market === "h2h" ? e.exchange : null;
        let fresh = x ? (sel.side === "home" ? x.homeWin : sel.side === "draw" ? x.draw : 1 - x.homeWin - (x.draw ?? 0)) : null;
        // The same goes for a total or a spread when the exchange quotes a ladder for the game.
        if (live && point != null && e.exchange) {
          if (sel.market === "totals") {
            const over = above(e.exchange.total, point);
            fresh = over == null ? null : sel.side === "over" ? over : 1 - over;
          } else if (sel.market === "spreads") {
            // The home side at handicap h covers when its margin ends above -h; the away side's point is -h.
            const home = above(e.exchange.margin, sel.side === "home" ? -point : point);
            fresh = home == null ? null : sel.side === "home" ? home : 1 - home;
          }
        }
        if (prices.length) picks.push({ id: `${e.id}:${sel.market}:${sel.side}`, group, label, point, prices, fair: fresh != null && fresh > 0 && fresh < 1 ? fresh : fairFor(e, sel, point) });
      };
      add("Winner", { market: "h2h", side: "away" }, e.away, null);
      add("Winner", { market: "h2h", side: "draw" }, "Draw", null);
      add("Winner", { market: "h2h", side: "home" }, e.home, null);
      const total = mode(e.books.flatMap((b) => marketOf(b, "totals")?.outcomes.find((o) => o.name === "Over")?.point ?? []));
      if (total != null) {
        add("Total", { market: "totals", side: "over" }, `Over ${total}`, total);
        add("Total", { market: "totals", side: "under" }, `Under ${total}`, total);
      }
      const spread = mode(e.books.flatMap((b) => marketOf(b, "spreads")?.outcomes.find((o) => o.name === e.home)?.point ?? []));
      if (spread != null) {
        add("Spread", { market: "spreads", side: "away" }, `${e.away} ${signedPoint(-spread)}`, -spread);
        add("Spread", { market: "spreads", side: "home" }, `${e.home} ${signedPoint(spread)}`, spread);
      }
      return { id: e.id, start: e.start, live, home: e.home, away: e.away, books: e.books.length, picks };
    })
    .filter((e) => e.picks.length > 0)
    .sort((a, b) => a.start.localeCompare(b.start));
}

export const decimalToAmerican = (d: number): number => (d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / Math.max(0.0001, d - 1)));

export type ParlayBook = { book: string; title: string; decimal: number; price: number; link: string | null };
export type Parlay = {
  /** Books that offer every leg, best payout first. */
  books: ParlayBook[];
  /** The fair chance all legs hit, treating them as independent. Null when a leg has no fair price. */
  fair: number | null;
  /** Two legs from one game: books price those together, so the combined price is an estimate. */
  sameGame: boolean;
  /** Return per 1 staked at the best book against the fair chance: 0.04 means 4% in the bettor's favour. */
  edge: number | null;
};

/** What a parlay of these picks pays at each book that has every leg, and how that compares with fair. */
export function parlayOf(legs: BoardPick[]): Parlay {
  // "<event>:<market>:<side>", and an exchange-only event's own id holds a colon.
  const events = legs.map((l) => l.id.split(":").slice(0, -2).join(":"));
  const sameGame = new Set(events).size < events.length;
  if (!legs.length) return { books: [], fair: null, sameGame, edge: null };
  const first = legs[0].prices;
  const books = first
    .flatMap((p) => {
      const each = legs.map((l) => l.prices.find((x) => x.book === p.book));
      if (each.some((x) => !x)) return [];
      const decimal = each.reduce((a, x) => a * americanToDecimal(x!.price), 1);
      return [{ book: p.book, title: p.title, decimal, price: decimalToAmerican(decimal), link: legs.length === 1 ? p.link : null }];
    })
    .sort((a, b) => b.decimal - a.decimal || a.title.localeCompare(b.title));
  const fair = legs.every((l) => l.fair != null) ? legs.reduce((a, l) => a * (l.fair as number), 1) : null;
  const edge = fair != null && books.length ? books[0].decimal * fair - 1 : null;
  return { books, fair, sameGame, edge };
}

// ---------------- value and price alerts ----------------

export type ValuePick = { event: BoardEvent; pick: BoardPick; /** Return per 1 staked above fair: 0.04 is 4%. */ edge: number };

/**
 * Selections where the best posted price beats the books' own fair chance: the pay-off from shopping
 * the line. Needs at least `minBooks` pricing it (so "fair" means something) and ignores gaps bigger
 * than `max`, which are nearly always one book's stale or mistaken price rather than a gift.
 */
export function valuePicks(board: BoardEvent[], opts: { min?: number; max?: number; minBooks?: number; take?: number } = {}): ValuePick[] {
  const { min = 0.02, max = 0.2, minBooks = 3, take = 6 } = opts;
  return board
    .flatMap((event) =>
      event.picks.flatMap((pick) => {
        if (pick.fair == null || pick.prices.length < minBooks) return [];
        const edge = americanToDecimal(pick.prices[0].price) * pick.fair - 1;
        return edge >= min && edge <= max ? [{ event, pick, edge }] : [];
      }),
    )
    .sort((a, b) => b.edge - a.edge)
    .slice(0, take);
}

/** The best posted price for a selection, when it is at least as good as `target` (American odds). */
export function alertHit(prices: BookPrice[], target: number): BookPrice | null {
  const best = prices[0];
  return best && americanToDecimal(best.price) >= americanToDecimal(target) - 1e-9 ? best : null;
}

/** A sensible American price to ask for: no "+50", nothing beyond 100 to 1. */
export const validTarget = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && Math.abs(n) >= 100 && Math.abs(n) <= 10_000;

/** The chance a quantity ends above x: read off a curve, straight line between quoted numbers. Null outside what is quoted. */
export function above(c: Curve | null | undefined, x: number): number | null {
  if (!c || c.length < 2 || x < c[0].x || x > c[c.length - 1].x) return null;
  const hit = c.find((pt) => pt.x === x);
  if (hit) return hit.p;
  const k = c.findIndex((pt) => pt.x > x);
  const [a, b] = [c[k - 1], c[k]];
  return a.p + ((b.p - a.p) * (x - a.x)) / (b.x - a.x);
}
