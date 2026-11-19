import "server-only";
import { prisma } from "../db";
import { bookKeyOf, kalshiKeyOf, type Game } from "../sports/game";
import { SPORT_KEYS, matchEvent, parseOdds, withBooks, type BookEvent } from "./odds";
import { curvesFor, kalshiGameOf, kalshiLadderSeries, kalshiOutcome, kalshiQuote, kalshiSeries, kalshiSeriesFor, kalshiSeriesInfo, parseKalshi, parseLadders, sameSide, withKalshi, type KalshiEvent, type KalshiQuote } from "./kalshi";
import { gameOf, parseSports, sportsFor, type BookSport } from "./sports";
import { PROP_MARKETS, parsePropEvent, type PropEvent } from "./prop-edges";

/**
 * Sportsbook prices, the network half. One paid request returns every game of a sport across all
 * books, so each answer is kept in the database (BookOdds) and shared by every viewer and every
 * server instance until it is old. Odds requests cost credits (markets x regions); the sport list
 * and the schedules are free. Three things keep the bill bounded: the shared cache, a stop when the
 * provider says the credits are nearly gone, and a pause after any refusal. Without ODDS_API_KEY
 * nothing here runs and the app prices real games from the scores feed alone.
 *
 * Only a sport key is sent to the provider: nothing about the user or the bet.
 */
const BASE = "https://api.the-odds-api.com/v4/sports";
const TIMEOUT = 4_000;
const BACKOFF = 10 * 60_000;
/** Stop buying odds when fewer credits than this remain, so the month never runs dry mid-game. */
const RESERVE = 20;
const SPORTS_TTL = 12 * 3_600_000;
const SCHEDULE_TTL = 30 * 60_000;

const key = () => (process.env.SCORES_FEED === "off" ? "" : (process.env.ODDS_API_KEY ?? "").trim());
const oddsTtl = () => Math.max(30, Number(process.env.ODDS_API_TTL_SECONDS) || 600) * 1000;
/** us = the big books, us2 = more books, us_ex = exchanges (Kalshi, Polymarket, Novig, ProphetX). */
const regions = () => (process.env.ODDS_API_REGIONS ?? "us,us_ex").replace(/[^a-z0-9_,]/g, "") || "us";

export const booksOn = () => !!key();
/** Any price source at all: the paid books or the free exchange. */
export const pricesOn = () => booksOn() || kalshiOn();

/**
 * One provider answer, from the shared cache or a fresh request. `paid` requests also stop when the
 * credits run low. A failed request falls back to the last answer, however old. Never throws.
 */
async function cached(id: string, path: string, ttl: number, paid: boolean | "props", now: number): Promise<string | null> {
  const k = key();
  if (!k) return null;
  return read(id, `${BASE}${path}${path.includes("?") ? "&" : "?"}apiKey=${encodeURIComponent(k)}`, ttl, paid, now);
}

/**
 * Whether a paid odds read may be made now. Two stops, both across every sport: the provider's count
 * of credits left (from the most recent paid read, whichever sport it was for) and a daily number of
 * reads, so no one person opening sport after sport can spend the month. ODDS_DAILY_READS sets it.
 */
async function mayBuy(now: number, budget: "lines" | "props" = "lines"): Promise<boolean> {
  const last = await prisma.bookOdds.findFirst({ where: { remaining: { not: null } }, orderBy: { fetchedAt: "desc" }, select: { remaining: true } });
  if (last?.remaining != null && last.remaining < RESERVE) return false;
  // Player lines are bought one game at a time, so they have their own count: a slate is one read a game.
  const cap = budget === "props" ? Math.max(0, Math.floor(Number(process.env.ODDS_PROP_READS) || 24)) : Math.max(0, Math.floor(Number(process.env.ODDS_DAILY_READS) || 8));
  const key = budget === "props" ? "odds:props:day" : "odds:paid:day";
  const mine = await prisma.rateHit.create({ data: { key }, select: { id: true } });
  const used = await prisma.rateHit.count({ where: { key, createdAt: { gte: new Date(now - 86_400_000) } } });
  if (used <= cap) return true;
  await prisma.rateHit.delete({ where: { id: mine.id } }).catch(() => {});
  console.info("[books] daily paid-read budget reached; serving what is in hand");
  return false;
}

