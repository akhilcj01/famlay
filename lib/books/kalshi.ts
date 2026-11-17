import { VIDEO_GAME, type Game } from "../sports/game";
import { KALSHI_CATALOGUE } from "./kalshi-series";
import { SPORT_KEYS, above, type Book, type BookEvent, type Curve } from "./odds";

/**
 * Kalshi, a federally regulated exchange, publishes its prices for anyone to read, free and with no
 * key. Every game it lists is two or three yes/no contracts ("Chicago wins", "Tie"), each with a
 * price to buy and a price to sell. This is the pure half: which of its series covers a league,
 * reading its events, finding the one that is a given game, and turning it into a "book" the rest
 * of the app already understands. Because it costs nothing to read, it is refreshed far more often
 * than the paid odds, which makes it the live price a bet follows.
 */

/** Our league -> Kalshi's series of game-winner contracts. Checked against its series list on 2026-11-16. */
const SERIES: Record<string, string> = {
  "basketball/nba": "KXNBAGAME",
  "basketball/wnba": "KXWNBAGAME",
  "basketball/mens-college-basketball": "KXNCAAMBGAME",
  "basketball/womens-college-basketball": "KXNCAAWBGAME",
  "football/nfl": "KXNFLGAME",
  "football/college-football": "KXNCAAFGAME",
  "hockey/nhl": "KXNHLGAME",
  "baseball/mlb": "KXMLBGAME",
  "soccer/eng.1": "KXEPLGAME",
  "soccer/esp.1": "KXLALIGAGAME",
  "soccer/ger.1": "KXBUNDESLIGAGAME",
  "soccer/ita.1": "KXSERIEAGAME",
  "soccer/fra.1": "KXLIGUE1GAME",
  "soccer/usa.1": "KXMLSGAME",
  "soccer/mex.1": "KXLIGAMXGAME",
  "soccer/uefa.champions": "KXUCLGAME",
};
/** Sports known only from the odds provider ("books/<key>"), by the start of its sport key. */
const BOOK_SERIES: [RegExp, string][] = [
  [/^tennis_atp/, "KXATPMATCH"],
  [/^tennis_wta/, "KXWTAMATCH"],
  [/^mma_/, "KXUFCFIGHT"],
  [/^boxing_/, "KXBOXINGFIGHT"],
  [/^soccer_uefa_nations_league/, "KXUEFANLGAME"],
  [/^soccer_uefa_champs_league_women/, "KXUCLWGAME"],
  [/^soccer_efl_champ/, "KXEFLCHAMPIONSHIPGAME"],
  [/^cricket_test_match/, "KXCRICKETTESTMATCH"],
  [/^cricket_ipl/, "KXIPLGAME"],
];

export function kalshiSeries(league: string): string | null {
  if (SERIES[league]) return SERIES[league];
  const key = /^books\/([a-z0-9_]+)$/.exec(league)?.[1];
  if (!key) return null;
  // A league the scores feed covers, reached by the odds provider's key for it ("basketball_nba").
  const covered = Object.entries(SPORT_KEYS).find(([, k]) => k === key)?.[0];
  return (covered && SERIES[covered]) || (BOOK_SERIES.find(([re]) => re.test(key))?.[1] ?? null);
}

export type KalshiSide = { name: string; bid: number; ask: number; /** Set once the contract is decided. */ won?: boolean };
export type KalshiEvent = {
  ticker: string;
  series: string;
  title: string;
  /** The day in the ticker ("26NOV16"), as YYYY-MM-DD. */
  day: string | null;
  /** When it starts, when Kalshi says (ISO). */
  start: string | null;
  /** Every contract is decided: the sides carry `won`. */
  decided: boolean;
  sides: KalshiSide[];
};

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x.trim() : "");
const price = (x: unknown): number | null => {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
};
const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

/**
 * Kalshi's events, from its list for a series or its page for one event. Contracts that are neither
 * trading nor decided are dropped, and an event needs two or three sides.
 */
