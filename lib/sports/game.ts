/**
 * Real games (NBA, NFL, college, NHL, MLB, the big soccer leagues): the pure half. Types, reading
 * the public scoreboard JSON, matching what someone said to a game on the schedule, and turning a
 * game's state into what the live math needs (score per side, share of the game played, how the
 * sport scores). No network and no database here, so all of it is unit-tested; lib/sports/feed.ts
 * does the fetching.
 */

import { KALSHI_CATALOGUE } from "../books/kalshi-series";

export type Sport = "basketball" | "football" | "hockey" | "baseball" | "soccer" | "other";
export type League = {
  /** Path in the feed and the stable id stored on a bet ("basketball/nba"). */
  path: string;
  sport: Sport;
  name: string;
  /** Regulation periods and minutes per period (innings for baseball). */
  periods: number;
  perMin: number;
  /** Standard deviation of the final margin for a whole game (high-scoring sports only). */
  sigma?: number;
  /** Extra query for the scoreboard (college feeds default to ranked teams only). */
  query?: string;
  /** A regulation game can end level. */
  draw?: boolean;
};

export const LEAGUES: League[] = [
  { path: "basketball/nba", sport: "basketball", name: "NBA", periods: 4, perMin: 12, sigma: 12.5 },
  { path: "basketball/wnba", sport: "basketball", name: "WNBA", periods: 4, perMin: 10, sigma: 11 },
  { path: "basketball/mens-college-basketball", sport: "basketball", name: "College basketball", periods: 2, perMin: 20, sigma: 11, query: "groups=50&limit=300" },
  { path: "basketball/womens-college-basketball", sport: "basketball", name: "College basketball", periods: 4, perMin: 10, sigma: 12, query: "groups=50&limit=300" },
  { path: "football/nfl", sport: "football", name: "NFL", periods: 4, perMin: 15, sigma: 13.5 },
  { path: "football/college-football", sport: "football", name: "College football", periods: 4, perMin: 15, sigma: 16, query: "groups=80&limit=300" },
  { path: "hockey/nhl", sport: "hockey", name: "NHL", periods: 3, perMin: 20 },
  { path: "baseball/mlb", sport: "baseball", name: "MLB", periods: 9, perMin: 1 },
  { path: "soccer/eng.1", sport: "soccer", name: "Premier League", periods: 2, perMin: 45, draw: true },
  { path: "soccer/esp.1", sport: "soccer", name: "La Liga", periods: 2, perMin: 45, draw: true },
  { path: "soccer/ger.1", sport: "soccer", name: "Bundesliga", periods: 2, perMin: 45, draw: true },
  { path: "soccer/ita.1", sport: "soccer", name: "Serie A", periods: 2, perMin: 45, draw: true },
  { path: "soccer/fra.1", sport: "soccer", name: "Ligue 1", periods: 2, perMin: 45, draw: true },
  { path: "soccer/usa.1", sport: "soccer", name: "MLS", periods: 2, perMin: 45, draw: true },
  { path: "soccer/mex.1", sport: "soccer", name: "Liga MX", periods: 2, perMin: 45, draw: true },
  { path: "soccer/uefa.champions", sport: "soccer", name: "Champions League", periods: 2, perMin: 45, draw: true },
];

/**
 * Anything else a sportsbook prices (tennis, fights, cricket, rugby, more soccer and college
 * leagues) has no scores feed here: it is known only by the odds provider's sport key, as
 * "books/<key>", and its line follows the books' prices instead of a score.
 */
const BOOK_PATH = /^books\/([a-z0-9_]{3,60})$/;
const BOOK_NAMES: [RegExp, Sport, string][] = [
  [/^tennis_/, "other", "Tennis"],
  [/^mma_/, "other", "MMA"],
  [/^boxing_/, "other", "Boxing"],
  [/^cricket_/, "other", "Cricket"],
  [/^rugby/, "other", "Rugby"],
  [/^aussierules_/, "other", "Aussie rules"],
  [/^lacrosse_/, "other", "Lacrosse"],
  [/^handball_/, "other", "Handball"],
  [/^soccer_/, "soccer", "Soccer"],
  [/^basketball_/, "basketball", "Basketball"],
  [/^americanfootball_/, "football", "Football"],
  [/^icehockey_/, "hockey", "Hockey"],
  [/^baseball_/, "baseball", "Baseball"],
];
export const bookKeyOf = (path: string): string | null => BOOK_PATH.exec(path)?.[1] ?? null;
/** A game known only from the Kalshi exchange: "kalshi/<series>", lower case. */
const KALSHI_PATH = /^kalshi\/(kx[a-z0-9]{2,44})$/;
export const kalshiKeyOf = (path: string): string | null => KALSHI_PATH.exec(path)?.[1] ?? null;
/** No score feed for this league: its line follows prices, not a score. */
export const priceOnly = (path: string): boolean => Boolean(bookKeyOf(path) || kalshiKeyOf(path));
const KALSHI_SPORT: Record<string, Sport> = { Soccer: "soccer", Basketball: "basketball", Football: "football", Hockey: "hockey", Baseball: "baseball" };

