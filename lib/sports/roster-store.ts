import "server-only";
import type { PrismaClient } from "@prisma/client";
import { BOX_LEAGUES } from "./box";
import { DEPTH_POSITIONS, parseDepth, parseInjuries, parseTeams, type DepthEntry, type Injury } from "./roster";

/**
 * Depth charts and the injury report, read from the public scores feed and kept. Depth charts are
 * read once or twice a day, one team at a time with a pause between (the morning job does it, so a
 * person never waits on thirty requests); the injury report is one request, re-read every ten
 * minutes when asked for, since it changes up to tip-off. A refusal pauses the feed for ten minutes.
 */
const HOST = "https://site.api.espn.com/apis/site/v2/sports";
const PAUSE = 200;
const BACKOFF = 10 * 60_000;
let refusedAt = 0;
const off = () => process.env.SCORES_FEED === "off";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function getJson(url: string, timeout = 8_000): Promise<unknown | null> {
  if (off() || Date.now() - refusedAt < BACKOFF) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(timeout), cache: "no-store", headers: { accept: "application/json" } });
    if (r.status === 403 || r.status === 429) {
      refusedAt = Date.now();
      console.warn(`[roster] the feed refused a request (${r.status}); pausing for 10 minutes`);
      return null;
    }
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export type Depth = { at: number; players: Record<string, DepthEntry>; teams: Record<string, string> };
const DEPTH_TTL = 20 * 3_600_000;
const depthCache = new Map<string, Depth>();

/** Read every team's depth chart and keep it. For the morning job; takes several seconds. */
const reading = new Set<string>();
export async function refreshDepth(db: PrismaClient, league: string): Promise<{ teams: number; players: number }> {
  const cfg = BOX_LEAGUES[league];
  if (!cfg || !DEPTH_POSITIONS[league] || off() || reading.has(league)) return { teams: 0, players: 0 };
  reading.add(league);
  try {
    return await readDepth(db, league, cfg);
  } finally {
    reading.delete(league);
  }
}

async function readDepth(db: PrismaClient, league: string, cfg: { sport: string; path: string }): Promise<{ teams: number; players: number }> {
  const list = await getJson(`${HOST}/${cfg.sport}/${cfg.path}/teams`);
  const teams = list ? parseTeams(list) : [];
  const out: Depth = { at: Date.now(), players: {}, teams: {} };
  let read = 0;
  const until = Date.now() + 22_000;
  for (const t of teams) {
    out.teams[t.name] = t.abbr;
    // A slow feed must not run a job out of time: stop, and keep yesterday's unless most teams were read.
    if (Date.now() > until) break;
    const json = await getJson(`${HOST}/${cfg.sport}/${cfg.path}/teams/${t.id}/depthcharts`, 4_000);
    await sleep(PAUSE);
    if (!json) continue;
    read++;
    for (const e of parseDepth(league, json)) out.players[e.id] = e;
  }
  // Half the league missing means something went wrong: keep yesterday's rather than a thin one.
  if (!teams.length || read < teams.length / 2) return { teams: read, players: 0 };
  depthCache.set(league, out);
  await db.modelState.upsert({ where: { key: `depth:${league}` }, create: { key: `depth:${league}`, value: JSON.stringify(out) }, update: { value: JSON.stringify(out) } }).catch(() => {});
  return { teams: read, players: Object.keys(out.players).length };
}

/** The kept depth charts, or null before the first read. Never reaches the feed. */
export async function depthOf(db: PrismaClient, league: string): Promise<Depth | null> {
  const hit = depthCache.get(league);
  if (hit && Date.now() - hit.at < DEPTH_TTL) return hit;
  const row = await db.modelState.findUnique({ where: { key: `depth:${league}` } }).catch(() => null);
  if (!row) return hit ?? null;
  try {
    const d = JSON.parse(row.value) as Depth;
    depthCache.set(league, d);
    return d;
  } catch {
    return null;
  }
}

/** A player's position from the depth chart (PG, SG, SF, PF, C; QB, RB, WR, TE), or "" when he is not on one. */
export const positionOf = (d: Depth | null, playerId: string): string => d?.players[playerId]?.pos ?? "";

const injuryCache = new Map<string, { at: number; list: Injury[] }>();
/** The league's injury report: re-read at most every ten minutes, and kept for when the feed is slow. */
export async function injuriesOf(league: string, now = Date.now()): Promise<Injury[]> {
  const cfg = BOX_LEAGUES[league];
  if (!cfg) return [];
  const hit = injuryCache.get(league);
  if (hit && now - hit.at < 10 * 60_000) return hit.list;
  const json = await getJson(`${HOST}/${cfg.sport}/${cfg.path}/injuries`, 5_000);
  if (!json) return hit?.list ?? [];
  const list = parseInjuries(json);
  injuryCache.set(league, { at: now, list });
  return list;
}