export function parseKalshi(json: unknown): KalshiEvent[] {
  const root = obj(json);
  // Start times ride alongside the events, keyed by the events they belong to.
  const starts = new Map<string, string>();
  for (const m of arr(root.milestones).map(obj)) {
    const at = str(m.start_date);
    if (Number.isFinite(Date.parse(at))) for (const t of arr(m.primary_event_tickers)) if (typeof t === "string" && !starts.has(t)) starts.set(t, at);
  }
  const list = arr(root.events).length ? arr(root.events) : root.event ? [{ ...obj(root.event), markets: arr(obj(root.event).markets).length ? obj(root.event).markets : root.markets }] : [];
  return list.flatMap((e) => {
    const ev = obj(e);
    const ticker = str(ev.event_ticker);
    if (!/^[A-Z0-9.-]{6,80}$/.test(ticker)) return [];
    const sides = arr(ev.markets).flatMap((m): KalshiSide[] => {
      const mk = obj(m);
      const name = str(mk.yes_sub_title);
      const status = str(mk.status);
      const result = str(mk.result);
      if (!name) return [];
      if (/^(finalized|settled|determined)$/.test(status) && /^(yes|no)$/.test(result)) return [{ name, bid: 0, ask: 0, won: result === "yes" }];
      const bid = price(mk.yes_bid_dollars);
      const ask = price(mk.yes_ask_dollars);
      if (bid == null || ask == null || status !== "active" || ask < bid) return [];
      return [{ name, bid, ask }];
    });
    if (sides.length < 2 || sides.length > 3) return [];
    const decided = sides.every((x) => x.won != null);
    // Half decided, half trading is not a state to act on.
    if (!decided && sides.some((x) => x.won != null)) return [];
    const d = /-(\d{2})([A-Z]{3})(\d{2})/.exec(ticker);
    const month = d ? MONTHS.indexOf(d[2]) : -1;
    const day = d && month >= 0 ? `20${d[1]}-${String(month + 1).padStart(2, "0")}-${d[3]}` : null;
    return [{ ticker, series: str(ev.series_ticker), title: str(ev.title), day, start: starts.get(ticker) ?? null, decided, sides }];
  });
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(state|saint)\b/g, "st")
    .trim();

/**
 * Kalshi names a side by place: "Chicago", "Los Angeles C" (the Chargers or the Clippers), "Ohio St.",
 * or a person's name. It is this team when it is the team's name or place, or the place plus the
 * first letter of the nickname.
 */
function isTeam(side: string, t: Game["home"]): boolean {
  const s = plain(side);
  if (s.length < 3) return false;
  const names = [t.name, t.short, t.location, `${t.location} ${t.mascot}`].map(plain).filter((n) => n.length >= 3);
  if (names.includes(s)) return true;
  const loc = plain(t.location);
  const initial = plain(t.mascot).charAt(0);
  if (loc && initial && s === `${loc} ${initial}`) return true;
  // A person by surname ("Medvedev"), or a longer official name that contains the short one.
  const full = plain(t.name);
  // The place alone, or the place and an initial, at the front of the full name: "Chicago" for the
  // "Chicago Bulls", "Los Angeles C" for the "Los Angeles Chargers" (never the Rams).
  if (s.length >= 4 && full.startsWith(s) && full.length > s.length && (full[s.length] === " " || /\s[a-z]$/.test(s))) return true;
  return (full.length >= 5 && (full.endsWith(` ${s}`) || s.endsWith(` ${full}`))) || (plain(t.mascot).length >= 4 && plain(t.mascot) === s);
}

const isTie = (name: string) => /^(tie|draw)$/i.test(name.trim());

/** A probability as an American price, the way the rest of the app shows prices. */
const whole = (x: number) => Math.round(Number(x.toFixed(6)));
const toAmerican = (p: number): number => (p >= 0.5 ? -whole((p / (1 - p)) * 100) : whole(((1 - p) / p) * 100));
/** Buy and sell prices further apart than this mean nobody is really making a market. */
const MAX_SPREAD = 0.15;

export type KalshiQuote = {
  event: KalshiEvent;
  /** Fair chances from the middle of each buy and sell price, scaled to add to 1. */
  home: number;
  away: number;
  draw: number | null;
  book: Book;
};

/**
 * The Kalshi event that is this game, as a book. Both sides have to match a team and the day has to
 * be the game's day (give or take one, for time zones). `names` are the labels the other books use
 * for the two teams, so the result lines up with theirs.
 */