/** Pauses are kept per host, so one provider refusing does not silence the other. */
const paused = new Map<string, number>();

async function read(id: string, url: string, ttl: number, paid: boolean | "props", now: number): Promise<string | null> {
  const host = new URL(url).host;
  try {
    const row = await prisma.bookOdds.findUnique({ where: { sport: id } });
    const old = row?.payload ?? null;
    if (row && now - row.fetchedAt.getTime() < ttl) return old;
    if (now - (paused.get(host) ?? 0) < BACKOFF) return old;
    if (paid && !(await mayBuy(now, paid === "props" ? "props" : "lines"))) return old;
    const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), cache: "no-store", headers: { accept: "application/json" } });
    if (!r.ok) {
      // 401 bad key, 422 bad request, 429 out of credits or too fast: leave it alone for a while.
      if (r.status === 401 || r.status === 403 || r.status === 429) paused.set(host, now);
      console.warn(`[books] ${host} answered ${r.status} for ${id}`);
      return old;
    }
    const payload = await r.text();
    const left = Number(r.headers.get("x-requests-remaining"));
    const data = { fetchedAt: new Date(now), remaining: Number.isFinite(left) ? Math.floor(left) : null, payload };
    await prisma.bookOdds.upsert({ where: { sport: id }, create: { sport: id, ...data }, update: data });
    return payload;
  } catch (e) {
    console.warn("[books] odds lookup failed:", e instanceof Error ? e.message : e);
    return null;
  }
}

const json = (payload: string | null): unknown => {
  try {
    return payload ? JSON.parse(payload) : null;
  } catch {
    return null;
  }
};

/** The provider's key for a league: one the scores feed covers, or a sportsbook-only "books/<key>". */
export const sportKeyOf = (league: string): string | null => SPORT_KEYS[league] ?? bookKeyOf(league);

/** Every priced game of one league across the books. Costs credits when the cache is old. */
export async function bookEvents(league: string, now = Date.now()): Promise<BookEvent[]> {
  const sport = sportKeyOf(league);
  if (!sport) return [];
  return parseOdds(json(await cached(sport, `/${sport}/odds?regions=${regions()}&markets=h2h,spreads,totals&oddsFormat=american&includeLinks=true`, oddsTtl(), true, now)));
}

/** How long one game's player lines are kept before they are bought again. */
const PROP_TTL = () => Math.max(10, Number(process.env.ODDS_PROP_TTL_MINUTES) || 45) * 60_000;
/** Regions for player lines: the big books, the pick'em apps, and eu for Pinnacle's sharp number. */
const PROP_REGIONS = "us,us_dfs,eu";

/**
 * Every book's player lines for the games starting in the next `hours` that have not started, one
 * paid read a game (markets x regions credits), kept PROP_TTL and capped by the props budget. The
 * schedule is free. Never throws.
 */
export async function propEvents(league: string, now = Date.now(), hours = 20): Promise<PropEvent[]> {
  const sport = SPORT_KEYS[league];
  const markets = PROP_MARKETS[league];
  if (!sport || !markets) return [];
  const list = arr(json(await cached(`events:${sport}`, `/${sport}/events`, SCHEDULE_TTL, false, now)));
  const soon = list
    .map((x) => x as { id?: string; commence_time?: string })
    .filter((x) => x.id && x.commence_time && Date.parse(x.commence_time) > now && Date.parse(x.commence_time) - now < hours * 3_600_000)
    .slice(0, 15);
  const out: PropEvent[] = [];
  for (const x of soon) {
    const raw = await cached(`props:${x.id}`, `/${sport}/events/${x.id}/odds?regions=${PROP_REGIONS}&markets=${Object.keys(markets).join(",")}&oddsFormat=american&includeLinks=true`, PROP_TTL(), "props", now);
    const e = parsePropEvent(json(raw), league);
    if (e?.quotes.length) out.push(e);
  }
  return out;
}