export function leagueOf(path: string): League | undefined {
  const known = LEAGUES.find((l) => l.path === path);
  if (known) return known;
  const series = kalshiKeyOf(path);
  if (series) {
    const info = KALSHI_CATALOGUE.find(([t]) => t === series.toUpperCase());
    if (!info) return undefined;
    const sport = KALSHI_SPORT[info[2]] ?? "other";
    const name = info[1].replace(/\s+(game|games|match|fight|fight winner|game winner|winner)$/i, "").trim() || info[2];
    return { path, sport, name, periods: 1, perMin: 1, ...(sport === "soccer" ? { draw: true } : {}) };
  }
  const key = bookKeyOf(path);
  if (!key) return undefined;
  const hit = BOOK_NAMES.find(([re]) => re.test(key));
  const sport = hit?.[1] ?? "other";
  return { path, sport, name: hit?.[2] ?? "Sportsbook", periods: 1, perMin: 1, ...(sport === "soccer" ? { draw: true } : {}) };
}

export type GameTeam = { name: string; short: string; mascot: string; location: string; abbr: string; score: number };
export type Game = {
  league: string;
  id: string;
  state: "pre" | "in" | "post";
  /** ISO start time. */
  start: string;
  /** The feed's own short status: "5:12 - 3rd", "Halftime", "Final", "11/14 - 7:00 PM EST". */
  detail: string;
  period: number;
  /** As the feed shows it: "5:12", "67'", "0.0". */
  clock: string;
  home: GameTeam;
  away: GameTeam;
  /** Pre-game chance the home team wins, from the posted moneyline with the margin taken out. */
  preHomeWin: number | null;
  /** Pre-game chance of a draw (soccer), when posted. */
  preDraw: number | null;
  /** Pre-game total (over/under line). */
  total: number | null;
  /** Pre-game handicap on the home team: -12.5 means the home team gives 12.5. */
  spreadHome: number | null;
  /** The feed's own in-game chance the home team wins, when it publishes one. */
  liveHomeWin: number | null;
  /** The books' fair chance of the over at `total`, and of the home side covering `spreadHome`, when known. */
  totalOverP?: number | null;
  spreadHomeP?: number | null;
  /** An exchange's ladders for this game: the chance the total, and the home side's winning margin, ends above each quoted number. */
  curves?: { total: { x: number; p: number; bid: number; ask: number }[] | null; margin: { x: number; p: number; bid: number; ask: number }[] | null };
  /** The feed says the game is complete (not just stopped): the score is final. */
  final?: boolean;
  /** Known from the sportsbooks only: there is no score or clock, and the line follows their prices. */
  noScore?: boolean;
  /** What kind of game it is, from the scores feed: "NBA Cup - Group Play", a playoff round, a tournament. */
  context?: GameContext;
};

/** What the feed says about the occasion, beyond who is playing. */
export type GameContext = {
  /** The feed's own tag: "NBA Cup - Group Play", "East 1st Round - Game 3", "Players Era 16". */
  note: string | null;
  /** 1 preseason, 2 regular season, 3 postseason, 5 play-in. */
  seasonType: number | null;
  /** Both teams in one conference, when the feed says (college). */
  conference: boolean | null;
  neutral: boolean;
  /** Each side's record in conference games, when the feed lists it ("7-1"). */
  confRecord?: { home: string | null; away: string | null };
};

/** The game's context from the feed's event and competition. Pure. */
export function contextOf(event: Json, comp: Json): GameContext {
  const notes = arr(comp.notes).map(obj).concat(arr(event.notes).map(obj));
  const note = notes.map((n) => str(n.headline).trim()).find(Boolean) ?? null;
  const season = obj(event.season);
  const type = num(season.type) ?? num(obj(season.type).id) ?? num(obj(season.type).type);
  const recs = (c: Json | undefined) => {
    const list = arr(c?.records).concat(arr(c?.record)).map(obj);
    const hit = list.find((r) => /^(vs\.? ?conf\.?|vsconf)$/i.test(str(r.name)) || str(r.type) === "vsconf");
    const v = str(hit?.summary);
    return v && v !== "0-0" ? v : null;
  };
  const cs = arr(comp.competitors).map(obj);
  const home = cs.find((c) => c.homeAway === "home");
  const away = cs.find((c) => c.homeAway === "away");
  const h = recs(home);
  const a = recs(away);
  return {
    note,
    seasonType: type,
    conference: typeof comp.conferenceCompetition === "boolean" ? comp.conferenceCompetition : null,
    neutral: comp.neutralSite === true,
    ...(h || a ? { confRecord: { home: h, away: a } } : {}),
  };
}

