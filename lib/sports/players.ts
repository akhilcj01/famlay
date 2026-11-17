import "server-only";

/**
 * Players, from the scores feed's public pages: finding one by name, and their game log for the
 * season. Free, unofficial, and asked gently: answers are kept for a while, and a refusal means
 * leaving the feed alone for ten minutes. Never throws; null means "could not read it".
 */
const HOST = "https://site.web.api.espn.com/apis/common/v3";
const TIMEOUT = 4_000;
const BACKOFF = 10 * 60_000;
const SEARCH_TTL = 24 * 3_600_000;
const LOG_TTL = 10 * 60_000;
let refusedAt = 0;
const off = () => process.env.SCORES_FEED === "off";

async function getJson(url: string): Promise<unknown | null> {
  if (off() || Date.now() - refusedAt < BACKOFF) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT), cache: "no-store", headers: { accept: "application/json" } });
    if (r.status === 403 || r.status === 429) {
      refusedAt = Date.now();
      console.warn(`[players] the feed refused a request (${r.status}); pausing for 10 minutes`);
      return null;
    }
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");

export type Player = { id: string; name: string; sport: string; league: string; team: string; position: string };
/** Leagues whose game logs the app reads. */
const LEAGUES = new Set(["nba", "wnba", "nfl", "nhl", "mlb", "mens-college-basketball", "college-football"]);
const covered = (i: Json) => LEAGUES.has(str(i.league)) || str(i.sport) === "soccer";

const found = new Map<string, { at: number; player: Player | null }>();
const logs = new Map<string, { at: number; json: unknown }>();
const keep = <V>(m: Map<string, V>, max: number) => {
  if (m.size > max) for (const k of [...m.keys()].slice(0, m.size - max)) m.delete(k);
};

/** The best-known active player by that name in a league the app covers. */
export async function findPlayer(name: string, now = Date.now(), initial = ""): Promise<Player | null> {
  const q = name.trim().toLowerCase().slice(0, 60);
  if (!/^[a-z0-9 .'-]{3,60}$/.test(q)) return null;
  const key = `${q}|${initial}`;
  const hit = found.get(key);
  if (hit && now - hit.at < SEARCH_TTL) return hit.player;
  const json = await getJson(`${HOST}/search?query=${encodeURIComponent(q)}&limit=8&type=player`);
  if (!json) return hit?.player ?? null;
  const item = arr(obj(json).items)
    .map(obj)
    .find((i) => covered(i) && i.isRetired !== true && /^\d{1,12}$/.test(str(i.id)) && str(i.displayName).toLowerCase().startsWith(initial));
  const player: Player | null = item
    ? { id: str(item.id), name: str(item.displayName), sport: str(item.sport), league: str(item.league), team: str(obj(arr(item.teamRelationships)[0]).displayName), position: str(obj(item.position).abbreviation) || str(item.position) }
    : null;
  found.set(key, { at: now, player });
  keep(found, 500);
  return player;
}

/**
 * The same, forgiving a misspelt first name ("lebrn james"): when the whole name finds nobody, the
 * last name is searched and the first player whose first name starts with the same letter is taken.
 */
export async function findPlayerLoose(name: string, now = Date.now()): Promise<Player | null> {
  const exact = await findPlayer(name, now);
  const words = name.trim().toLowerCase().split(/\s+/);
  if (exact || words.length < 2 || words[words.length - 1].length < 3) return exact;
  return findPlayer(words[words.length - 1], now, words[0][0]);
}

/** A player's game log as the feed gives it: the current season, or an earlier one by year. */
export async function playerLog(p: Player, now = Date.now(), season?: string | null): Promise<unknown | null> {
  if (!/^[a-z-]{3,30}$/.test(p.sport) || !/^[a-z0-9.-]{2,40}$/.test(p.league) || !/^\d{1,12}$/.test(p.id)) return null;
  if (season && !/^\d{4}$/.test(season)) return null;
  const key = `${p.league}:${p.id}:${season ?? ""}`;
  const hit = logs.get(key);
  // A finished season never changes, so it is kept for a day.
  if (hit && now - hit.at < (season ? SEARCH_TTL : LOG_TTL)) return hit.json;
  const json = await getJson(`${HOST}/sports/${p.sport}/${p.league}/athletes/${p.id}/gamelog${season ? `?season=${season}` : ""}`);
  if (!json) return hit?.json ?? null;
  logs.set(key, { at: now, json });
  keep(logs, 300);
  return json;
}
