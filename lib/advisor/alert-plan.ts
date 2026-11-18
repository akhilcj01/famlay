/**
 * When the frequent scheduler has anything to do, from the scoreboards and the clock alone (no
 * database). Pure, so the timing can be tested. Times are Eastern, where the slates are set.
 *
 * - picks: from two hours before the day's first game (16:00 at the latest, 10:00 at the earliest),
 *   for 35 minutes, so a missed or late pass still lands one. Only once a day (claimed in the database).
 * - outs: after that, twice an hour until the last game starts.
 * - live: whenever a game is under way.
 * - results: 09:00 to 09:45, after the morning grading.
 * - hourly: the first pass of each hour from 09:00 to 01:00, to send what is waiting and check price
 *   alerts and slips.
 */
export type Tick = {
  day: string;
  yesterday: string;
  picks: boolean;
  outs: boolean;
  live: boolean;
  results: boolean;
  hourly: boolean;
  /** Leagues with a game still to start today, and with one being played. */
  leaguesBefore: string[];
  leaguesLive: string[];
  /** When today's picks go out (ms), null with no games. */
  picksAt: number | null;
};

type SlateGame = { league: string; state: "pre" | "in" | "post"; start: string };

const ET = "America/New_York";

function etParts(t: number) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: ET, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "numeric", minute: "numeric" });
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { day: `${p.year}${p.month}${p.day}`, hour: +p.hour % 24, minute: +p.minute };
}

/** The instant of hh:00 Eastern on the Eastern day of `t`. */
function etAt(t: number, hour: number): number {
  const p = etParts(t);
  const minsNow = p.hour * 60 + p.minute;
  const start = Math.floor(t / 60_000) * 60_000 - minsNow * 60_000;
  return start + hour * 3_600_000;
}

export const PICKS_LATEST_HOUR = 16;
export const PICKS_EARLIEST_HOUR = 10;
export const PICKS_WINDOW_MS = 35 * 60_000;

/** The league key ("nba") from a feed game's league, which may be the path ("basketball/nba"). */
const leagueKey = (l: string) => l.split("/").pop()!.toLowerCase();

export function planTick(now: number, games: SlateGame[]): Tick {
  const p = etParts(now);
  const yesterday = etParts(now - 24 * 3_600_000).day;
  const today = games.filter((g) => etParts(Date.parse(g.start)).day === p.day);
  const before = today.filter((g) => g.state === "pre");
  const live = games.filter((g) => g.state === "in");
  const first = today.length ? Math.min(...today.map((g) => Date.parse(g.start))) : null;
  const lastStart = before.length ? Math.max(...before.map((g) => Date.parse(g.start))) : null;
  const picksAt = first == null ? null : Math.max(etAt(now, PICKS_EARLIEST_HOUR), Math.min(etAt(now, PICKS_LATEST_HOUR), first - 2 * 3_600_000));
  const picks = picksAt != null && before.length > 0 && now >= picksAt && now < picksAt + PICKS_WINDOW_MS;
  const outs = picksAt != null && lastStart != null && now >= picksAt + PICKS_WINDOW_MS && now < lastStart && p.minute % 30 < 15;
  const hourly = p.minute < 15 && (p.hour >= 9 || p.hour < 1);
  return {
    day: p.day,
    yesterday,
    picks,
    outs,
    live: live.length > 0,
    results: p.hour === 9 && p.minute < 45,
    hourly,
    leaguesBefore: [...new Set(before.map((g) => leagueKey(g.league)))],
    leaguesLive: [...new Set(live.map((g) => leagueKey(g.league)))],
    picksAt,
  };
}

/** "25+" for the strike 24.5, "26+" for a whole-number 25 (over 25). */
export const plusLabel = (line: number) => `${Math.floor(line) + 1}+`;