export function kalshiQuote(game: Game, events: KalshiEvent[], names: { home: string; away: string } = { home: game.home.name, away: game.away.name }): KalshiQuote | null {
  const start = Date.parse(game.start);
  for (const e of events) {
    if (e.decided) continue;
    const real = e.sides.filter((s) => !isTie(s.name));
    if (real.length !== 2) continue;
    const h = real.find((s) => isTeam(s.name, game.home));
    const a = real.find((s) => s !== h && isTeam(s.name, game.away));
    if (!h || !a) continue;
    // The ticker's day is the tournament's first day for tennis, darts and the like: go by the
    // start time when Kalshi gives one.
    const at = e.start ? Date.parse(e.start) : e.day ? Date.parse(`${e.day}T12:00:00Z`) : NaN;
    if (Number.isFinite(at) && Number.isFinite(start) && Math.abs(at - start) > 40 * 3_600_000) continue;
    const tie = e.sides.find((s) => isTie(s.name)) ?? null;
    if (e.sides.some((s) => s.ask - s.bid > MAX_SPREAD)) continue;
    const mid = (s: KalshiSide) => (s.bid + s.ask) / 2;
    const sum = mid(h) + mid(a) + (tie ? mid(tie) : 0);
    // Mids far from adding to 1 mean a side nobody is quoting: not a price.
    if (!(sum > 0.9 && sum < 1.1)) continue;
    const outcomes = [
      { side: h, name: names.home },
      { side: a, name: names.away },
      ...(tie ? [{ side: tie, name: "Draw" }] : []),
    ]
      // The price to buy is the ask; a contract nobody will sell under a dollar has no price.
      .filter((o) => o.side.ask > 0.005 && o.side.ask < 0.995)
      .map((o) => ({ name: o.name, price: toAmerican(o.side.ask), point: null, link: null }));
    const link = /^[A-Z0-9]+$/.test(e.series) ? `https://kalshi.com/markets/${e.series.toLowerCase()}/game/${e.ticker.toLowerCase()}` : null;
    const book: Book = { key: "kalshi", title: "Kalshi", link, markets: outcomes.length >= 2 ? [{ key: "h2h", outcomes, link: null }] : [] };
    return { event: e, home: mid(h) / sum, away: mid(a) / sum, draw: tie ? mid(tie) / sum : null, book };
  }
  return null;
}

/** The number most of the other books post for a market side, or null. */
function usual(e: BookEvent | null, market: "totals" | "spreads", name: string): number | null {
  const n = new Map<number, number>();
  for (const b of e?.books ?? []) {
    const p = b.key === "kalshi" ? null : b.markets.find((m) => m.key === market)?.outcomes.find((o) => o.name === name)?.point;
    if (p != null) n.set(p, (n.get(p) ?? 0) + 1);
  }
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? null;
}

/**
 * The other books' event with Kalshi's fresh quote in place of whatever older Kalshi price it
 * carried. With the ladders, Kalshi also gets a total and a spread price at the number the other
 * books post (or its own coin-flip number when there are no other books), and the curves ride along.
 */
export function withKalshi(game: Game, e: BookEvent | null, q: KalshiQuote | null, curves: { total: Curve | null; margin: Curve | null } = { total: null, margin: null }): BookEvent | null {
  if (!q) return e;
  const old = e?.books.find((b) => b.key === "kalshi");
  const base = e ?? { id: `kalshi:${q.event.ticker}`, start: game.start, home: game.home.name, away: game.away.name, books: [] };
  const priced = (p: number) => p > 0.005 && p < 0.995;
  const markets = [...q.book.markets];
  // A rung is "above x" (yes) at its ask; the other side costs one minus its bid.
  const totalAt = usual(e, "totals", "Over") ?? [...(curves.total ?? [])].sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5))[0]?.x ?? null;
  const t = curves.total?.find((r) => r.x === totalAt);
  if (t && priced(t.ask) && priced(1 - t.bid)) markets.push({ key: "totals", link: null, outcomes: [{ name: "Over", price: toAmerican(t.ask), point: t.x, link: null }, { name: "Under", price: toAmerican(1 - t.bid), point: t.x, link: null }] });
  // The home side at handicap h covers when its margin ends above -h.
  const homeAt = usual(e, "spreads", base.home) ?? (() => { const m = [...(curves.margin ?? [])].sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5))[0]; return m ? -m.x : null; })();
  const s = homeAt == null ? undefined : curves.margin?.find((r) => r.x === -homeAt);
  if (s && homeAt != null && priced(s.ask) && priced(1 - s.bid)) markets.push({ key: "spreads", link: null, outcomes: [{ name: base.home, price: toAmerican(s.ask), point: homeAt, link: null }, { name: base.away, price: toAmerican(1 - s.bid), point: -homeAt, link: null }] });
  // Keep the provider's link when it has one: it is known to open the right market.
  const book = markets.length ? [{ ...q.book, markets, link: old?.link ?? q.book.link }] : [];
  return { ...base, books: [...base.books.filter((b) => b.key !== "kalshi"), ...book], exchange: { homeWin: q.home, draw: q.draw, total: curves.total, margin: curves.margin } };
}

