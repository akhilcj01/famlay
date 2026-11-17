/**
 * One finished game's box score, read from the scores feed's game summary: every player's line for
 * the game, and the same numbers quarter by quarter worked out from the play-by-play. Pure: the
 * summary in, rows out. A quarter-by-quarter number is only kept when the quarters add up to the
 * box score, so a misread play can never put a wrong split on screen.
 */
type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : typeof x === "number" ? String(x) : "");
const num = (x: unknown): number => Number.parseFloat(str(x).split(/[-/]/)[0]) || 0;

export type Totals = Record<string, number>;
export type BoxRow = {
  playerId: string;
  name: string;
  team: string;
  opp: string;
  home: boolean;
  /** Basketball: G, F or C. Football: empty (the box score does not say). */
  pos: string;
  starter: boolean;
  minutes: number | null;
  stats: Totals;
  /** Period number ("1" to "4", "OT") to that period's numbers; only stats whose periods add up. */
  periods: Record<string, Totals>;
};
export type Box = { gameId: string; date: string; home: string; away: string; rows: BoxRow[] };

export const BOX_LEAGUES: Record<string, { sport: string; path: string; periodStats: string[] }> = {
  nba: { sport: "basketball", path: "nba", periodStats: ["points", "rebounds", "assists", "threes"] },
  nfl: { sport: "football", path: "nfl", periodStats: ["passYards", "rushYards", "recYards", "receptions", "rushAttempts", "completions"] },
};