/** What a bet stores to follow a game: the league, the event and which team the bet's first side is. */
export type GameRef = { league: string; id: string; first: "home" | "away" };

const REF = /^([a-z]+\/[a-z0-9._-]+):([a-z0-9.-]{1,80}):(home|away)$/;
export const encodeRef = (r: GameRef) => `${r.league}:${r.id}:${r.first}`;
export function decodeRef(raw: string | null | undefined): GameRef | null {
  const m = raw ? REF.exec(raw) : null;
  if (!m || !leagueOf(m[1])) return null;
  // The scores feed numbers its games; the odds provider uses a 32-character id.
  // ...and Kalshi a ticker like "kxatpmatch-26nov16medcob".
  if (!(kalshiKeyOf(m[1]) ? /^kx[a-z0-9]+-[a-z0-9.-]{3,60}$/ : bookKeyOf(m[1]) ? /^[0-9a-f]{32}$/ : /^\d{1,12}$/).test(m[2])) return null;
  return { league: m[1], id: m[2], first: m[3] as "home" | "away" };
}

// ---------------- reading the feed ----------------

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : typeof x === "number" ? String(x) : "");
const num = (x: unknown): number | null => {
  const n = typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x.replace(/^[ou+]/i, "")) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** American odds ("-620", 501) to the implied chance, margin still in. */
export function impliedOf(odds: unknown): number | null {
  const s = typeof odds === "string" ? odds.trim().replace(/^even$/i, "100") : odds;
  const n = typeof s === "number" ? s : typeof s === "string" ? Number(s.replace("+", "")) : NaN;
  if (!Number.isFinite(n) || n === 0 || Math.abs(n) < 100) return null;
  return n < 0 ? -n / (-n + 100) : 100 / (n + 100);
}

function team(c: Json, college: boolean): GameTeam {
  const t = obj(c.team);
  const name = str(t.displayName) || str(t.name);
  const location = str(t.location);
  const mascot = str(t.name);
  // Pros go by nickname ("Spurs"), colleges by school ("Ohio State").
  const fallback = college ? location || mascot : mascot && mascot !== name ? mascot : location;
  return { name, short: str(t.shortDisplayName) || fallback || name, mascot, location, abbr: str(t.abbreviation), score: num(c.score) ?? 0 };
}

function preOdds(o: Json): Pick<Game, "preHomeWin" | "preDraw" | "total" | "spreadHome"> {
  const ml = obj(o.moneyline);
  const close = (side: string) => obj(obj(ml[side]).close).odds ?? obj(obj(ml[side]).open).odds;
  const h = impliedOf(close("home") ?? obj(o.homeTeamOdds).moneyLine);
  const a = impliedOf(close("away") ?? obj(o.awayTeamOdds).moneyLine);
  const d = impliedOf(close("draw") ?? obj(o.drawOdds).moneyLine);
  const sum = (h ?? 0) + (a ?? 0) + (d ?? 0);
  const favHome = obj(o.homeTeamOdds).favorite === true;
  const favAway = obj(o.awayTeamOdds).favorite === true;
  const line = num(obj(obj(obj(o.pointSpread).home).close).line);
  const bare = num(o.spread);
  // "spread" alone is unsigned in some feeds: sign it from who the favorite is.
  const spreadHome = line ?? (bare == null ? null : favHome ? -Math.abs(bare) : favAway ? Math.abs(bare) : bare);
  return { preHomeWin: h != null && a != null ? h / sum : null, preDraw: h != null && a != null && d != null ? d / sum : null, total: num(o.overUnder), spreadHome };
}

