/**
 * Who plays where, and who is hurt, from the public scores feed: each team's depth chart (five
 * basketball positions, football's QB, RB, WR and TE, and who is listed first) and the league's
 * injury report. Pure: the feed's JSON in, plain lists out.
 */
type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : typeof x === "number" ? String(x) : "");

/** The positions a depth chart is read for. Others (linemen, defence, kickers) are not prop players. */
export const DEPTH_POSITIONS: Record<string, string[]> = {
  nba: ["PG", "SG", "SF", "PF", "C"],
  nfl: ["QB", "RB", "WR", "TE"],
};
export const POSITION_NAMES: Record<string, string> = {
  PG: "point guards",
  SG: "shooting guards",
  SF: "small forwards",
  PF: "power forwards",
  C: "centers",
  G: "guards",
  F: "forwards",
  QB: "quarterbacks",
  RB: "running backs",
  WR: "wide receivers",
  TE: "tight ends",
};

export type DepthEntry = { id: string; name: string; team: string; pos: string; /** 0 is listed first: the starter. */ rank: number };

/**
 * One team's depth chart. A player listed at several spots keeps the one where he is highest
 * (Kyrie Irving first at point guard and fourth at shooting guard is a point guard).
 */
export function parseDepth(league: string, json: unknown): DepthEntry[] {
  const want = DEPTH_POSITIONS[league] ?? [];
  const root = obj(json);
  const team = str(obj(root.team).abbreviation);
  if (!team) return [];
  const best = new Map<string, DepthEntry>();
  for (const chart of arr(root.depthchart).map(obj)) {
    for (const spot of Object.values(obj(chart.positions)).map(obj)) {
      const pos = str(obj(spot.position).abbreviation).toUpperCase();
      if (!want.includes(pos)) continue;
      arr(spot.athletes)
        .map(obj)
        .forEach((a, rank) => {
          const id = str(a.id);
          if (!/^\d{1,12}$/.test(id)) return;
          const have = best.get(id);
          if (!have || rank < have.rank) best.set(id, { id, name: str(a.displayName), team, pos, rank });
        });
    }
  }
  return [...best.values()];
}

/** The league's teams, for reading each depth chart: feed id, abbreviation, full name. */
export function parseTeams(json: unknown): { id: string; abbr: string; name: string }[] {
  const teams = arr(obj(arr(obj(arr(obj(json).sports)[0]).leagues)[0]).teams);
  return teams.map((t) => obj(obj(t).team)).map((t) => ({ id: str(t.id), abbr: str(t.abbreviation), name: str(t.displayName) })).filter((t) => /^\d{1,4}$/.test(t.id) && t.abbr);
}

export type Injury = {
  id: string;
  name: string;
  /** The team's full name as the report gives it ("Atlanta Hawks"). */
  teamName: string;
  /** "Out", "Doubtful", "Questionable", "Day-To-Day", "Probable", ... */
  status: string;
  /** The report's one-line note: "Landale (hip) won't play Wednesday in Oklahoma City." */
  note: string;
  date: string;
  returnDate: string | null;
};

/** The league injury report. The player's feed id is read off his player-card link. */
export function parseInjuries(json: unknown): Injury[] {
  const out: Injury[] = [];
  for (const team of arr(obj(json).injuries).map(obj)) {
    const teamName = str(team.displayName);
    for (const inj of arr(team.injuries).map(obj)) {
      const who = obj(inj.athlete);
      const link = arr(who.links).map((l) => str(obj(l).href)).find((h) => /\/id\/\d+/.test(h)) ?? "";
      const id = /\/id\/(\d{1,12})/.exec(link)?.[1] ?? "";
      const name = str(who.displayName);
      if (!name) continue;
      out.push({ id, name, teamName, status: str(inj.status), note: noteOf(str(inj.shortComment)), date: str(inj.date), returnDate: str(obj(inj.details).returnDate) || null });
    }
  }
  return out;
}

/** How sure it is that a player sits: 1 out, 0.75 doubtful, 0.4 questionable, 0.25 day to day, 0.1 probable. */
export function sitChance(status: string): number {
  const s = status.toLowerCase();
  if (/^out|suspen|injured reserve|^ir\b|reserve/.test(s)) return 1;
  if (/doubt/.test(s)) return 0.75;
  if (/question/.test(s)) return 0.4;
  if (/day.to.day|game.time/.test(s)) return 0.25;
  if (/probable/.test(s)) return 0.1;
  return 0;
}

/** The feed's injury comment as one tidy sentence or two: cut at a sentence end when long, ending in exactly one period ("Orlando.." never). */
export function noteOf(text: string): string {
  let t = text.replace(/\s+/g, " ").trim();
  if (!t) return "";
  if (t.length > 240) {
    const cut = t.slice(0, 240);
    const end = cut.lastIndexOf(". ");
    t = end > 60 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "");
  }
  return `${t.replace(/[\s.…]+$/, "")}.`;
}
