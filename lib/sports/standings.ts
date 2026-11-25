/**
 * Where every team stands in its conference and division, read from the scores feed's free
 * standings page (pro leagues: NBA, NFL, NHL, MLB). The parse is pure and tested; the fetch is
 * cached for hours and fails to "nothing known", so a slow feed never holds an answer up.
 * Nothing about the user is sent: only the league path.
 */
type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x.trim() : typeof x === "number" ? String(x) : "");

export type Standing = {
  abbr: string;
  name: string;
  conference: string;
  division: string | null;
  overall: string | null;
  home: string | null;
  road: string | null;
  /** Record against the teams in its own division, and in its own conference (league in baseball). */
  vsDiv: string | null;
  vsConf: string | null;
  lastTen: string | null;
  streak: string | null;
  /** Place in the conference ("4"), as the feed ranks it. */
  seed: string | null;
};
export type Table = Map<string, Standing>;

/** The conferences ("Eastern Conference", "American League") with their divisions, as one row per team. */
export function parseStandings(json: unknown): Table {
  const out: Table = new Map();
  const read = (entry: Json, conference: string, division: string | null) => {
    const t = obj(entry.team);
    const abbr = str(t.abbreviation);
    if (!abbr) return;
    const stats = arr(entry.stats).map(obj);
    const by = (...types: string[]) => {
      for (const ty of types) {
        const s = stats.find((x) => str(x.type) === ty || str(x.name) === ty);
        const v = str(s?.summary) || str(s?.displayValue);
        if (v && v !== "-") return v;
      }
      return null;
    };
    out.set(abbr, {
      abbr,
      name: str(t.displayName) || str(t.name) || abbr,
      conference,
      division,
      overall: by("total"),
      home: by("home"),
      road: by("road"),
      vsDiv: by("vsdiv", "intradivision", "divisionrecord"),
      vsConf: by("vsconf", "intraleague"),
      lastTen: by("lasttengames"),
      streak: by("streak"),
      seed: by("playoffseed"),
    });
  };
  for (const c of arr(obj(json).children).map(obj)) {
    const conference = str(c.name);
    const divisions = arr(c.children).map(obj);
    if (divisions.length) for (const d of divisions) for (const e of arr(obj(d.standings).entries).map(obj)) read(e, conference, str(d.name) || null);
    else for (const e of arr(obj(c.standings).entries).map(obj)) read(e, conference, null);
  }
  return out;
}

/** Leagues whose standings are worth reading: conferences and divisions that decide the playoffs. */
export const STANDINGS_LEAGUES = ["basketball/nba", "football/nfl", "hockey/nhl", "baseball/mlb"];

const TTL = 3 * 3_600_000;
const tables = new Map<string, { at: number; table: Table }>();

/** One league's standings, cached for three hours. An empty table when the feed does not answer. */
export async function standingsOf(league: string, now = Date.now()): Promise<Table> {
  if (process.env.SCORES_FEED === "off" || !STANDINGS_LEAGUES.includes(league)) return new Map();
  const hit = tables.get(league);
  if (hit && now - hit.at < TTL) return hit.table;
  try {
    const r = await fetch(`https://site.api.espn.com/apis/v2/sports/${league}/standings?level=3`, { signal: AbortSignal.timeout(3_000), cache: "no-store", headers: { accept: "application/json" } });
    if (!r.ok) return hit?.table ?? new Map();
    const table = parseStandings(await r.json());
    if (table.size) tables.set(league, { at: now, table });
    return table.size ? table : (hit?.table ?? new Map());
  } catch {
    return hit?.table ?? new Map();
  }
}

/** A game on a team's schedule that the league tagged ("NBA Cup - Group Play", a playoff round). */
export type TaggedGame = { id: string; date: string; note: string; opp: string; home: boolean; /** Null until it has been played. */ won: boolean | null; us: number | null; them: number | null };

/** The tagged games on one team's schedule this season. Pure. */
export function parseTagged(json: unknown, abbr: string): TaggedGame[] {
  const out: TaggedGame[] = [];
  for (const e of arr(obj(json).events).map(obj)) {
    const c = obj(arr(e.competitions)[0]);
    const note = arr(c.notes).map(obj).map((n) => str(n.headline)).find(Boolean) ?? arr(e.notes).map(obj).map((n) => str(n.headline)).find(Boolean);
    if (!note) continue;
    const cs = arr(c.competitors).map(obj);
    const mine = cs.find((x) => str(obj(x.team).abbreviation) === abbr);
    const other = cs.find((x) => x !== mine);
    if (!mine || !other) continue;
    const done = obj(obj(c.status).type).completed === true;
    const score = (x: Json) => {
      const s = obj(x.score);
      const v = Number(str(s.value) || str(s.displayValue) || str(x.score));
      return Number.isFinite(v) ? v : null;
    };
    out.push({ id: str(e.id), date: str(e.date), note, opp: str(obj(other.team).abbreviation), home: str(mine.homeAway) === "home", won: done ? mine.winner === true : null, us: done ? score(mine) : null, them: done ? score(other) : null });
  }
  return out;
}

const schedules = new Map<string, { at: number; games: TaggedGame[] }>();
/** A team's tagged games this season (Cup, playoffs), cached for three hours. Empty when the feed does not answer. */
export async function taggedGamesOf(league: string, abbr: string, now = Date.now()): Promise<TaggedGame[]> {
  if (process.env.SCORES_FEED === "off" || !STANDINGS_LEAGUES.includes(league) || !/^[A-Z]{2,4}$/.test(abbr)) return [];
  const key = `${league}:${abbr}`;
  const hit = schedules.get(key);
  if (hit && now - hit.at < TTL) return hit.games;
  try {
    const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/${league}/teams/${abbr.toLowerCase()}/schedule`, { signal: AbortSignal.timeout(3_000), cache: "no-store", headers: { accept: "application/json" } });
    if (!r.ok) return hit?.games ?? [];
    const games = parseTagged(await r.json(), abbr);
    schedules.set(key, { at: now, games });
    return games;
  } catch {
    return hit?.games ?? [];
  }
}