function gameFrom(league: string, id: string, date: string, comp: Json, status: Json, extra: { odds?: Json; liveHomeWin?: number | null; event?: Json }): Game | null {
  const cs = arr(comp.competitors).map(obj);
  const home = cs.find((c) => c.homeAway === "home");
  const away = cs.find((c) => c.homeAway === "away");
  if (!home || !away || !/^\d+$/.test(id)) return null;
  const type = obj(status.type);
  const state = type.state === "in" ? "in" : type.state === "post" ? "post" : "pre";
  // Postponed, canceled, suspended: nothing to follow.
  if (/POSTPONED|CANCELED|SUSPENDED|ABANDONED|FORFEIT/i.test(str(type.name))) return null;
  const odds = extra.odds ?? obj(arr(comp.odds)[0]);
  const prob = obj(obj(obj(comp.situation).lastPlay).probability);
  const live = extra.liveHomeWin ?? num(prob.homeWinPercentage);
  return {
    league,
    id,
    state,
    start: date,
    detail: str(type.shortDetail) || str(type.detail) || str(type.description),
    final: state === "post" && type.completed === true,
    period: num(status.period) ?? 0,
    clock: str(status.displayClock),
    home: team(home, league.includes("college")),
    away: team(away, league.includes("college")),
    ...preOdds(odds),
    liveHomeWin: state === "in" && live != null && live >= 0 && live <= 1 ? live : null,
    context: contextOf(extra.event ?? {}, comp),
  };
}

/** Every usable game on one league's scoreboard. Never throws on a shape it does not know. */
export function parseScoreboard(league: string, json: unknown): Game[] {
  const out: Game[] = [];
  for (const e of arr(obj(json).events).map(obj)) {
    const comp = obj(arr(e.competitions)[0]);
    const g = gameFrom(league, str(e.id), str(e.date), comp, obj(e.status), { event: e });
    if (g) out.push(g);
  }
  return out;
}

/** One game from its own page: the score and clock, the pre-game line, and the feed's live win chance. */
export function parseSummary(league: string, json: unknown): Game | null {
  const j = obj(json);
  const header = obj(j.header);
  const comp = obj(arr(header.competitions)[0]);
  const wp = arr(j.winprobability).map(obj);
  const last = wp.length ? num(wp[wp.length - 1].homeWinPercentage) : null;
  const pick = arr(j.pickcenter).map(obj)[0];
  return gameFrom(league, str(header.id) || str(comp.id), str(comp.date), comp, obj(comp.status), { ...(pick ? { odds: pick } : {}), liveHomeWin: last, event: header });
}

// ---------------- where the game stands ----------------

/** Share of regulation already played, 0..1. Overtime reads as nearly done. */
export function elapsedOf(g: Game): number {
  if (g.state === "post") return 1;
  if (g.state === "pre") return 0;
  // No clock to read: just "under way", so the live math takes the books' chance and moves nothing else.
  if (g.noScore) return 0.01;
  const l = leagueOf(g.league);
  if (!l) return 0.5;
  const clamp = (x: number) => Math.min(0.99, Math.max(0, x));
  if (g.period > l.periods) return 0.97;
  if (l.sport === "baseball") return clamp((Math.max(1, g.period) - 0.5) / l.periods);
  if (l.sport === "soccer") {
    const m = /(\d{1,3})/.exec(g.clock);
    if (/half/i.test(g.detail) || /^HT$/i.test(g.detail)) return 0.5;
    return clamp(m ? Number(m[1]) / 90 : (Math.max(1, g.period) - 0.5) / 2);
  }
  // A clock that counts down inside each period: "5:12", "47.3".
  const parts = g.clock.split(":").map(Number);
  const left = parts.length === 2 && parts.every(Number.isFinite) ? parts[0] + parts[1] / 60 : Number.isFinite(parts[0]) && g.clock.trim() ? parts[0] / 60 : l.perMin / 2;
  const done = (Math.max(1, g.period) - 1) * l.perMin + (l.perMin - Math.min(l.perMin, Math.max(0, left)));
  return clamp(done / (l.periods * l.perMin));
}

/** What the live math is given in place of a typed update. Side 0 is the bet's first side. */
export type GameReading = {
  bySide: [number, number];
  elapsed: number;
  final: boolean;
  /** "3rd 5:12", "Halftime", "Final". */
  when: string;
  scoring: "poisson" | "normal";
  sigma?: number;
  /** The feed's own live chance that side 0 wins, when it has one. */
  win0?: number | null;
};

const tidyDetail = (g: Game) => {
  if (g.state === "post") return "Final";
  const m = /^(\S+)\s+-\s+(.+)$/.exec(g.detail); // "5:12 - 3rd" reads better as "3rd 5:12"
  return (m ? `${m[2]} ${m[1]}` : g.detail).replace(/\s+/g, " ").trim() || "Live";
};

/** The pre-game prices from the first side's view, for a bet that was made after the game started. */
export type PreGame = { win0: number | null; draw: number | null; total: number | null; spread0: number | null };
export function preOf(g: Game, first: "home" | "away"): PreGame {
  const draw = leagueOf(g.league)?.draw ? (g.preDraw ?? 0.26) : 0;
  return {
    win0: g.preHomeWin == null ? null : first === "home" ? g.preHomeWin : 1 - draw - g.preHomeWin,
    draw: draw || null,
    total: g.total,
    spread0: g.spreadHome == null ? null : first === "home" ? g.spreadHome : -g.spreadHome,
  };
}