/** When a game's player lines were last bought, the oldest of the slate's, for "prices as of". */
export async function propEventsAt(events: PropEvent[]): Promise<Date | null> {
  if (!events.length) return null;
  const rows = await prisma.bookOdds.findMany({ where: { sport: { in: events.map((e) => `props:${e.id}`) } }, select: { fetchedAt: true } }).catch(() => []);
  return rows.length ? new Date(Math.min(...rows.map((r) => r.fetchedAt.getTime()))) : null;
}

const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);

/** A sportsbook read older than this is not shown as the board: the free exchange's prices are read instead. */
export const BOARD_STALE = 2 * 3_600_000;

/**
 * One sport's board for the Lines tab: every book while the last read is recent (buying a fresh one
 * when the budget allows), otherwise the free exchange's prices read now, so a board is never a day
 * old. `full` is false when only the exchange's prices are shown; `at` is when the books were read.
 */
export async function sportBoard(sportKey: string, now = Date.now()): Promise<{ events: BookEvent[]; at: Date | null; full: boolean }> {
  const league = `books/${sportKey}`;
  const paid = await bookEvents(league, now);
  const at = await bookOddsAt(league);
  const upcoming = paid.some((e) => Date.parse(e.start) > now);
  if (at && now - at.getTime() < BOARD_STALE && (upcoming || paid.length)) return { events: paid, at, full: true };
  const path = Object.entries(SPORT_KEYS).find(([, k]) => k === sportKey)?.[0];
  if (path) {
    const free = await freeEvents(path, now).catch(() => ({ events: [] as BookEvent[], full: false }));
    if (free.events.length) return { events: free.events, at: free.full ? at : null, full: free.full };
  }
  // No exchange listing for this sport: the old read, with anything finished or stale dropped by the board.
  return { events: paid, at, full: true };
}

/** When the odds for a league were last read, for "prices as of". */
export async function bookOddsAt(league: string): Promise<Date | null> {
  const sport = sportKeyOf(league);
  if (!sport) return null;
  return (await prisma.bookOdds.findUnique({ where: { sport }, select: { fetchedAt: true } }).catch(() => null))?.fetchedAt ?? null;
}

// ---------------- the free exchange ----------------

const KALSHI = "https://api.elections.kalshi.com/trade-api/v2";
/** Free to read, so it is read often: this is what makes a live line move every few seconds. */
const KALSHI_TTL = 10_000;
const kalshiOn = () => process.env.SCORES_FEED !== "off" && process.env.KALSHI_FEED !== "off";

/** Kalshi's open games for the series that covers a league. No key, no credits. Never throws. */
async function kalshiEvents(league: string, now: number) {
  const series = kalshiSeries(league);
  return series ? kalshiOpen(series, now) : [];
}

/** One series' open events, with start times. */
async function kalshiOpen(series: string, now: number): Promise<KalshiEvent[]> {
  if (!kalshiOn() || !/^KX[A-Z0-9]{2,44}$/.test(series)) return [];
  return parseKalshi(json(await read(`kalshi:${series}`, `${KALSHI}/events?series_ticker=${series}&status=open&with_nested_markets=true&with_milestones=true&limit=200`, KALSHI_TTL, false, now)));
}

/**
 * Games the words could be about in sports only Kalshi lists (esports, darts, table tennis, more
 * leagues), or any sport at all when no sportsbook key is set. Free to ask; one series at a time.
 */
export async function kalshiGamesFor(said: string, now = Date.now()): Promise<Game[]> {
  if (!kalshiOn()) return [];
  const out: Game[] = [];
  for (const s of kalshiSeriesFor(said)) out.push(...(await kalshiOpen(s.ticker, now)).flatMap((e) => kalshiGameOf(e, now) ?? []));
  return out;
}

/** A Kalshi-only game's prices in the shape the price lists and the advisor read. */
export const kalshiBookEvent = (game: Game, event: KalshiEvent): BookEvent | null => withKalshi(game, null, kalshiQuote(game, [event]));