// ---------------- sports only Kalshi lists ----------------

/** Sports where two named people meet: known by surname. */
const PEOPLE = /^(Tennis|MMA|Boxing|Table Tennis|Darts|Chess|Golf|Squash|Wrestling)$/;
export type KalshiSeries = { ticker: string; title: string; sport: string };
const CATALOGUE: KalshiSeries[] = KALSHI_CATALOGUE.map(([ticker, title, sport]) => ({ ticker, title, sport }));
const BY_TICKER = new Map(CATALOGUE.map((c) => [c.ticker, c]));
export const kalshiSeriesInfo = (ticker: string): KalshiSeries | null => BY_TICKER.get(ticker.toUpperCase()) ?? null;

/** Words that point at a kind of sport, by Kalshi's sport tag. */
const CUES: [string, RegExp][] = [
  ["Tennis", /\b(tennis|atp|wta|wimbledon|roland garros|grand slam|straight sets)\b/],
  ["MMA", /\b(ufc|mma|octagon|submission|fight night|cage|fights?|knock(?:s|ed)? out|knockout|tko)\b/],
  ["Boxing", /\b(boxing|boxer|bout|title fight|heavyweight|fights?|knock(?:s|ed)? out|knockout|tko)\b/],
  ["Cricket", /\b(cricket|ipl|t20|odi|test match|big bash|wickets?)\b/],
  ["Rugby", /\b(rugby|six nations|nrl|super rugby)\b/],
  ["Esports", /\b(esports?|league of legends|lol|dota|cs2|counter strike|valorant|overwatch|rocket league|call of duty|cod|rainbow six|mobile legends)\b/],
  ["Table Tennis", /\b(table tennis|ittf)\b/],
  ["Darts", /\bdarts?\b/],
  ["Lacrosse", /\b(lacrosse|pll|nll)\b/],
  ["Golf", /\b(tgl|ryder cup|presidents cup)\b/],
  ["Chess", /\bchess\b/],
  ["Volleyball", /\bvolleyball\b/],
  ["Hockey", /\b(hockey|ahl|khl|shl|liiga)\b/],
  ["Baseball", /\b(baseball|kbo|npb)\b/],
  ["Football", /\b(fcs|division iii|d3 football)\b/],
];
/** With no sport named, a one-on-one bet is checked against the main tours. */
const DEFAULTS = ["KXATPMATCH", "KXWTAMATCH", "KXUFCFIGHT", "KXBOXINGFIGHT"];
const MAX_SERIES = 8;
const COVERED = new Set(Object.values(SERIES));

/**
 * Which Kalshi series to look in for some words: a competition named outright ("Eredivisie",
 * "Rocket League", "Six Nations"), then every series of a sport the words point at. Soccer and
 * basketball have a hundred-odd series each, so those need the competition named. Leagues the scores
 * feed covers are left to it.
 */
export function kalshiSeriesFor(said: string): KalshiSeries[] {
  if (!said.trim()) return [];
  const text = plain(said);
  const open = CATALOGUE.filter((c) => !COVERED.has(c.ticker));
  const GENERIC = /\b(game|games|match|fight|winner|men s|women s|mens|womens|uefa|fifa|ncaa|pro|professional)\b/g;
  const SPORTS = /\b(rugby|cricket|tennis|golf|darts|soccer|football|basketball|baseball|hockey|lacrosse|volleyball|chess)\b/g;
  const titled = (c: KalshiSeries) => {
    // "Six Nations Rugby Match" is named by "six nations", "Rocket League Game" by "rocket league".
    const full = plain(c.title.split(" - ")[0]).replace(GENERIC, " ").replace(/\s+/g, " ").trim();
    const bare = full.replace(SPORTS, " ").replace(/\s+/g, " ").trim();
    return [full, bare].some((t) => t.length >= 5 && new RegExp(`(?<![a-z0-9])${t}(?![a-z0-9])`).test(text));
  };
  // A console game ("FIFA", "2K") is two friends on a couch, unless a competition is named outright.
  const named = open.filter(titled);
  if (VIDEO_GAME.test(said) && !named.length) return [];
  const cued = CUES.filter(([, re]) => re.test(text)).map(([sport]) => sport);
  const bySport = open.filter((c) => cued.includes(c.sport) && !named.includes(c));
  const list = [...named, ...bySport];
  return (list.length ? list : open.filter((c) => DEFAULTS.includes(c.ticker))).slice(0, MAX_SERIES);
}