export function readingOf(g: Game, first: "home" | "away"): GameReading {
  const l = leagueOf(g.league);
  const a = first === "home" ? g.home : g.away;
  const b = first === "home" ? g.away : g.home;
  const high = l?.sport === "basketball" || l?.sport === "football";
  return {
    bySide: [a.score, b.score],
    elapsed: elapsedOf(g),
    final: g.state === "post",
    when: tidyDetail(g),
    scoring: high ? "normal" : "poisson",
    ...(high && l?.sigma ? { sigma: l.sigma } : {}),
    win0: g.liveHomeWin == null ? null : first === "home" ? g.liveHomeWin : 1 - g.liveHomeWin,
  };
}

/** The line of text shown in the bet's Live section: "3rd 5:12: Spurs 88, Warriors 58". */
export function scoreLine(g: Game): string {
  const [x, y] = g.home.score >= g.away.score ? [g.home, g.away] : [g.away, g.home];
  return `${tidyDetail(g)}: ${x.short} ${x.score}, ${y.short} ${y.score}`;
}

/** "Warriors at Spurs". */
export const matchup = (g: Game) => (priceOnly(g.league) ? `${g.home.short} vs ${g.away.short}` : `${g.away.short} at ${g.home.short}`);

// ---------------- matching what was said to a game ----------------

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Played on a console, not on a court: never the real fixture. */
export const VIDEO_GAME = /\b(fifa|fc ?2\d|ea ?fc|2k\d*|nba ?2k|madden|mlb the show|the show|nhl ?2\d|pes|efootball|rocket league|video ?games?|xbox|playstation|ps[45]|nintendo|controllers?|ultimate team|playing as|play as|plays as|fantasy)\b/i;

/** Short names people say for a team, as the name the feeds use. */
const ALIASES: [RegExp, string][] = [
  [/(?<![a-z0-9])niners(?![a-z0-9])/g, "49ers"],
  [/(?<![a-z0-9])pats(?![a-z0-9])/g, "patriots"],
  [/(?<![a-z0-9])jags(?![a-z0-9])/g, "jaguars"],
  [/(?<![a-z0-9])bucs(?![a-z0-9])/g, "buccaneers"],
  [/(?<![a-z0-9])cavs(?![a-z0-9])/g, "cavaliers"],
  [/(?<![a-z0-9])mavs(?![a-z0-9])/g, "mavericks"],
  [/(?<![a-z0-9])sixers(?![a-z0-9])/g, "76ers"],
  [/(?<![a-z0-9])dubs(?![a-z0-9])/g, "warriors"],
  [/(?<![a-z0-9])habs(?![a-z0-9])/g, "canadiens"],
  [/(?<![a-z0-9])caps(?![a-z0-9])/g, "capitals"],
  [/(?<![a-z0-9])dbacks(?![a-z0-9])/g, "diamondbacks"],
  [/(?<![a-z0-9])okc(?![a-z0-9])/g, "thunder"],
];
/**
 * Plain text as it was meant: "20 bucks on the Colts" is money, not Milwaukee, and "the niners" are
 * the 49ers. Takes text already made plain.
 */
export function spoken(text: string): string {
  let t = text.replace(/(?<![a-z0-9])(?:\d+|a few|few|couple|couple of|hundred|thousand|fifty|twenty|ten|five|some) bucks(?![a-z0-9])/g, " ");
  for (const [re, to] of ALIASES) t = t.replace(re, to);
  return t.replace(/\s+/g, " ").trim();
}

/** How a team was named: its full name or nickname is a strong hit, the city alone a weak one. */
function named(text: string, t: GameTeam): 0 | 1 | 2 {
  const has = (n: string) => {
    const p = plain(n);
    return p.length >= 3 && new RegExp(`(?<![a-z0-9])${p}(?![a-z0-9])`).test(text);
  };
  if (has(t.name) || (t.mascot && t.mascot !== t.location && has(t.mascot)) || (t.short && t.short !== t.location && has(t.short))) return 2;
  if (t.location && has(t.location)) return 1;
  // "Sixers", "Niners", "Dubs" and the like are left to the full names; abbreviations only when 3+ letters.
  if (t.abbr.length >= 3 && has(t.abbr)) return 1;
  return 0;
}

export type GameMatch = { game: Game; home: 0 | 1 | 2; away: 0 | 1 | 2 };

