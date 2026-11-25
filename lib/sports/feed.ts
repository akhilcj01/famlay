import "server-only";
import { leagueOf, leaguesFor, matchGame, priceOnly, whenSaid, parseScoreboard, parseSummary, type Game, type GameMatch } from "./game";

/**
 * Real games, the network half: the public scoreboard feed, read with no key. Short in-memory
 * caches keep a busy bet page from asking more than once every few seconds; every call has a
 * timeout and fails to "nothing found", so a slow or changed feed never breaks making or viewing a
 * bet. Nothing about the user or the bet is ever sent: only a league path and an event number.
 */
const BASE = "https://site.api.espn.com/apis/site/v2/sports";
const BOARD_TTL = 60_000;
const GAME_TTL = 10_000;
/** After the feed refuses or rate-limits a request, leave it alone for this long. */
const BACKOFF = 10 * 60_000;
let refusedAt = 0;
const TIMEOUT = 3_000;
/** SCORES_FEED=off turns real-game matching and following off entirely (tests set it). */
const off = () => process.env.SCORES_FEED === "off";

const boards = new Map<string, { at: number; games: Game[] }>();
const games = new Map<string, { at: number; game: Game | null; json?: unknown }>();

async function getJson(url: string): Promise<unknown | null> {
  if (Date.now() - refusedAt < BACKOFF) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), cache: "no-store", headers: { accept: "application/json" } });
    if (r.status === 403 || r.status === 429) {
      refusedAt = Date.now();
      console.warn(`[scores] the feed refused a request (${r.status}); pausing for 10 minutes`);
      return null;
    }
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

/** US Eastern calendar day, which is how the feed dates its games. */
const ymd = (ms: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ms)).replace(/-/g, "");

/** One league's games: the feed's current slate (today; this week for football), or one named day. */
async function board(path: string, now: number, day?: string): Promise<Game[]> {
  const key = `${path}|${day ?? ""}`;
  const hit = boards.get(key);
  if (hit && now - hit.at < BOARD_TTL) return hit.games;
  const l = leagueOf(path);
  if (!l) return [];
  const query = [day ? `dates=${day}` : "", l.query ?? ""].filter(Boolean).join("&");
  const json = await getJson(`${BASE}/${path}/scoreboard${query ? `?${query}` : ""}`);
  const list = json ? parseScoreboard(path, json) : (hit?.games ?? []);
  if (json) boards.set(key, { at: now, games: list });
  return list;
}

/**
 * The games the words could be about: the current slate of the one or two leagues they point at,
 * plus tomorrow's when "tomorrow" was said. Leagues that fail to load are skipped.
 */
export async function gamesFor(said: string, now = Date.now()): Promise<Game[]> {
  if (off()) return [];
  const out: Game[] = [];
  // A day named beyond today ("tomorrow", "on Sunday", "this weekend"): that day's slate too, two days at most.
  const when = whenSaid(said, now);
  const days = when && !when.past ? when.days.filter((d) => d > 0).slice(0, 2).map((d) => ymd(now + d * 86_400_000)) : [];
  // One at a time: a burst of requests is what gets a public feed to shut the door.
  for (const path of leaguesFor(said)) {
    out.push(...(await board(path, now).catch(() => [] as Game[])));
    for (const day of days) out.push(...(await board(path, now, day).catch(() => [] as Game[])));
  }
  // The same game can be on both lists.
  return out.filter((g, k) => out.findIndex((x) => x.league === g.league && x.id === g.id) === k);
}

/**
 * A team's next game, whatever day the words named: for a team that is off tonight, or the NFL early
 * in the week, when the slate still shows the games just played. Looks a day at a time and stops at
 * the first slate the team is on, so it is a few requests at most, one after another.
 */
export async function nextGameFor(said: string, now = Date.now()): Promise<GameMatch | null> {
  if (off()) return null;
  let paths = leaguesFor(said);
  // "Duke basketball": the school plays both, the words say which.
  const sport = /\b(basketball|hoops)\b/i.test(said) ? "basketball/" : /\bfootball\b/i.test(said) ? "football/" : null;
  if (sport && paths.some((p) => p.startsWith(sport))) paths = paths.filter((p) => p.startsWith(sport));
  const weekday = (ms: number) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(new Date(ms));
  for (const path of paths.slice(0, 2)) {
    // Football is played on a few days of the week; everything else within a few days.
    const football = path.startsWith("football/");
    const days = Array.from({ length: football ? 8 : 5 }, (_, k) => now + k * 86_400_000).filter((ms) => !football || (path === "football/nfl" ? /Thu|Sat|Sun|Mon/ : /Thu|Fri|Sat/).test(weekday(ms)));
    for (const [k, ms] of [null, ...days].entries()) {
      const games = await board(path, now, ms == null ? undefined : ymd(ms)).catch(() => [] as Game[]);
      const m = matchGame(said, games, now, { anyDay: true });
      if (m) return m;
      if (k >= 5) break;
    }
  }
  return null;
}

/** One game's current state, with its pre-game line and live win chance. Null when it cannot be read. */
export async function fetchGame(league: string, id: string, now = Date.now()): Promise<Game | null> {
  if (off() || priceOnly(league) || !leagueOf(league) || !/^\d{1,12}$/.test(id)) return null;
  const key = `${league}:${id}`;
  const hit = games.get(key);
  if (hit && now - hit.at < GAME_TTL) return hit.game;
  const json = await getJson(`${BASE}/${league}/summary?event=${id}`);
  let game = json ? parseSummary(league, json) : null;
  // The game page leaves out the scoreboard's tag ("NBA Cup - Group Play"): take it from that day's slate.
  if (game && !game.context?.note) {
    const day = Number.isFinite(Date.parse(game.start)) ? ymd(Date.parse(game.start)) : undefined;
    const listed = (await board(league, now, day).catch(() => [] as Game[])).find((g) => g.id === id);
    if (listed?.context) game = { ...game, context: { ...listed.context, ...(game.context?.confRecord ? { confRecord: game.context.confRecord } : {}), seasonType: game.context?.seasonType ?? listed.context.seasonType } };
  }
  if (game) games.set(key, { at: now, game, json });
  return game ?? hit?.game ?? null;
}

/** The game with the feed's whole game page (plays, drives, leaders), for the advisor. */
export async function fetchGameDetail(league: string, id: string, now = Date.now()): Promise<{ game: Game; json: unknown } | null> {
  const game = await fetchGame(league, id, now);
  const hit = games.get(`${league}:${id}`);
  return game ? { game, json: hit?.json ?? null } : null;
}

/** One league's current slate, finished games included (with their final scores). For settling logged slips. */
export async function slate(league: string, now = Date.now()): Promise<Game[]> {
  if (off() || priceOnly(league) || !leagueOf(league)) return [];
  return board(league, now).catch(() => [] as Game[]);
}

/** One league's games on one Eastern day ("20261117"), for knowing who a team plays that day. */
export async function slateOn(league: string, day: string, now = Date.now()): Promise<Game[]> {
  if (off() || priceOnly(league) || !leagueOf(league) || !/^\d{8}$/.test(day)) return [];
  return board(league, now, day).catch(() => [] as Game[]);
}
