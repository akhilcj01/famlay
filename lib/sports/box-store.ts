import "server-only";
import type { PrismaClient } from "@prisma/client";
import { BOX_LEAGUES, parseBox, type Totals } from "./box";

/**
 * Finished games' box scores, kept in the database. A finished game never changes, so each is read
 * from the public scores feed once, gently (one request at a time, a pause between, and a refusal
 * stops the run), newest days first. Everything that needs more than one player's own log reads
 * from here: quarter-by-quarter lines, what a defence gives up, and tonight's list.
 */
const HOST = "https://site.api.espn.com/apis/site/v2/sports";
const PAUSE = 150;
const BACKOFF = 10 * 60_000;
let refusedAt = 0;
const off = () => process.env.SCORES_FEED === "off";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");

async function getJson(url: string): Promise<unknown | null> {
  if (off() || Date.now() - refusedAt < BACKOFF) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8_000), cache: "no-store", headers: { accept: "application/json" } });
    if (r.status === 403 || r.status === 429) {
      refusedAt = Date.now();
      console.warn(`[box] the feed refused a request (${r.status}); pausing for 10 minutes`);
      return null;
    }
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

const dayKey = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)).replace(/-/g, "");
/** The first day of the season a date falls in: basketball from mid October, football from September. */
export function seasonStart(league: string, now: number): Date {
  const d = new Date(now);
  const year = d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return new Date(Date.UTC(year, league === "nfl" ? 8 : 9, league === "nfl" ? 1 : 15));
}

export type LoadResult = { league: string; days: number; games: number; rows: number; stopped: "done" | "budget" | "refused" };

/** Store finished games not yet stored, newest days first, until the time or game budget runs out. */
export async function loadBoxScores(db: PrismaClient, o: { league: string; budgetMs?: number; maxGames?: number; now?: number }): Promise<LoadResult> {
  const cfg = BOX_LEAGUES[o.league];
  const now = o.now ?? Date.now();
  const until = Date.now() + (o.budgetMs ?? 40_000);
  const out: LoadResult = { league: o.league, days: 0, games: 0, rows: 0, stopped: "done" };
  if (!cfg || off()) return out;
  const done = new Set((await db.boxDay.findMany({ where: { league: o.league }, select: { day: true } })).map((d) => d.day));
  const today = dayKey(now);
  const first = seasonStart(o.league, now).getTime();
  for (let t = now; t >= first; t -= 86_400_000) {
    const day = dayKey(t);
    if (done.has(day)) continue;
    if (Date.now() > until || out.games >= (o.maxGames ?? 80)) return { ...out, stopped: "budget" };
    const board = await getJson(`${HOST}/${cfg.sport}/${cfg.path}/scoreboard?dates=${day}`);
    await sleep(PAUSE);
    if (!board) return { ...out, stopped: "refused" };
    const events = arr(obj(board).events).map(obj);
    const final = events.filter((e) => obj(obj(e.status).type).completed === true).map((e) => str(e.id)).filter((id) => /^\d{1,12}$/.test(id));
    const have = new Set((await db.playerGame.findMany({ where: { gameId: { in: final } }, select: { gameId: true }, distinct: ["gameId"] })).map((g) => g.gameId));
    let stored = have.size;
    for (const id of final) {
      if (have.has(id)) continue;
      if (Date.now() > until || out.games >= (o.maxGames ?? 80)) return { ...out, stopped: "budget" };
      const json = await getJson(`${HOST}/${cfg.sport}/${cfg.path}/summary?event=${id}`);
      await sleep(PAUSE);
      if (!json) return { ...out, stopped: "refused" };
      const box = parseBox(o.league, json);
      stored++;
      if (!box) continue;
      const data = box.rows.map((r) => ({ league: o.league, gameId: box.gameId, date: new Date(box.date), playerId: r.playerId, name: r.name, team: r.team, opp: r.opp, home: r.home, pos: r.pos, starter: r.starter, minutes: r.minutes, stats: JSON.stringify(r.stats), periods: JSON.stringify(r.periods) }));
      await db.$transaction([db.playerGame.deleteMany({ where: { gameId: box.gameId } }), db.playerGame.createMany({ data })]);
      out.games++;
      out.rows += data.length;
    }
    // A past day is closed once every game on it is finished and stored; a game still unfinished
    // two days on (postponed, cancelled) is not waited for.
    const settled = final.length === events.length || now - t > 2 * 86_400_000;
    if (day !== today && settled && stored >= final.length) {
      await db.boxDay.upsert({ where: { league_day: { league: o.league, day } }, create: { league: o.league, day, games: final.length }, update: { games: final.length } });
      out.days++;
    }
  }
  return out;
}

const cache = new Map<string, { at: number; rows: StoredGame[] }>();
let nextKick = 0;
let running = false;
/**
 * Top the store up in the background. While there is a backlog (a fresh database, or the start of
 * a season) it runs again a minute later; once caught up, at most every ten minutes per server.
 */
export async function topUpBoxScores(db: PrismaClient, budgetMs = 24_000): Promise<void> {
  if (off() || running || Date.now() < nextKick) return;
  running = true;
  let behind = false;
  try {
    for (const league of Object.keys(BOX_LEAGUES)) {
      const r = await loadBoxScores(db, { league, budgetMs: budgetMs / 2, maxGames: 120 });
      if (r.stopped === "budget") behind = true;
      if (r.games) cache.delete(league);
    }
  } catch (e) {
    console.warn("[box] top-up failed:", e instanceof Error ? e.message : e);
  } finally {
    running = false;
    nextKick = Date.now() + (behind ? 60_000 : 10 * 60_000);
  }
}

export type StoredGame = { gameId: string; date: string; playerId: string; name: string; team: string; opp: string; home: boolean; pos: string; minutes: number | null; stats: Totals; periods: Record<string, Totals> };
const parse = <T,>(s: string, empty: T): T => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return empty;
  }
};

/** Every stored line of this season for a league, newest first. Kept in memory for five minutes. */
export async function seasonRows(db: PrismaClient, league: string, now = Date.now()): Promise<StoredGame[]> {
  const hit = cache.get(league);
  if (hit && now - hit.at < 5 * 60_000) return hit.rows;
  const found = await db.playerGame.findMany({ where: { league, date: { gte: seasonStart(league, now) } }, orderBy: { date: "desc" }, select: { gameId: true, date: true, playerId: true, name: true, team: true, opp: true, home: true, pos: true, minutes: true, stats: true, periods: true } });
  const rows = found.map((r) => ({ ...r, date: r.date.toISOString(), stats: parse<Totals>(r.stats, {}), periods: parse<Record<string, Totals>>(r.periods, {}) }));
  cache.set(league, { at: now, rows });
  return rows;
}

/**
 * How much of the season is stored: days closed out of days played so far. A fresh database fills
 * newest first, so until this reaches the whole season a count from the store is "of the games
 * stored", not "this season", and must not be labelled as the season.
 */
export async function storeCoverage(db: PrismaClient, league: string, now = Date.now()): Promise<{ days: number; of: number; complete: boolean }> {
  const of = Math.max(1, Math.floor((now - seasonStart(league, now).getTime()) / 86_400_000));
  const days = await db.boxDay.count({ where: { league } }).catch(() => 0);
  // Today and yesterday are never closed, so a couple of days short is still everything.
  return { days, of, complete: days >= of - 2 };
}