/** The league path a bet stores for a Kalshi series, and back. */
export const kalshiLeague = (series: string) => `kalshi/${series.toLowerCase()}`;

/** One Kalshi event as a game the rest of the app understands: no score, the line follows its prices. */
export function kalshiGameOf(e: KalshiEvent, now = Date.now()): Game | null {
  const info = kalshiSeriesInfo(e.series);
  const real = e.sides.filter((s) => !isTie(s.name));
  if (!info || real.length !== 2 || e.decided) return null;
  const tie = e.sides.find((s) => isTie(s.name)) ?? null;
  const mid = (s: KalshiSide) => (s.bid + s.ask) / 2;
  const sum = mid(real[0]) + mid(real[1]) + (tie ? mid(tie) : 0);
  const quoted = sum > 0.9 && sum < 1.1 && !e.sides.some((s) => s.ask - s.bid > MAX_SPREAD);
  const people = PEOPLE.test(info.sport);
  const side = (name: string) => {
    const last = people ? (name.trim().split(/\s+/).pop() ?? "") : "";
    return { name, short: name, mascot: last.length >= 3 && last !== name ? last : "", location: "", abbr: "", score: 0 };
  };
  const start = e.start ?? (e.day ? `${e.day}T23:59:00Z` : "");
  const t = Date.parse(start);
  const live = e.start != null && Number.isFinite(t) && t <= now;
  const when = e.start && Number.isFinite(t) ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(t)) : (e.day ?? "");
  const home = quoted ? mid(real[0]) / sum : null;
  return {
    league: kalshiLeague(e.series),
    id: e.ticker.toLowerCase(),
    state: live ? "in" : "pre",
    start,
    detail: live ? "Live" : when,
    period: 0,
    clock: "",
    home: side(real[0].name),
    away: side(real[1].name),
    preHomeWin: home,
    preDraw: quoted && tie ? mid(tie) / sum : null,
    total: null,
    spreadHome: null,
    liveHomeWin: live ? home : null,
    noScore: true,
  };
}

/** A decided event's outcome from the first listed side's view, or null when it is not decided cleanly. */
export function kalshiOutcome(e: KalshiEvent): { winner: string | null; draw: boolean } | null {
  if (!e.decided) return null;
  const winners = e.sides.filter((s) => s.won);
  if (winners.length !== 1) return null;
  return isTie(winners[0].name) ? { winner: null, draw: true } : { winner: winners[0].name, draw: false };
}

/** Is this Kalshi side the person or team a bet's line calls `label`? */
export function sameSide(side: string, label: string): boolean {
  const a = plain(side);
  const b = plain(label);
  if (!a || !b) return false;
  return a === b || (a.length >= 4 && (b.endsWith(` ${a}`) || b.startsWith(`${a} `))) || (b.length >= 4 && (a.endsWith(` ${b}`) || a.startsWith(`${b} `)));
}

// ---------------- spreads and totals: the ladders ----------------

/**
 * For the big leagues Kalshi lists a ladder for each game: "over 213.5", "over 215.5", ... and
 * "Cleveland wins by over 4.5", "by over 6.5", ..., each a yes/no contract with a price. Read
 * together they are the market's whole view of the total and of the winning margin, so any number
 * someone asks for ("over 220", "by 10 or more") has a live price, not an estimate.
 */
const LADDERS: Record<string, { spread: string; total: string }> = {
  "basketball/nba": { spread: "KXNBASPREAD", total: "KXNBATOTAL" },
  "basketball/wnba": { spread: "KXWNBASPREAD", total: "KXWNBATOTAL" },
  "basketball/mens-college-basketball": { spread: "KXNCAAMBSPREAD", total: "KXNCAAMBTOTAL" },
  "football/nfl": { spread: "KXNFLSPREAD", total: "KXNFLTOTAL" },
  "football/college-football": { spread: "KXNCAAFSPREAD", total: "KXNCAAFTOTAL" },
  "hockey/nhl": { spread: "KXNHLSPREAD", total: "KXNHLTOTAL" },
  "baseball/mlb": { spread: "KXMLBSPREAD", total: "KXMLBTOTAL" },
  "soccer/eng.1": { spread: "KXEPLSPREAD", total: "KXEPLTOTAL" },
};
export function kalshiLadderSeries(league: string): { spread: string; total: string } | null {
  if (LADDERS[league]) return LADDERS[league];
  const key = /^books\/([a-z0-9_]+)$/.exec(league)?.[1];
  const covered = key ? Object.entries(SPORT_KEYS).find(([, k]) => k === key)?.[0] : null;
  return (covered && LADDERS[covered]) || null;
}