/**
 * The game someone is talking about, or null. Both teams named is always enough. One team needs its
 * nickname or full name (not just a city) or, for a city alone, exactly one game it could be.
 * A game in progress wins a tie, then the next to start. Finished games are never matched.
 */
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** Hour, minute and weekday right now on the US east coast, which is how games are dated. */
function eastern(now: number): { day: number; sinceMidnight: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date(now));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { day: Math.max(0, WEEKDAYS.indexOf(get("weekday").toLowerCase())), sinceMidnight: (Number(get("hour")) * 60 + Number(get("minute"))) * 60_000 };
}

/**
 * When the words say the game is. "past" for something already played ("last night", "yesterday");
 * a window of time for "tonight", "tomorrow", "on Sunday", "this weekend"; null when they do not say.
 * `days` are the calendar days (0 = today) worth looking up beyond the current slate.
 */
export function whenSaid(said: string, now = Date.now()): { past: true } | { past: false; from: number; to: number; days: number[] } | null {
  const text = plain(said);
  if (/(?<![a-z0-9])(last night|yesterday|last week|last (?:sun|mon|tues|wednes|thurs|fri|satur)day|the other (?:day|night)|already (?:won|lost|beat))(?![a-z0-9])/.test(text)) return { past: true };
  const { day, sinceMidnight } = eastern(now);
  const midnight = now - sinceMidnight;
  const DAY = 86_400_000;
  // A calendar day's games run from its morning to the small hours of the next.
  const span = (first: number, last: number) => ({ past: false as const, from: midnight + first * DAY, to: midnight + (last + 1) * DAY + 6 * 3_600_000, days: Array.from({ length: last - first + 1 }, (_, k) => first + k) });
  if (/(?<![a-z0-9])(tonight|today|this (?:evening|afternoon|morning)|right now|live)(?![a-z0-9])/.test(text)) return { ...span(0, 0), from: now - 8 * 3_600_000 };
  if (/(?<![a-z0-9])tomorrow(?![a-z0-9])/.test(text)) return span(1, 1);
  if (/(?<![a-z0-9])this weekend(?![a-z0-9])/.test(text)) {
    const sat = (6 - day + 7) % 7;
    return day === 0 ? span(0, 0) : span(sat, sat + 1);
  }
  const named = WEEKDAYS.findIndex((w) => new RegExp(`(?<![a-z0-9])${w}(?![a-z0-9])`).test(text));
  if (named >= 0) {
    const ahead = (named - day + 7) % 7;
    return span(ahead, ahead);
  }
  return null;
}

/** The longest of a team's names found in the text: "George Washington" outranks plain "Washington". */
function span(text: string, t: GameTeam): number {
  const lens = [t.name, t.mascot, t.short, t.location].map(plain).filter((p) => p.length >= 3 && new RegExp(`(?<![a-z0-9])${p}(?![a-z0-9])`).test(text)).map((p) => p.length);
  return lens.length ? Math.max(...lens) : 0;
}

export function matchGame(said: string, games: Game[], now = Date.now(), opts: { /** Ignore any day the words name: for finding a team's next game, or one already played. */ anyDay?: boolean } = {}): GameMatch | null {
  const text = spoken(plain(said));
  if (!text) return null;
  // Something already played is not a bet on a game to come.
  const when = opts.anyDay ? null : whenSaid(said, now);
  if (when?.past) return null;
  const inWindow = (g: Game) => {
    if (!when || when.past) return true;
    const t = Date.parse(g.start);
    // A game being played right now is "tonight"; otherwise it has to start inside the window.
    return (g.state === "in" && when.from <= now && now <= when.to) || (Number.isFinite(t) && t >= when.from && t <= when.to);
  };
  const hits = games
    .filter((g) => g.state !== "post" && inWindow(g))
    .map((g) => ({ game: g, home: named(text, g.home), away: named(text, g.away) }))
    .filter((m) => m.home || m.away);
  if (!hits.length) return null;
  const rank = (m: GameMatch) => (m.home && m.away ? 10 + m.home + m.away : Math.max(m.home, m.away));
  const soon = (m: GameMatch) => (m.game.state === "in" ? 0 : Math.max(1, Date.parse(m.game.start) - now || Number.MAX_SAFE_INTEGER));
  const reach = (m: GameMatch) => Math.max(span(text, m.game.home), span(text, m.game.away));
  hits.sort((x, y) => rank(y) - rank(x) || reach(y) - reach(x) || soon(x) - soon(y));
  const best = hits[0];
  if (rank(best) >= 10) return best;
  // "Celtics beat the Lakers" when the Celtics are playing someone else: a second team was named
  // that is not in this game, so this is not the game they mean.
  const inGame = [best.game.home, best.game.away].flatMap((t) => [t.name, t.mascot, t.short, t.location].map(plain)).join(" | ");
  if (NICKNAMES.some((n) => new RegExp(`(?<![a-z0-9])${n.replace(/ /g, "\\s+")}(?![a-z0-9])`).test(text) && !inGame.includes(n))) return null;
  // One team only, by city or school: "Miami" could be three teams. Take it only when one name fits
  // best ("George Washington" over "Washington"); several that fit equally well is anyone's guess.
  if (rank(best) === 1 && hits.filter((m) => rank(m) === 1 && reach(m) === reach(best)).length > 1) return null;
  return best;
}

