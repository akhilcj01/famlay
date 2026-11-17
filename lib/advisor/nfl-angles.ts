import { NFL_ANGLE_KEYS, NFL_LEAGUE_ANGLES, NFL_LOGS, NFL_RECORDS, NFL_STREAKS, NFL_TEAM_ANGLES } from "./nfl-angle-data";

/**
 * The angles a seasoned NFL bettor reaches for, as facts: a team's record this season next to its
 * record in primetime, against the spread, and as an underdog, and what the angle itself has done
 * across the league. The last part matters most: a 12-2 primetime record is a story, and the
 * league-wide number says how much that kind of story has been worth.
 */
type Key = (typeof NFL_ANGLE_KEYS)[number];
const CODES: Record<string, string> = { WSH: "WAS", LAR: "LA" };
const rec = (team: string, key: Key): [number, number, number] | null => {
  const row = NFL_TEAM_ANGLES[CODES[team.toUpperCase()] ?? team.toUpperCase()];
  const r = row?.[NFL_ANGLE_KEYS.indexOf(key)];
  return r && r.length === 3 ? [r[0], r[1], r[2]] : null;
};
const show = (r: [number, number, number]) => `${r[0]}-${r[1]}${r[2] ? `-${r[2]}` : ""}`;
const games = (r: [number, number, number]) => r[0] + r[1] + r[2];
const rate = (r: number[]) => `${Math.round((r[0] / Math.max(1, r[0] + r[1])) * 100)}%`;

const code = (team: string) => CODES[team.toUpperCase()] ?? team.toUpperCase();

/**
 * Who a team has actually played: its games this season in the same setting as this one (home or
 * road), each with the result and the opponent's record. "0-4 on the road" reads differently when
 * the four were at Buffalo, Seattle, Kansas City and the Rams.
 */
export function scheduleLine(team: string, where: "home" | "road"): string | null {
  const log = (NFL_LOGS[code(team)] ?? []).filter((g) => (g[1] === 1) === (where === "home"));
  if (!log.length) return null;
  const games = log.slice(-6).map(([opp, , margin]) => {
    const r = NFL_RECORDS[opp];
    const result = margin > 0 ? `won by ${margin}` : margin < 0 ? `lost by ${-margin}` : "tied";
    return `${result} ${where === "home" ? "vs" : "at"} ${opp}${r ? ` (${r[0]}-${r[1]}${r[2] ? `-${r[2]}` : ""})` : ""}`;
  });
  return `${team} ${where === "home" ? "at home" : "on the road"} this season: ${games.join(", ")}`;
}

/** A run of covering or not covering the spread, when it is long enough to be talked about. */
export function streakLine(team: string): string | null {
  const n = NFL_STREAKS[code(team)];
  if (!n || Math.abs(n) < 4) return null;
  return n < 0 ? `${team} has failed to cover the spread in ${-n} straight games (pushes aside)` : `${team} has covered the spread in ${n} straight games (pushes aside)`;
}

/** Is a kick-off in primetime? Thursday or Monday, or 7pm Eastern or later. */
export function isPrimetime(startIso: string): boolean {
  const t = Date.parse(startIso);
  if (!Number.isFinite(t)) return false;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date(t));
  const day = parts.find((p) => p.type === "weekday")?.value ?? "";
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  return day === "Thu" || day === "Mon" || hour >= 19;
}

export type AngleGame = { home: string; away: string; start: string; /** The home side's handicap: -4.5 means the home side is favoured by 4.5. */ spreadHome: number | null };

/** The angles that apply to this game, as plain lines with the data's credit. Empty for a team the data does not have. */
export function angleLines(g: AngleGame): string[] {
  const out: string[] = [];
  const prime = isPrimetime(g.start);
  const dog = g.spreadHome == null || g.spreadHome === 0 ? null : g.spreadHome > 0 ? g.home : g.away;
  for (const team of [g.away, g.home]) {
    const season = rec(team, "su26");
    const seasonAts = rec(team, "ats26");
    const ats = rec(team, "ats");
    if (!season || !ats) continue;
    out.push(`${team} this season: ${show(season)} straight up${seasonAts ? `, ${show(seasonAts)} against the spread` : ""}. Since 2024: ${show(ats)} against the spread`);
    const pSu = rec(team, "prime_su");
    const pAts = rec(team, "prime_ats");
    if (prime && pSu && pAts && games(pSu) >= 3) out.push(`${team} in primetime since 2024: ${show(pSu)} straight up, ${show(pAts)} against the spread (${games(pSu)} games, a small sample)`);
    const side = rec(team, team === g.home ? "home_ats" : "road_ats");
    if (side) out.push(`${team} ${team === g.home ? "at home" : "on the road"} since 2024: ${show(side)} against the spread`);
    const sched = scheduleLine(team, team === g.home ? "home" : "road");
    if (sched) out.push(sched);
    const run = streakLine(team);
    if (run) out.push(run);
    if (dog === team) {
      const d = rec(team, "dog_ats");
      const dSu = rec(team, "dog_su");
      if (d && dSu) out.push(`${team} as an underdog since 2024: ${show(d)} against the spread, ${show(dSu)} straight up`);
    } else if (dog) {
      const f = rec(team, "fav_ats");
      if (f) out.push(`${team} as a favourite since 2024: ${show(f)} against the spread`);
    }
  }
  if (!out.length) return [];
  // What the angles themselves have been worth, league-wide: the check on any one team's story.
  const league = (key: string, what: string) => {
    const r = NFL_LEAGUE_ANGLES[key];
    if (r) out.push(`League-wide since 2024, ${what} are ${r[0]}-${r[1]}-${r[2]} against the spread (${rate(r)}; 52.4% is break-even)`);
  };
  if (prime && dog) league("prime_dog_ats", "primetime underdogs");
  if (dog) league(dog === g.home ? "home_dog_ats" : "road_dog_ats", dog === g.home ? "home underdogs" : "road underdogs");
  if (dog && g.spreadHome != null && Math.abs(g.spreadHome) >= 7) league("big_dog_ats", "underdogs of a touchdown or more");
  out.push("Records from nflverse, CC BY 4.0");
  return out;
}