export type KalshiNow = { game: Game; event: KalshiEvent } | { over: { winner: string | null; draw: boolean } } | null;

/**
 * A Kalshi-only game as it stands: still trading (with its prices), or over (with who won). Null
 * when it cannot be read, which is not the same as over.
 */
export async function kalshiNow(league: string, id: string, now = Date.now()): Promise<KalshiNow> {
  const series = kalshiKeyOf(league)?.toUpperCase();
  if (!series || !kalshiSeriesInfo(series) || !kalshiOn()) return null;
  const ticker = id.toUpperCase();
  const open = (await kalshiOpen(series, now)).find((e) => e.ticker === ticker);
  const live = open ? kalshiGameOf(open, now) : null;
  if (open && live) return { game: live, event: open };
  // Off the open list: its own page says whether it has been decided.
  const one = parseKalshi(json(await read(`kalshi-event:${ticker}`, `${KALSHI}/events/${encodeURIComponent(ticker)}?with_nested_markets=true`, KALSHI_TTL, false, now)))[0];
  const outcome = one ? kalshiOutcome(one) : null;
  return outcome ? { over: outcome } : null;
}

/**
 * Who won a match that a sportsbook-only bet follows, from Kalshi's decided events: found by the two
 * names on the bet and a day near the match. Null when Kalshi has no clean result for it.
 */
export async function kalshiResultFor(league: string, first: string, other: string, madeAt: Date, now = Date.now()): Promise<"first" | "other" | "draw" | null> {
  const series = kalshiSeries(league);
  if (!series || !kalshiOn()) return null;
  const decided = parseKalshi(json(await read(`kalshi-settled:${series}`, `${KALSHI}/events?series_ticker=${series}&status=settled&with_nested_markets=true&with_milestones=true&limit=200`, 5 * 60_000, false, now)));
  for (const e of decided) {
    const a = e.sides.find((s) => sameSide(s.name, first));
    const b = e.sides.find((s) => s !== a && sameSide(s.name, other));
    if (!a || !b) continue;
    // The same two can meet again: only a match played after the bet was made counts.
    // With a start time, go by it. Without one the ticker's day is all there is, and for a
    // tournament that is its first day, so allow three weeks.
    const at = e.start ? Date.parse(e.start) : e.day ? Date.parse(`${e.day}T23:59:59Z`) + 21 * 86_400_000 : NaN;
    if (!Number.isFinite(at) || at < madeAt.getTime() - 12 * 3_600_000) continue;
    const o = kalshiOutcome(e);
    if (!o) return null;
    return o.draw ? "draw" : a.won ? "first" : b.won ? "other" : null;
  }
  return null;
}

/**
 * The prices for a game the scores feed found: the sportsbooks' event when a provider key is set,
 * with the free exchange's fresh quote laid in. Either half can be missing; null when both are.
 */
export async function bookEventFor(game: Game, now = Date.now()): Promise<BookEvent | null> {
  const event = matchEvent(game, await bookEvents(game.league, now));
  const quote = kalshiQuote(game, await kalshiEvents(game.league, now), event ? { home: event.home, away: event.away } : undefined);
  return withKalshi(game, event, quote, quote ? await kalshiCurves(game, quote, now) : undefined);
}

/** The exchange's spread and total ladders for a game it lists (the big leagues only). Free; never throws. */
async function kalshiCurves(game: Game, quote: KalshiQuote, now: number) {
  const l = await kalshiLadders(game.league, now);
  return l ? curvesFor(game, quote, l.spread, l.total) : { total: null, margin: null };
}

/** A league's spread and total ladders, read once for every game in it. */
async function kalshiLadders(league: string, now: number) {
  const series = kalshiLadderSeries(league);
  if (!series || !kalshiOn()) return null;
  const ladders = async (ticker: string) => parseLadders(json(await read(`kalshi:${ticker}`, `${KALSHI}/events?series_ticker=${ticker}&status=open&with_nested_markets=true&limit=200`, KALSHI_TTL, false, now)));
  return { spread: await ladders(series.spread), total: await ladders(series.total) };
}