// ---------------- which leagues to ask ----------------

const NAMES: Record<string, string> = {
  "basketball/nba":
    "hawks celtics nets hornets bulls cavaliers cavs mavericks mavs nuggets pistons warriors dubs rockets pacers clippers lakers grizzlies heat bucks timberwolves wolves pelicans knicks thunder magic 76ers sixers suns blazers trail blazers kings spurs raptors jazz wizards golden state oklahoma city okc nba",
  "basketball/wnba": "lynx mystics valkyries liberty fever wnba",
  "football/nfl":
    "cardinals falcons ravens bills panthers bears bengals browns cowboys broncos lions packers texans colts jaguars jags chiefs raiders chargers rams dolphins vikings patriots pats saints giants jets eagles steelers 49ers niners seahawks buccaneers bucs titans commanders nfl",
  "hockey/nhl":
    "ducks bruins sabres flames hurricanes blackhawks avalanche blue jackets stars red wings oilers panthers kings wild canadiens habs predators devils islanders rangers senators flyers penguins sharks kraken blues lightning maple leafs leafs canucks golden knights capitals caps jets mammoth nhl",
  "baseball/mlb":
    "diamondbacks dbacks braves orioles red sox cubs white sox reds guardians rockies tigers astros royals angels dodgers marlins brewers twins mets yankees athletics phillies pirates padres giants mariners cardinals rays rangers blue jays nationals mlb",
  "soccer/eng.1": "arsenal aston villa bournemouth brentford brighton burnley chelsea crystal palace everton fulham leeds liverpool manchester city man city manchester united man united man utd newcastle nottingham forest sunderland tottenham west ham wolves wolverhampton ipswich leicester southampton premier league epl",
  "soccer/esp.1": "real madrid barcelona barca atletico madrid atletico sevilla valencia villarreal real sociedad athletic club athletic bilbao real betis girona celta vigo osasuna getafe mallorca la liga",
  "soccer/ger.1": "bayern munich bayern dortmund leverkusen leipzig frankfurt stuttgart wolfsburg gladbach freiburg hoffenheim union berlin werder bremen bundesliga",
  "soccer/ita.1": "juventus juve inter milan ac milan napoli roma lazio atalanta fiorentina bologna torino serie a",
  "soccer/fra.1": "psg paris saint germain marseille lyon monaco lille nice rennes lens ligue 1",
  "soccer/usa.1": "inter miami lafc la galaxy sounders atlanta united nycfc red bulls columbus crew fc cincinnati austin fc timbers whitecaps mls",
  "soccer/mex.1": "club america chivas cruz azul pumas tigres monterrey rayados toluca liga mx",
  "soccer/uefa.champions": "champions league ucl",
};
/** Every team nickname the hints know, for telling when a sentence names a team that is not in a game. */
const NICKNAMES: string[] = [];
const LEAGUE_WORDS = /^(nba|wnba|nfl|nhl|mlb|mls|epl|ncaa|liga|serie|ligue|bundesliga|premier|league|champions)$/;
const HINTS: [string, RegExp][] = Object.entries(NAMES).map(([league, names]) => {
  // Multi-word names are kept whole ("red sox", "man city"); single words stand alone.
  const multi = ["trail blazers", "golden state", "oklahoma city", "blue jackets", "red wings", "maple leafs", "golden knights", "red sox", "white sox", "blue jays", "aston villa", "crystal palace", "manchester city", "man city", "manchester united", "man united", "man utd", "nottingham forest", "west ham", "premier league", "real madrid", "atletico madrid", "real sociedad", "athletic club", "athletic bilbao", "real betis", "celta vigo", "la liga", "bayern munich", "union berlin", "werder bremen", "inter milan", "ac milan", "serie a", "paris saint germain", "ligue 1", "inter miami", "la galaxy", "atlanta united", "red bulls", "columbus crew", "fc cincinnati", "austin fc", "club america", "cruz azul", "liga mx", "champions league"];
  let rest = ` ${names} `;
  const words: string[] = [];
  for (const m of multi) if (rest.includes(` ${m} `)) (words.push(m), (rest = rest.replace(` ${m} `, " ")));
  words.push(...rest.trim().split(/\s+/).filter(Boolean));
  NICKNAMES.push(...words.filter((w) => w.length >= 4 && !LEAGUE_WORDS.test(w)));
  return [league, new RegExp(`(?<![a-z0-9])(?:${words.map((w) => w.replace(/ /g, "\\s+")).join("|")})(?![a-z0-9])`)];
});
/** The places pro teams play under ("memphis", "golden state"), for telling a team from a player with the same name. */
const PLACES =
  "atlanta,boston,brooklyn,charlotte,chicago,cleveland,dallas,denver,detroit,golden state,houston,indiana,los angeles,memphis,miami,milwaukee,minnesota,new orleans,new york,oklahoma city,okc,orlando,philadelphia,philly,phoenix,portland,sacramento,san antonio,toronto,utah,washington,arizona,baltimore,buffalo,carolina,cincinnati,jacksonville,kansas city,las vegas,vegas,green bay,tampa bay,tampa,tennessee,seattle,pittsburgh,new england,anaheim,calgary,colorado,columbus,edmonton,florida,montreal,nashville,new jersey,ottawa,san jose,st louis,vancouver,winnipeg,san diego,san francisco,oakland";