export type Rung = { /** The side a spread rung is about; null on a total. */ team: string | null; strike: number; bid: number; ask: number };
export type Ladder = { ticker: string; rungs: Rung[] };

/** One ladder series' events. A rung needs a strike, a two-sided price and to be trading. */
export function parseLadders(json: unknown): Ladder[] {
  return arr(obj(json).events).flatMap((e) => {
    const ev = obj(e);
    const ticker = str(ev.event_ticker);
    if (!/^[A-Z0-9.-]{6,80}$/.test(ticker)) return [];
    const rungs = arr(ev.markets).flatMap((m): Rung[] => {
      const mk = obj(m);
      const strike = typeof mk.floor_strike === "number" && Number.isFinite(mk.floor_strike) ? mk.floor_strike : null;
      const bid = price(mk.yes_bid_dollars);
      const ask = price(mk.yes_ask_dollars);
      if (strike == null || bid == null || ask == null || str(mk.status) !== "active" || ask < bid || str(mk.strike_type) !== "greater") return [];
      const by = /^(.+?)\s+wins?\s+by\s+over\b/i.exec(str(mk.yes_sub_title));
      return [{ team: by ? by[1].trim() : null, strike, bid, ask }];
    });
    return rungs.length >= 3 ? [{ ticker, rungs }] : [];
  });
}

/** Everything after the series in a ticker: the same game carries the same tail in every series. */
export const tickerTail = (ticker: string) => ticker.slice(ticker.indexOf("-") + 1);

/** Rungs as a curve. Wide quotes are dropped, and the chance may only fall as x rises. */
function curveOf(rungs: { strike: number; bid: number; ask: number }[]): Curve {
  const pts = rungs
    .filter((r) => r.ask - r.bid <= MAX_SPREAD)
    .map((r) => ({ x: r.strike, p: (r.bid + r.ask) / 2, bid: r.bid, ask: r.ask }))
    .sort((a, b) => a.x - b.x);
  const out: Curve = [];
  for (const pt of pts) if (!out.length || (pt.x > out[out.length - 1].x && pt.p <= out[out.length - 1].p + 0.02)) out.push({ ...pt, p: out.length ? Math.min(pt.p, out[out.length - 1].p) : pt.p });
  return out;
}

export const totalCurve = (l: Ladder): Curve => curveOf(l.rungs.filter((r) => r.team == null));

/**
 * The winning margin from the home side's view: the chance the home side wins by more than x, for
 * positive and negative x. "Away wins by over 4.5" at 30% is "home margin above -4.5" at 70%.
 */
export function marginCurve(l: Ladder, isHome: (team: string) => boolean, isAway: (team: string) => boolean): Curve {
  const home = l.rungs.filter((r) => r.team && isHome(r.team));
  const away = l.rungs.filter((r) => r.team && isAway(r.team) && !isHome(r.team));
  return curveOf([...home, ...away.map((r) => ({ strike: -r.strike, bid: 1 - r.ask, ask: 1 - r.bid }))]);
}

export { above };

/** The number the market treats as a coin flip: the quoted x whose chance is nearest a half. */
export function evenLine(c: Curve | null | undefined): { x: number; p: number } | null {
  if (!c || c.length < 2) return null;
  const best = [...c].sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5))[0];
  return Math.abs(best.p - 0.5) <= 0.2 ? { x: best.x, p: best.p } : null;
}

/** The ladders for one game: found by the game's ticker tail. */
export function curvesFor(game: Game, q: KalshiQuote, spreads: Ladder[], totals: Ladder[]): { total: Curve | null; margin: Curve | null } {
  const tail = tickerTail(q.event.ticker);
  const t = totals.find((l) => tickerTail(l.ticker) === tail);
  const s = spreads.find((l) => tickerTail(l.ticker) === tail);
  const total = t ? totalCurve(t) : [];
  const margin = s ? marginCurve(s, (n) => isTeam(n, game.home), (n) => isTeam(n, game.away)) : [];
  return { total: total.length >= 2 ? total : null, margin: margin.length >= 2 ? margin : null };
}