const NBA_KEYS: [string, string][] = [
  ["points", "points"],
  ["rebounds", "rebounds"],
  ["assists", "assists"],
  ["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "threes"],
  ["steals", "steals"],
  ["blocks", "blocks"],
  ["turnovers", "turnovers"],
  ["fouls", "fouls"],
];
const NFL_KEYS: Record<string, [string, string][]> = {
  passing: [["completions/passingAttempts", "completions"], ["passingYards", "passYards"], ["passingTouchdowns", "passTds"], ["interceptions", "interceptions"]],
  rushing: [["rushingAttempts", "rushAttempts"], ["rushingYards", "rushYards"], ["rushingTouchdowns", "rushTds"]],
  receiving: [["receptions", "receptions"], ["receivingYards", "recYards"], ["receivingTouchdowns", "recTds"]],
};

const posGroup = (abbr: string) => (/C/.test(abbr) && !/[GF]/.test(abbr) ? "C" : /G/.test(abbr) ? "G" : /F/.test(abbr) ? "F" : /C/.test(abbr) ? "C" : "");
const periodKey = (n: number, regulation: number) => (n > regulation ? "OT" : String(n));
const add = (into: Record<string, Totals>, period: string, stat: string, by: number) => {
  (into[period] ??= {})[stat] = (into[period][stat] ?? 0) + by;
};

/** Keep a stat's period numbers only when they add up to the box score (yards may be off by a few). */
function checked(periods: Record<string, Totals>, stats: Totals, keys: string[]): Record<string, Totals> {
  const out: Record<string, Totals> = {};
  for (const k of keys) {
    const sum = Object.values(periods).reduce((s, p) => s + (p[k] ?? 0), 0);
    const want = stats[k] ?? 0;
    const slack = /Yards$/.test(k) ? Math.max(2, Math.abs(want) * 0.03) : 0;
    if (Math.abs(sum - want) > slack) continue;
    for (const p of ["1", "2", "3", "4", "OT"]) if (periods[p] || p !== "OT") (out[p] ??= {})[k] = periods[p]?.[k] ?? 0;
  }
  return out;
}

/** A finished game's rows (or, with `live`, a game's rows so far), or null when the summary cannot be read. */
export function parseBox(league: string, json: unknown, o: { /** Read a game still being played: the lines so far. */ live?: boolean } = {}): Box | null {
  if (!BOX_LEAGUES[league]) return null;
  const root = obj(json);
  const comp = obj(arr(obj(root.header).competitions)[0]);
  if (!o.live && obj(obj(comp.status).type).completed !== true) return null;
  const sides = arr(comp.competitors).map(obj);
  const abbr = (side: string) => str(obj(sides.find((c) => str(c.homeAway) === side)?.team).abbreviation);
  const home = abbr("home");
  const away = abbr("away");
  const gameId = str(obj(root.header).id);
  const date = str(comp.date);
  if (!home || !away || !/^\d{1,12}$/.test(gameId) || !Number.isFinite(Date.parse(date))) return null;

  const byId = new Map<string, BoxRow>();
  for (const side of arr(obj(root.boxscore).players).map(obj)) {
    const team = str(obj(side.team).abbreviation);
    if (team !== home && team !== away) continue;
    for (const cat of arr(side.statistics).map(obj)) {
      const keys = arr(cat.keys).map(str);
      const want = league === "nba" ? NBA_KEYS : (NFL_KEYS[str(cat.name)] ?? []);
      if (!want.length) continue;
      for (const a of arr(cat.athletes).map(obj)) {
        const who = obj(a.athlete);
        const id = str(who.id);
        const stats = arr(a.stats);
        if (!/^\d{1,12}$/.test(id) || a.didNotPlay === true || !stats.length) continue;
        const row = byId.get(id) ?? { playerId: id, name: str(who.displayName), team, opp: team === home ? away : home, home: team === home, pos: league === "nba" ? posGroup(str(obj(who.position).abbreviation)) : "", starter: a.starter === true, minutes: null, stats: {}, periods: {} };
        for (const [from, to] of want) {
          const i = keys.indexOf(from);
          if (i >= 0) row.stats[to] = num(stats[i]);
        }
        if (league === "nba") row.minutes = num(stats[keys.indexOf("minutes")]) || null;
        byId.set(id, row);
      }
    }
  }
  let rows = [...byId.values()];
  if (league === "nba") rows = rows.filter((r) => (r.minutes ?? 0) > 0);
  if (league === "nfl") for (const r of rows) r.stats.touchdowns = (r.stats.rushTds ?? 0) + (r.stats.recTds ?? 0);
  if (!rows.length) return null;

  const raw = new Map<string, Record<string, Totals>>(rows.map((r) => [r.playerId, {}]));
  if (league === "nba") {
    for (const p of arr(root.plays).map(obj)) {
      const period = periodKey(Number(obj(p.period).number) || 0, 4);
      const who = arr(p.participants).map((x) => str(obj(obj(x).athlete).id));
      const first = raw.get(who[0] ?? "");
      if (p.scoringPlay === true) {
        const worth = Number(p.scoreValue) || 0;
        if (first) {
          add(first, period, "points", worth);
          if (worth === 3) add(first, period, "threes", 1);
        }
        const helper = raw.get(who[1] ?? "");
        if (helper && /assists\)/.test(str(p.text))) add(helper, period, "assists", 1);
      } else if (first && /rebound/i.test(str(obj(p.type).text))) add(first, period, "rebounds", 1);
    }
  } else {
    // Football plays name people as "P.Mahomes": matched to the one player in this game with that
    // initial and last name. A name two players share is left alone.
    const short = new Map<string, string | null>();
    const keyOf = (initial: string, last: string) => `${initial}.${last.replace(/[\s.]/g, "")}`.toLowerCase();
    for (const r of rows) {
      const parts = r.name.replace(/\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i, "").split(/\s+/);
      const key = keyOf(parts[0][0], parts.slice(1).join(""));
      short.set(key, short.has(key) ? null : r.playerId);
    }
    const find = (said: string) => raw.get(short.get(keyOf(said[0], said.slice(said.indexOf(".") + 1))) ?? "");
    const NAME = "([A-Z][A-Za-z]*\\.\\s?(?:St\\. ?)?[A-Z][A-Za-z'-]+)";
    const PASS = new RegExp(`^${NAME} pass (?!incomplete)[^.]*? to ${NAME}(.*)$`);
    const RUN = new RegExp(`^${NAME} (?!pass|sacked|kicks|punts|spiked)(.*)$`);
    // "for 6 yards", "for no gain": the yards as the play says them, up to the first full stop.
    const gained = (rest: string) => {
      const m = /for (-?\d+) yards?|for no gain/.exec(rest);
      return m ? Number(m[1] ?? 0) : null;
    };
    for (const drive of arr(obj(root.drives).previous).map(obj)) {
      for (const p of arr(drive.plays).map(obj)) {
        const kind = str(obj(p.type).text);
        if (/two-point|kickoff|punt|field goal|extra point|sack|timeout|end of|end period|penalty|warning/i.test(kind)) continue;
        // Drop "(Shotgun)" and "C.Lomu reported in as eligible." from the front.
        const text = str(p.text)
          .replace(/[A-Z][A-Za-z]*\.[A-Za-z'-]+ reported in as eligible\.\s*/g, "")
          .replace(/^(\s*\([^)]*\)\s*)+/, "")
          .trim();
        if (/no play/i.test(text)) continue;
        const period = periodKey(Number(obj(p.period).number) || 0, 4);
        const pass = PASS.exec(text);
        const run = pass ? null : RUN.exec(text);
        if (pass) {
          const yards = gained(pass[3]);
          const qb = find(pass[1]);
          const rec = find(pass[2]);
          if (yards == null) continue;
          if (qb) (add(qb, period, "passYards", yards), add(qb, period, "completions", 1));
          if (rec) (add(rec, period, "recYards", yards), add(rec, period, "receptions", 1));
        } else if (run && /rush|fumble/i.test(kind)) {
          const yards = gained(run[2]);
          const back = find(run[1]);
          if (back && yards != null) (add(back, period, "rushYards", yards), add(back, period, "rushAttempts", 1));
        }
      }
    }
  }
  for (const r of rows) r.periods = checked(raw.get(r.playerId) ?? {}, r.stats, BOX_LEAGUES[league].periodStats.filter((k) => k in r.stats));
  return { gameId, date, home, away, rows };
}
