import { NFL_DEFENSE, NFL_OFFENSE, NFL_TABLE } from "./nfl-data";

/**
 * "What usually happens from here": how NFL drives have ended from the same down, distance and part
 * of the field, and how this offense's and this defense's drives have gone this season from where
 * this one started. Pure lookups in a table built from three seasons of plays (nfl-data.ts).
 */
export type Outcomes = { n: number; td: number; fg: number; punt: number; turnover: number };

const ZONES = [5, 10, 20, 35, 50, 65, 80, 99];
const STARTS = [20, 50, 79, 99];
const bucket = (edges: number[], y: number) => Math.max(0, edges.findIndex((e) => y <= e) < 0 ? edges.length - 1 : edges.findIndex((e) => y <= e));
const distance = (toGo: number) => (toGo <= 2 ? 0 : toGo <= 6 ? 1 : toGo <= 10 ? 2 : 3);
const sum = (rows: number[][]): Outcomes => {
  const c = [0, 1, 2, 3, 4].map((k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0));
  const n = c.reduce((a, b) => a + b, 0);
  return { n, td: n ? c[0] / n : 0, fg: n ? c[1] / n : 0, punt: n ? c[2] / n : 0, turnover: n ? c[3] / n : 0 };
};
/** Fewer plays than this is too few to quote. */
const ENOUGH = 80;

/**
 * How drives ended, league-wide, from this down, distance and spot. When that exact situation is
 * rare the distance is dropped (any distance on that down from there); null when even that is thin.
 */
export function leagueTendency(down: number, toGo: number, yardsToEndzone: number): (Outcomes & { exact: boolean }) | null {
  if (!Number.isInteger(down) || down < 1 || down > 4 || !(yardsToEndzone >= 1 && yardsToEndzone <= 99) || !(toGo >= 1)) return null;
  const z = bucket(ZONES, yardsToEndzone);
  const exact = sum([NFL_TABLE[down - 1][distance(toGo)][z]]);
  if (exact.n >= ENOUGH) return { ...exact, exact: true };
  const any = sum(NFL_TABLE[down - 1].map((d) => d[z]));
  return any.n >= ENOUGH ? { ...any, exact: false } : null;
}

/** The scores feed's team codes that differ from the data's. */
const CODES: Record<string, string> = { WSH: "WAS", LAR: "LA" };

/** This season's drives by a team's offense, or against its defense, that began in the same part of the field. */
export function teamDrives(team: string, side: "offense" | "defense", startToEndzone: number): Outcomes | null {
  const rows = (side === "offense" ? NFL_OFFENSE : NFL_DEFENSE)[CODES[team.toUpperCase()] ?? team.toUpperCase()];
  if (!rows || !(startToEndzone >= 1 && startToEndzone <= 99)) return null;
  const o = sum([rows[bucket(STARTS, startToEndzone)]]);
  return o.n >= 8 ? o : null;
}

const pct = (p: number) => `${Math.round(p * 100)}%`;
const ordinal = (d: number) => ["1st", "2nd", "3rd", "4th"][d - 1];
const WHERE = ["inside the opponent's 20", "in the opponent's half", "between its own 20 and midfield", "inside its own 20"];
const split = (o: Outcomes) => `touchdown ${pct(o.td)}, field goal ${pct(o.fg)}, punt ${pct(o.punt)}, turnover ${pct(o.turnover)}`;

export type Spot = { down: number | null; toGo: number | null; yardsToEndzone: number | null; offense: string | null; defense: string | null; driveStart: number | null };

/** The history for a spot as plain lines, with the data's credit. Empty when there is nothing solid to say. */
export function tendencyLines(s: Spot): string[] {
  const out: string[] = [];
  const league = s.down && s.toGo && s.yardsToEndzone ? leagueTendency(s.down, s.toGo, s.yardsToEndzone) : null;
  if (league && s.down && s.yardsToEndzone) out.push(`NFL history (2024 to 2026): on ${ordinal(s.down)} down${league.exact ? ` and ${s.toGo}` : ""} about ${s.yardsToEndzone} yards from the end zone, the drive ended in a ${split(league)} (${league.n.toLocaleString("en-US")} plays)`);
  const where = s.driveStart != null ? WHERE[bucket(STARTS, s.driveStart)] : null;
  const off = s.offense && s.driveStart != null ? teamDrives(s.offense, "offense", s.driveStart) : null;
  const def = s.defense && s.driveStart != null ? teamDrives(s.defense, "defense", s.driveStart) : null;
  if (off && where) out.push(`${s.offense} this season, drives starting ${where}: ${split(off)} (${off.n} drives)`);
  if (def && where) out.push(`Against ${s.defense} this season, drives starting ${where}: ${split(def)} (${def.n} drives)`);
  if (out.length) out.push("History from nflverse, CC BY 4.0");
  return out;
}

/**
 * The chance this drive ends in a touchdown, or in any score: the league's number for the spot,
 * leaned a little toward how this offense and this defense have done from where the drive began.
 */
export function driveChance(s: Spot, what: "touchdown" | "score"): { chance: number; n: number } | null {
  const league = s.down && s.toGo && s.yardsToEndzone ? leagueTendency(s.down, s.toGo, s.yardsToEndzone) : null;
  if (!league) return null;
  const of = (o: Outcomes) => (what === "touchdown" ? o.td : o.td + o.fg);
  let p = of(league);
  const startLeague = s.driveStart != null ? sum(Object.values(NFL_OFFENSE).map((rows) => rows[bucket(STARTS, s.driveStart as number)])) : null;
  for (const t of [s.offense && s.driveStart != null ? teamDrives(s.offense, "offense", s.driveStart) : null, s.defense && s.driveStart != null ? teamDrives(s.defense, "defense", s.driveStart) : null]) {
    if (!t || !startLeague || startLeague.n < 200) continue;
    // How much better or worse than the league this team has been from there, trusted in proportion
    // to how many drives that is (30 drives count for half).
    const weight = t.n / (t.n + 30);
    p += (of(t) - of(startLeague)) * weight * 0.5;
  }
  return { chance: Math.min(0.97, Math.max(0.01, p)), n: league.n };
}