/** The game with the books' consensus laid over it, and the event it came from. */
export async function gameWithBooks(game: Game): Promise<{ game: Game; event: BookEvent | null }> {
  if (game.noScore) return { game, event: null };
  const event = game.state === "post" ? null : await bookEventFor(game);
  return { game: withBooks(game, event), event };
}

// ---------------- sports with no scores feed ----------------

/** Every sport the provider has in season (free to ask). */
export async function bookSports(now = Date.now()): Promise<BookSport[]> {
  return parseSports(json(await cached("__sports", "", SPORTS_TTL, false, now)));
}

/**
 * Games the words could be about in sports the scores feed does not cover, from the provider's
 * schedules (free to ask; no prices yet). One sport at a time.
 */
export async function bookGamesFor(said: string, now = Date.now()): Promise<Game[]> {
  if (!booksOn()) return [];
  const out: Game[] = [];
  for (const s of sportsFor(said, await bookSports(now))) {
    const events = parseOdds(json(await cached(`events:${s.key}`, `/${s.key}/events`, SCHEDULE_TTL, false, now)));
    out.push(...events.map((e) => gameOf(s.key, e, now)));
  }
  return out;
}

/**
 * When a sportsbook-only game starts, from the free schedule. Lets a bet made days ahead be left
 * alone without buying odds for it. Null when the schedule does not list it.
 */
export async function bookStartsAt(league: string, id: string, now = Date.now()): Promise<number | null> {
  const sport = bookKeyOf(league);
  if (!sport || !booksOn()) return null;
  const e = parseOdds(json(await cached(`events:${sport}`, `/${sport}/events`, SCHEDULE_TTL, false, now))).find((x) => x.id === id);
  const t = e ? Date.parse(e.start) : NaN;
  return Number.isFinite(t) ? t : null;
}

/**
 * A sportsbook-only game as it stands now, with the books' prices. Null when the provider no longer
 * lists it, which is what happens once it is over.
 */
export async function bookGame(league: string, id: string, now = Date.now()): Promise<{ game: Game; event: BookEvent } | null> {
  const sport = bookKeyOf(league);
  if (!sport || !booksOn()) return null;
  const found = (await bookEvents(league, now)).find((e) => e.id === id);
  if (!found) return null;
  // The same match on the free exchange, when it lists it: its price is the live one.
  const plainGame = gameOf(sport, found, now);
  const event = withKalshi(plainGame, found, kalshiQuote(plainGame, await kalshiEvents(league, now), { home: found.home, away: found.away })) ?? found;
  return { game: gameOf(sport, event, now), event };
}

// ---------------- today, across sports, for free ----------------

/** The leagues the front of the Lines tab shows, in the order they are listed. */
export const TODAY_LEAGUES = ["football/nfl", "basketball/nba", "hockey/nhl", "football/college-football", "basketball/mens-college-basketball", "baseball/mlb", "soccer/eng.1"];

/**
 * One league's games still to be played or in play, priced WITHOUT buying anything: the last odds
 * read while it is current (every book), otherwise the free exchange alone (winner, and a spread and
 * total where it has ladders). `full` says which, since only the first can be tracked or alerted on.
 */
export async function freeEvents(league: string, now = Date.now()): Promise<{ events: BookEvent[]; full: boolean }> {
  const sport = sportKeyOf(league);
  if (!sport) return { events: [], full: false };
  const row = booksOn() ? await prisma.bookOdds.findUnique({ where: { sport }, select: { fetchedAt: true, remaining: true } }).catch(() => null) : null;
  if (row && row.remaining != null && now - row.fetchedAt.getTime() < CURRENT) return { events: await eventsAtNoCost(sport, now), full: true };
  const out: BookEvent[] = [];
  const open = await kalshiEvents(league, now);
  const ladders = open.length ? await kalshiLadders(league, now).catch(() => null) : null;
  for (const e of open) {
    const g = kalshiGameOf(e, now);
    if (!g) continue;
    const game = { ...g, league };
    const quote = kalshiQuote(game, [e]);
    const event = withKalshi(game, null, quote, quote && ladders ? curvesFor(game, quote, ladders.spread, ladders.total) : undefined);
    if (event?.books.length) out.push(renamed(event, league));
  }
  return { events: out, full: false };
}

