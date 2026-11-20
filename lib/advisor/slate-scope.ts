/**
 * Which of the coming games someone means when they ask for picks: by start time ("the 7 o'clock
 * and 7:30 games", "anything tipping at 10", "seven thirty"), by part of the slate ("the early games",
 * "late games", "afternoon", "primetime", "after 9", "before 8"), and whether they want one pick from
 * each game ("a line for each game"). Times are the asker's own clock (their time zone, Eastern when
 * unknown). Pure: words in, a scope out; the games are matched against it where the picks are made.
 */
import { isTeamWord, teamNamesSaid } from "@/lib/sports/game";

export type SlateScope = {
  /** Start slots asked for, minutes after local midnight, each with how far after it a start may be. */
  times: { at: number; within: number }[];
  /** A part of the slate. "early" and "late" are read against the starts on offer, the rest by clock. */
  window: { from: number; to: number } | "early" | "late" | null;
  /** One pick from each game in scope. */
  perGame: boolean;
  /**
   * Which day: "next" is the first day that has games at the times asked for (so "the 7 o'clock
   * games" is tonight's, not Thursday's too), or a day said outright.
   */
  day: "next" | "today" | "tomorrow" | number;
  /** Exact start times picked from a list (the parlay builder's "When" chips), as ISO times. */
  exact?: string[];
  /** Teams whose games are meant ("the grizzlies game", "memphis and washington"), as said. */
  teams?: string[];
  /** How it is said back: "the 7:00 and 7:30 PM games". */
  said: string;
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, noon: 12 };
const WORD_MIN: Record<string, number> = { thirty: 30, fifteen: 15, fortyfive: 45, "o'clock": 0, oclock: 0 };
const HOUR = "(1[0-2]|0?[1-9]|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|noon)";
const MINS = "(?::([0-5]\\d)|\\s?(thirty|fifteen|forty[- ]?five|o'?clock))";
const AMPM = "(a\\.?m\\.?|p\\.?m\\.?)";
const ZONE = "(?:\\s?(?:et|est|edt|eastern|ct|cst|central|mt|mst|mountain|pt|pst|pdt|pacific)\\b)?";
/** Any time: "7", "7:30", "seven thirty", "7pm", "7 o'clock". */
const TIME = `${HOUR}${MINS}?(?:\\s?${AMPM})?${ZONE}`;
/** A time that says it is one by itself: it has minutes, "o'clock" or AM/PM. */
const CLEAR = new RegExp(`(?:^|[^a-z0-9:.$+-])${HOUR}(?:${MINS}(?:\\s?${AMPM})?|\\s?${AMPM})${ZONE}(?![a-z0-9])`, "g");
const SLOT_NOUN = "(?:games?|tips?|tip[- ]?offs?|starts?|slate|matchups?|kickoffs?|window)";
/** What follows a number that makes it a count or a line, not a time: "4 props", "at 7.5", "3+ threes". */
const NOT_A_TIME = /^\s*(?:\+|%|\.\d|x\b|-\d|or more|plus\b|percent|points?|pts|rebounds?|boards|assists?|threes?|3s|yards?|yds|receptions?|catches|legs?|picks?|props?|players?|bets?|lines?|units?|to \d|of\b|in a row|straight|games? (?:in|of|ago|back|left|straight))/;