// Only whole one-word places: "green" (of Green Bay) or "state" alone is nobody's team, so a Jalen Green stays a player.
const PLACE_WORDS = new Set(PLACES.split(",").filter((p) => !p.includes(" ")));
/**
 * Whether a word is a team's place or nickname ("washington", "memphis", "lakers"): a player whose
 * last name it is ("P.J. Washington", "Jalen Green" is not one; "Josh Hart" neither) only counts as
 * meant when more of his name is said, or it is plainly about him.
 */
export function isTeamWord(word: string): boolean {
  const w = word.toLowerCase();
  return PLACE_WORDS.has(w) || NICKNAMES.includes(w);
}

/**
 * The pro team nicknames a sentence names ("knicks", "raptors"), in the order said: for telling a bet
 * on a real game that is not on the schedule from a bet between friends. Money ("20 bucks") is not a team.
 */
export function teamNamesSaid(text: string): string[] {
  const t = spoken(plain(text));
  // Names that are also everyday words are left out: "heat", "magic", "jazz", "kings", "wild", "stars", "giants" and the like.
  const COMMON = new Set(["heat", "magic", "jazz", "kings", "wild", "stars", "giants", "jets", "suns", "blues", "rays", "reds", "twins", "royals", "nets", "thunder", "lightning", "wolves", "nice", "lens", "inter", "athletic", "crew"]);
  const found = NICKNAMES.filter((n) => !COMMON.has(n)).map((n) => ({ n, at: t.search(new RegExp(`(?<![a-z0-9])${n.replace(/ /g, "\\s+")}(?![a-z0-9])`)) })).filter((x) => x.at >= 0);
  return [...new Set(found.sort((a, b) => a.at - b.at).map((x) => x.n))];
}
const COLLEGE = /(?<![a-z0-9])(college|ncaa|cfb|cbb|march madness|bowl game|sec|big ten|big 12|acc)(?![a-z0-9])/;
const RESULT = /(?<![a-z0-9])(wins?|beats?|covers?|upsets?|over|vs|versus|against|at)(?![a-z0-9])/;

/**
 * The few leagues worth asking about for what was said, so one bet costs the feed one or two
 * requests, not sixteen. Pro teams are known by nickname; college games are asked about only when
 * the words say college or name no pro team but still read like a matchup.
 */
export function leaguesFor(said: string): string[] {
  const text = spoken(plain(said));
  if (!text || VIDEO_GAME.test(said)) return [];
  const pro = HINTS.filter(([, re]) => re.test(text)).map(([l]) => l);
  // The Champions League is asked about whenever a big European club is named.
  if (pro.some((l) => /soccer\/(eng|esp|ger|ita|fra)\.1/.test(l)) && !pro.includes("soccer/uefa.champions")) pro.push("soccer/uefa.champions");
  const college = ["football/college-football", "basketball/mens-college-basketball"];
  if (COLLEGE.test(text)) return [...new Set([...pro, ...college])].slice(0, 5);
  if (pro.length) return pro.slice(0, 4);
  // "Alabama beats Vanderbilt": no pro team, but a matchup. A sentence about "me" or "us" is only
  // a college bet when someone has a side in it ("I've got Alabama, Sam has Vandy").
  const personal = /(?<![a-z0-9])(i|im|ive|me|my|we|us|our)(?![a-z0-9])/.test(text);
  const backing = /(?<![a-z0-9])(got|has|have|taking|take|takes|riding with)(?![a-z0-9])/.test(text);
  return (RESULT.test(text) || backing) && text.split(" ").length <= 14 && (!personal || backing) ? college : [];
}