/** The exchange tells two teams in one city apart with a letter ("Los Angeles C"): say which team. */
const TWO_TEAM_CITIES: Record<string, Record<string, string>> = {
  "football/nfl": { "Los Angeles C": "LA Chargers", "Los Angeles R": "LA Rams", "New York G": "NY Giants", "New York J": "NY Jets" },
  "basketball/nba": { "Los Angeles C": "LA Clippers", "Los Angeles L": "LA Lakers" },
  "hockey/nhl": { "New York R": "NY Rangers", "New York I": "NY Islanders" },
  "baseball/mlb": { "New York Y": "NY Yankees", "New York M": "NY Mets", "Los Angeles D": "LA Dodgers", "Los Angeles A": "LA Angels", "Chicago C": "Chicago Cubs", "Chicago WS": "Chicago White Sox" },
};
function renamed(e: BookEvent, league: string): BookEvent {
  const names = TWO_TEAM_CITIES[league];
  if (!names || (!names[e.home] && !names[e.away])) return e;
  const to = (n: string) => names[n] ?? n;
  return { ...e, home: to(e.home), away: to(e.away), books: e.books.map((b) => ({ ...b, markets: b.markets.map((m) => ({ ...m, outcomes: m.outcomes.map((o) => ({ ...o, name: to(o.name) })) })) })) };
}

// ---------------- for price alerts ----------------

/** How old a paid odds read can be and still count as a current price. */
const CURRENT = 15 * 60_000;

/**
 * One sport's games as they are known right now WITHOUT buying anything: the last odds read (its
 * book prices kept only while they are current) with the free exchange's fresh quote laid in. This
 * is what alerts are checked against, so a pending alert never costs a credit.
 */
export async function eventsAtNoCost(sportKey: string, now = Date.now()): Promise<BookEvent[]> {
  if (!/^[a-z0-9_]{3,60}$/.test(sportKey)) return [];
  const row = await prisma.bookOdds.findUnique({ where: { sport: sportKey } }).catch(() => null);
  if (!row) return [];
  const fresh = now - row.fetchedAt.getTime() < CURRENT;
  const league = `books/${sportKey}`;
  const open = await kalshiEvents(league, now);
  return parseOdds(json(row.payload)).map((e) => {
    const base = fresh ? e : { ...e, books: [] };
    const game = gameOf(sportKey, e, now);
    return withKalshi(game, base, kalshiQuote(game, open, { home: e.home, away: e.away })) ?? base;
  });
}

/**
 * Every sport whose prices are in hand and current, as one list of games: what a parlay can be built
 * from across sports without buying anything. A sport appears here once someone has opened its board.
 */
export async function currentEvents(now = Date.now()): Promise<BookEvent[]> {
  const rows = await prisma.bookOdds.findMany({ where: { fetchedAt: { gt: new Date(now - CURRENT) }, remaining: { not: null } }, select: { sport: true } }).catch(() => []);
  const out: BookEvent[] = [];
  for (const r of rows.filter((x) => /^[a-z0-9_]{3,60}$/.test(x.sport) && !x.sport.startsWith("__")).slice(0, 8)) out.push(...(await eventsAtNoCost(r.sport, now)));
  return out;
}

/** Which sport each current game belongs to (the board itself does not carry it). */
export async function currentSports(now = Date.now()): Promise<{ id: string; sport: string }[]> {
  const rows = await prisma.bookOdds.findMany({ where: { fetchedAt: { gt: new Date(now - CURRENT) }, remaining: { not: null } }, select: { sport: true, payload: true } }).catch(() => []);
  return rows.filter((x) => /^[a-z0-9_]{3,60}$/.test(x.sport) && !x.sport.startsWith("__")).flatMap((r) => parseOdds(json(r.payload)).map((e) => ({ id: e.id, sport: r.sport })));
}