const minutesOf = (h: string, m?: string, w?: string, ap?: string): number[] | null => {
  const hour = WORD_NUM[h] ?? Number(h);
  if (!(hour >= 1 && hour <= 12)) return null;
  const min = m != null ? Number(m) : w ? (WORD_MIN[w.replace(/[\s-]/g, "").replace(/^o'?clock$/, "o'clock")] ?? 0) : 0;
  if (h === "noon") return [12 * 60];
  const h12 = hour % 12;
  if (ap?.startsWith("p")) return [(h12 + 12) * 60 + min];
  if (ap?.startsWith("a")) return [h12 * 60 + min];
  // Not said: games are mostly afternoon and evening, but 7:30 in the morning is a Premier League kickoff.
  return [(h12 + 12) * 60 + min, h12 * 60 + min];
};

/** The scope in a request, or null when it names no times, no part of the slate and not "each game". */
export function scopeSaid(said: string): SlateScope | null {
  const t = ` ${said.toLowerCase().replace(/[’`]/g, "'").replace(/\bo\s?'?\s?clock\b/g, "o'clock").replace(/\s+/g, " ")} `;
  const times: SlateScope["times"] = [];
  const add = (h: string, m: string | undefined, w: string | undefined, ap: string | undefined) => {
    const mins = minutesOf(h, m, w, ap);
    if (!mins) return;
    // "7" or "7 o'clock" is the 7:00 slot and the odd start a few minutes after it (7:05, 7:10); "7:30" is that slot.
    const exact = m != null || (w != null && !/o'?clock/.test(w));
    for (const at of mins) if (!times.some((x) => x.at === at)) times.push({ at, within: exact ? 5 : 20 });
  };
  const after = (i: number) => t.slice(i);
  // 1. Times that are clearly times: "7:30", "7 o'clock", "seven thirty", "7pm".
  for (const m of t.matchAll(CLEAR)) if (!NOT_A_TIME.test(after(m.index + m[0].length))) add(m[1], m[2], m[3], m[4] ?? m[5]);
  if (/\bnoon\b/.test(t)) add("noon", undefined, undefined, undefined);
  // 2. A bare hour said as a slot: "at 7", "tipping at 10", "the 7 and 7:30 games" (in a list with a clear time, or before a slot word).
  for (const m of t.matchAll(new RegExp(`\\b(?:at|@|tipping|tips|tip|tipoff|starting|starts|kicking off|kicks off|kickoff)\\s(?:at\\s)?${TIME}`, "g")))
    if (!NOT_A_TIME.test(after(m.index + m[0].length))) add(m[1], m[2], m[3], m[4]);
  for (const m of t.matchAll(new RegExp(`\\bthe ((?:${TIME}\\s?(?:,|and|or|&|\\+|/)?\\s?)+)${SLOT_NOUN}\\b`, "g"))) {
    const tokens = [...m[1].matchAll(new RegExp(TIME, "g"))];
    // "the 7 and 7:30 games" yes; "the 3 games" is a count.
    if (tokens.length > 1 && tokens.some((x) => x[2] || x[3] || x[4])) for (const x of tokens) add(x[1], x[2], x[3], x[4]);
  }
  // Part of the slate.
  let window: SlateScope["window"] = null;
  const from = new RegExp(`\\b(after|later than|from)\\s${TIME}`).exec(t);
  const until = new RegExp(`\\b(before|earlier than)\\s${TIME}`).exec(t);
  const minOf = (m: RegExpExecArray) => (minutesOf(m[2], m[3], m[4], m[5]) ?? [0])[0];
  if (from || until) {
    window = { from: from ? minOf(from) + (from[1] === "after" ? 1 : 0) : 0, to: until ? minOf(until) - 1 : 28 * 60 };
    // "After 9" is not also the 9:00 slot.
    const edge = [from, until].filter((x): x is RegExpExecArray => !!x).map(minOf);
    for (let k = times.length - 1; k >= 0; k--) if (edge.includes(times[k].at) || edge.includes(times[k].at + 12 * 60) || edge.includes(times[k].at - 12 * 60)) times.splice(k, 1);
  } else if (/\b(?:early|earliest|first) (?:games?|tips?|slate|window|ones?|kickoffs?)\b/.test(t)) window = "early";
  else if (/\b(?:late|latest|last|west coast) (?:games?|tips?|slate|window|ones?|kickoffs?)\b|\bnight ?cap\b/.test(t)) window = "late";
  else if (/\b(?:afternoon|day) (?:games?|slate|window|kickoffs?)\b/.test(t)) window = { from: 11 * 60, to: 17 * 60 - 1 };
  else if (/\b(?:primetime|prime time|night games?|evening games?)\b/.test(t)) window = { from: 19 * 60 + 30, to: 28 * 60 };
  else if (/\bmorning (?:games?|kickoffs?|matches)\b/.test(t)) window = { from: 5 * 60, to: 11 * 60 + 59 };
  // One pick from every game, said about the picks ("a line for each game", "one from every game"),
  // so "what did he average per game" or "has he hit it every game" is not a request for picks.
  const perGame = /\b(?:lines?|picks?|bets?|props?|plays?|legs?|ones?|something|anything|player|spreads?|totals?|overs?|unders?|moneylines?|mls?|sides?|winners?)\b[^.?!]{0,25}?\b(?:for|from|in|on|of|out of)\s(?:each|every|all)(?: of)?(?: the| those| these)?\s(?:[\w':]+\s){0,4}?(?:games?|matchups?|matches)\b|\bone (?:a|per) game\b|\bgame by game\b|\b(?:each|every) (?:game|matchup|match) (?:gets?|has) (?:a|one)\b/.test(t);
  const teams = teamsSaid(t);
  // Two or more games named with no number ("a different line for the memphis game and the washington game"): one from each.
  const counted = /\b(?:two|three|four|five|six|seven|eight|multiple|several|some|few|couple|\d+ (?:props?|picks?|lines?|bets?|legs?|plays?|players?))\b/.test(t);
  const eachTeam = teams.length > 1 && !counted;
  const named = WEEKDAYS.findIndex((w) => new RegExp(`\\b${w}(?:'?s)?\\b`).test(t));
  const day: SlateScope["day"] = /\btomorrow(?:'?s)?\b/.test(t) ? "tomorrow" : named >= 0 ? named : /\b(?:tonight(?:'?s)?|today(?:'?s)?|this (?:evening|afternoon))\b/.test(t) ? "today" : "next";
  // A day said alone ("tomorrow's games") is a scope too; "tonight" alone is what is asked anyway.
  if (!times.length && !window && !perGame && !teams.length && (day === "next" || day === "today")) return null;
  const on = day === "tomorrow" ? " tomorrow" : typeof day === "number" ? ` on ${WEEKDAYS[day][0].toUpperCase()}${WEEKDAYS[day].slice(1)}` : day === "today" && (times.length || window) ? " tonight" : "";
  const when = describe(times, window);
  const title = (x: string) => x.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const what = teams.length ? `the ${andList(teams.map(title))} ${teams.length > 1 ? "games" : "game"}${when === "each game" ? "" : `, ${when}`}` : when;
  return { times, window, perGame: perGame || eachTeam, day, ...(teams.length ? { teams } : {}), said: what === "each game" && on ? `the games${on}` : `${what}${on}` };
}

/**
 * The request with its times taken out, so "props for the 7:30 games" is not read as 7 props and
 * "the 10 o'clock games" not as 10 of anything.
 */
export function withoutTimes(said: string): string {
  let t = ` ${said.toLowerCase().replace(/[’`]/g, "'").replace(/\bo\s?'?\s?clock\b/g, "o'clock").replace(/\s+/g, " ")} `;
  t = t.replace(new RegExp(`\\b(?:at|@|tipping|tips|tip|tipoff|starting|starts|kicking off|kicks off|kickoff|after|before|later than|earlier than|from)\\s(?:at\\s)?${TIME}(?!\\s?(?:\\+|%|\\.\\d|or more|points?|rebounds?|assists?|threes?|yards?))`, "g"), " ");
  t = t.replace(new RegExp(`\\bthe ((?:${TIME}\\s?(?:,|and|or|&|\\+|/)?\\s?)+)(?=${SLOT_NOUN}\\b)`, "g"), (m) => (/:\d|o'clock|thirty|fifteen|[ap]\.?m/.test(m) ? "the " : m));
  t = t.replace(CLEAR, (m) => m.replace(/\S.*$/, " "));
  return t.replace(/\s+/g, " ").trim();
}

/** Words before "game" that are not a team: "the late game", "tonight's big game", "the 7 o'clock games". */
const NOT_TEAM = new Set(
  "the a an tonight tonights tomorrow tomorrows today todays this that these those next first last early late night nightcap big other both each every all any my our your his their sunday sundays monday mondays tuesday tuesdays wednesday wednesdays thursday thursdays friday fridays saturday saturdays nba nfl nhl mlb wnba ncaa college pro prime primetime afternoon evening morning day o'clock oclock am pm et thirty fifteen live current same whole entire one two three four five six seven eight nine ten eleven twelve noon".split(" "),
);
/** Words a team phrase never runs back past: "a line for the memphis game" is "memphis". */
const BEFORE_TEAM = new Set(
  "per average averages averaging averaged score scored scores scoring get got gets has have had did does do play played plays playing win won wins lose lost against vs hit hits hitting every each this that which what last whole same since in during for from in of on to with give me get show tell need want find a an line lines prop props pick picks play plays bet bets any each every all one different another other new best top good what whats about multiple some few couple more parlay parlays leg legs spread spreads total totals over overs under unders moneyline moneylines options option is are was were do does did i you we they it should would could can will just only also".split(" "),
);
/**
 * Teams named as the games meant: "the memphis game and the washington game", "the knicks and nets
 * games", "lakers vs celtics", "the grizzlies". As said; checked against real games where it is used.
 */
function teamsSaid(t: string): string[] {
  const out: string[] = [];
  const add = (x: string) => {
    const name = x
      .replace(/'s\b/g, "")
      .split(/\s+/)
      .filter((w) => w && !NOT_TEAM.has(w) && !/^\d/.test(w))
      .join(" ")
      .trim();
    if (name.length >= 3 && !out.includes(name)) out.push(name);
  };
  const parts = (chunk: string) => ` ${chunk} `.split(/\s+(?:and|&|vs\.?|versus|v|at|@|or)\s+|\s*[,/+]\s*/);
  for (const m of t.matchAll(/((?:[a-z0-9.'&]+ ){1,7}?)(?:games?|matchups?|match)\b/g)) {
    const words = m[1].trim().split(" ");
    // "per game", "a game", "every game", "last game": not a team's game.
    if (/^(?:per|a|an|each|every|one|this|that|any|which|what|whole|same|next|last|first|his|her|their|my|the)$/.test(words.at(-1) ?? "")) continue;
    let k = words.length;
    while (k > 0 && !BEFORE_TEAM.has(words[k - 1])) k--;
    for (const p of parts(words.slice(k).join(" "))) add(p);
  }
  // "lakers vs celtics", "knicks at nets", with no "game" after.
  for (const m of t.matchAll(/\b([a-z.']+(?: [a-z.']+)?) (?:vs\.?|versus|v|@) ([a-z.']+(?: [a-z.']+)?)\b/g)) for (const p of [m[1], m[2]]) add(p.split(" ").filter((w) => !BEFORE_TEAM.has(w)).join(" "));
  // A team asked about as where the picks come from, by place or nickname, even one that is also an
  // everyday word: "props on the jazz", "anything for utah", "picks from the heat".
  for (const m of t.matchAll(/\b(?:for|from|in|on|of|with) (?:the |tonight'?s |tomorrow'?s )?([a-z]+(?: [a-z]+)?)\b/g)) {
    const words = m[1].split(" ");
    const team = words.filter((w, k) => isTeamWord(w) || (k > 0 && isTeamWord(words[k - 1]) && isTeamWord(w))).join(" ");
    if (team && words.every((w) => isTeamWord(w) || NOT_TEAM.has(w) || BEFORE_TEAM.has(w)) && !out.some((o) => o.includes(team) || team.includes(o))) out.push(team);
  }
  // A nickname asked about as where the picks come from ("props for the grizzlies", "anything on the
  // lakers"), not one mentioned in passing ("how have centers done against the pistons").
  for (const n of teamNamesSaid(t)) if (!out.some((o) => o.includes(n)) && new RegExp(`\\b(?:for|from|in|on|of|with) (?:the |tonight'?s |tomorrow'?s )?${n}\\b`).test(t)) out.push(n);
  return out;
}

const clock = (m: number) => `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, "0")}`;
const ampm = (m: number) => (m % (24 * 60) >= 12 * 60 ? "PM" : "AM");
const andList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}` : (xs[0] ?? ""));

/** "the 7:00 and 7:30 PM games", "the early games", "games after 9:00 PM". */
function describe(times: SlateScope["times"], window: SlateScope["window"]): string {
  // A time not given as AM or PM is matched both ways and said back as the evening one.
  const all = times.map((x) => x.at);
  const said = [...new Set(all.filter((at) => at >= 12 * 60 || !all.includes(at + 12 * 60)))].sort((a, b) => a - b);
  const one = said.length && said.every((m) => ampm(m) === ampm(said[0]));
  const slots = said.length ? `the ${andList(said.map((m) => (one ? clock(m) : `${clock(m)} ${ampm(m)}`)))}${one ? ` ${ampm(said[0])}` : ""} games` : "";
  const part =
    window === "early"
      ? "the early games"
      : window === "late"
        ? "the late games"
        : window
          ? window.from > 0 && window.to < 28 * 60
            ? `games between ${clock(window.from)} ${ampm(window.from)} and ${clock(window.to + 1)} ${ampm(window.to + 1)}`
            : window.from > 0
              ? `games after ${clock(window.from - (window.from % 5 === 1 ? 1 : 0))} ${ampm(window.from)}`
              : `games before ${clock(window.to + 1)} ${ampm(window.to + 1)}`
          : "";
  return [slots, part].filter(Boolean).join(" and ") || "each game";
}

/** Minutes after local midnight of an ISO time, on the asker's clock. */
export function localMinutes(iso: string, tz = "America/New_York"): number | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t));
  const h = Number(parts.find((p) => p.type === "hour")?.value);
  const m = Number(parts.find((p) => p.type === "minute")?.value);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}
/** A game after midnight belongs to the evening before it: 12:30 AM is 24:30. */
const slateMinutes = (iso: string, tz: string) => {
  const m = localMinutes(iso, tz);
  return m == null ? null : m < 4 * 60 ? m + 24 * 60 : m;
};

/**
 * A test for whether a game starting at `start` is one the asker means. `starts` is every start on
 * offer, which "early" and "late" are read against: the first slot and the hour after it, or the last
 * slot and the hour before it.
 */
export type SlateGame = { start: string; /** The teams' names as the feed has them ("Memphis", "Memphis Grizzlies", "Grizzlies"). */ names?: string[] };

/** Whether a team named in a request ("memphis grizzlies", "grizzlies", "memphis") is one of these names. */
/** Words of a place, never a nickname on their own. */
const PLACE_ONLY = /^(?:los|angeles|la|new|york|san|antonio|golden|state|oklahoma|city|okc|bay|green|tampa|kansas|las|vegas|st|saint|louis|salt|lake)$/;
export function teamIn(said: string, names: string[]): boolean {
  const words = (x: string) => ` ${x.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim()} `;
  const s = words(said);
  // A nickname said has to be this team's: "los angeles lakers" is not the Clippers, though both are "Los Angeles".
  const theirs = new Set(names.flatMap((n) => words(n).trim().split(" ")));
  if (s.trim().split(" ").some((w) => w.length >= 3 && isTeamWord(w) && !PLACE_ONLY.test(w) && !theirs.has(w))) return false;
  return names.some((n) => {
    const w = words(n);
    // Either holds the other whole: "memphis" in "memphis grizzlies", "grizzlies" in "Memphis Grizzlies".
    return w.trim().length >= 3 && s.trim().length >= 3 && (s.includes(w) || w.includes(s));
  });
}

export function matcher(scope: SlateScope | null, games: (string | SlateGame)[], tz = "America/New_York", now = Date.now()): (start: string, names?: string[]) => boolean {
  if (!scope) return () => true;
  const universe: SlateGame[] = games.map((g) => (typeof g === "string" ? { start: g } : g));
  const starts = universe.map((g) => g.start);
  // Teams named: only those that are a team in these games count, so a stray word ("the big game") is not a filter.
  const teams = (scope.teams ?? []).filter((t) => universe.some((g) => g.names?.length && teamIn(t, g.names)));
  // A real team asked for whose game is not among these (already under way, or no prices): nothing
  // matches, so the answer says so rather than handing over picks from other games.
  if (!teams.length && (scope.teams ?? []).some((t) => t.split(/\s+/).some((w) => isTeamWord(w) && !PLACE_ONLY.test(w))) && universe.some((g) => g.names?.length)) return () => false;
  const byTeam = (names?: string[]) => !teams.length || (!!names?.length && teams.some((t) => teamIn(t, names)));
  // Times picked from the list: those games, give or take the few minutes two feeds can differ by.
  if (scope.exact?.length) {
    const at = scope.exact.map(Date.parse).filter(Number.isFinite);
    return (start, names) => {
      const t = Date.parse(start);
      return Number.isFinite(t) && at.some((x) => Math.abs(t - x) <= 10 * 60_000) && byTeam(names);
    };
  }
  const all = starts.map((s) => slateMinutes(s, tz)).filter((m): m is number => m != null);
  const first = all.length ? Math.min(...all) : null;
  const last = all.length ? Math.max(...all) : null;
  const byClock = (start: string) => {
    if (!scope.times.length && !scope.window) return true;
    const m = slateMinutes(start, tz);
    if (m == null) return false;
    const slot = scope.times.some((x) => {
      const at = x.at < 4 * 60 ? x.at + 24 * 60 : x.at;
      return m >= at && m <= at + x.within;
    });
    const w = scope.window;
    const inWindow = w === "early" ? first != null && m <= first + 60 : w === "late" ? last != null && m >= last - 60 : w ? m >= w.from && m <= w.to : false;
    return slot || inWindow;
  };
  // The day: one said outright, or else the first day with games at those times (and of those teams).
  // "Early" and "late" are read on that day's games only.
  const today = slateDay(new Date(now).toISOString(), tz);
  const want =
    scope.day === "today"
      ? today
      : scope.day === "tomorrow"
        ? addDays(today, 1)
        : typeof scope.day === "number"
          ? addDays(today, (scope.day - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7)
          : (universe.filter((g) => byClock(g.start) && (!teams.length || byTeam(g.names))).map((g) => slateDay(g.start, tz)).sort()[0] ?? today);
  const onDay = universe.filter((g) => slateDay(g.start, tz) === want);
  if (onDay.length !== universe.length && (scope.window === "early" || scope.window === "late")) return matcher({ ...scope, day: "next" }, onDay, tz, now);
  return (start, names) => slateDay(start, tz) === want && byClock(start) && byTeam(names);
}
/** The calendar day a game belongs to on the asker's clock ("2026-11-18"); one after midnight counts to the evening before. */
export function slateDay(iso: string, tz: string): string {
  const t = Date.parse(iso) - 4 * 3_600_000;
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t));
}
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A scope from start times picked off a list. */
export const exactScope = (starts: string[], said = "the times picked"): SlateScope => ({ times: [], window: null, perGame: false, day: "next", exact: starts, said });

/** Which side is asked for: "overs", "unders", "dogs", "favorites". Null means either. */
export function sideSaid(said: string): "over" | "under" | "dog" | "favourite" | null {
  const t = said.toLowerCase();
  if (/\b(?:over|under) \d/.test(t)) return null;
  if (/\bovers\b|\bthe over\b|\bover (?:bets?|plays?|picks?)\b/.test(t) && !/\bunders?\b/.test(t)) return "over";
  if (/\bunders\b|\bthe under\b|\bunder (?:bets?|plays?|picks?)\b/.test(t) && !/\bovers?\b/.test(t)) return "under";
  if (/\b(?:under)?dogs?\b|\bplus money\b/.test(t)) return "dog";
  if (/\bfavou?rites?\b|\bfaves?\b|\bchalk\b/.test(t)) return "favourite";
  return null;
}

/** Which kinds of game line are asked for: "a spread for each game", "overs", "moneyline parlay". Empty means any. */
export function marketsSaid(said: string): ("Winner" | "Spread" | "Total")[] {
  const t = said.toLowerCase();
  const out: ("Winner" | "Spread" | "Total")[] = [];
  if (/\b(spreads?|ats|against the spread|cover(?:s|ing)?|points? spread|handicaps?|puck ?lines?|run ?lines?)\b/.test(t)) out.push("Spread");
  if (/\b(totals?|overs?|unders?|o\/u|over\/unders?)\b/.test(t) && !/\b(?:over|under) \d/.test(t)) out.push("Total");
  if (/\b(moneylines?|money lines?|mls?|to win|straight up|winners?|who wins)\b/.test(t)) out.push("Winner");
  return out;
}

/**
 * The start times on offer, by day, for when nothing matched: "tonight at 7:00 PM, 7:30 PM and 10:00 PM",
 * "tonight at 7:00 PM and Thursday at 1:00 PM".
 */
export function startsSaid(starts: string[], tz = "America/New_York", now = Date.now()): string {
  const today = slateDay(new Date(now).toISOString(), tz);
  const days = new Map<string, number[]>();
  for (const s of starts) {
    const m = slateMinutes(s, tz);
    if (m == null) continue;
    const d = slateDay(s, tz);
    (days.get(d) ?? days.set(d, []).get(d)!).push(m);
  }
  const name = (d: string) => (d === today ? "tonight" : d === addDays(today, 1) ? "tomorrow" : new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`)));
  return andList(
    [...days.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(0, 3)
      .map(([d, ms]) => `${name(d)} at ${andList([...new Set(ms)].sort((a, b) => a - b).map((m) => `${clock(m)} ${ampm(m)}`))}`),
  );
}

/**
 * Start times grouped by day for a "When" filter: each slot (to the five minutes, so two feeds a
 * minute apart are one) with how many games start then, under "Tonight" (or "Today" before 4 PM),
 * "Tomorrow, Thursday", or the weekday. On the asker's clock.
 */
export function slotsByDay(items: { start: string; game?: string }[], tz = "America/New_York", now = Date.now()): { day: string; slots: { at: string; time: string; games: number }[] }[] {
  const today = slateDay(new Date(now).toISOString(), tz);
  const hour = Math.floor((localMinutes(new Date(now).toISOString(), tz) ?? 0) / 60);
  const slots = new Map<string, { at: string; day: string; games: Set<string> }>();
  for (const it of items) {
    const t = Date.parse(it.start);
    if (!Number.isFinite(t)) continue;
    const at = new Date(Math.round(t / 300_000) * 300_000).toISOString();
    const slot = slots.get(at) ?? slots.set(at, { at, day: slateDay(at, tz), games: new Set() }).get(at)!;
    slot.games.add(it.game ?? `${it.start}|${slot.games.size}`);
  }
  const name = (d: string) => {
    const weekday = new Intl.DateTimeFormat("en-US", { weekday: "long", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
    return d === today ? (hour >= 16 ? "Tonight" : "Today") : d === addDays(today, 1) ? `Tomorrow, ${weekday}` : weekday;
  };
  const days = new Map<string, { at: string; time: string; games: number }[]>();
  for (const x of [...slots.values()].sort((a, b) => a.at.localeCompare(b.at))) {
    const m = localMinutes(x.at, tz) ?? 0;
    (days.get(x.day) ?? days.set(x.day, []).get(x.day)!).push({ at: x.at, time: `${clock(m)} ${ampm(m)}`, games: x.games.size });
  }
  return [...days.entries()].map(([d, list]) => ({ day: name(d), slots: list }));
}
