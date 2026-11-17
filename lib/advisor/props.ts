/**
 * A question about one player's number ("Dame 20 plus points", "Jokic over 11.5 rebounds",
 * "will Mahomes throw for 300 yards"): read from the words, then answered from that player's own
 * game log. Pure: the words in, and a game log in, the facts out. No prices here; this is how often
 * it has happened, which is not the same as a fair price.
 */
export type StatKey = "points" | "rebounds" | "assists" | "threes" | "steals" | "blocks" | "turnovers" | "pra" | "pr" | "pa" | "ra" | "passYards" | "passTds" | "completions" | "interceptions" | "rushYards" | "rushAttempts" | "recYards" | "receptions" | "touchdowns";

type StatDef = { key: StatKey; /** How it is said in a sentence. */ label: string; /** The game log's stat names, added together. */ names: string[]; words: RegExp };

/** Longer, more specific phrases first: "passing yards" before "yards", "points rebounds assists" before "points". */
const STATS: StatDef[] = [
  { key: "pra", label: "points + rebounds + assists", names: ["points", "totalRebounds", "assists"], words: /\b(pra|pts? ?\+ ?rebs? ?\+ ?asts?|points,? rebounds,? (?:and )?assists)\b/ },
  { key: "pr", label: "points + rebounds", names: ["points", "totalRebounds"], words: /\b(pts? ?\+ ?rebs?|points (?:and|\+) rebounds)\b/ },
  { key: "pa", label: "points + assists", names: ["points", "assists"], words: /\b(pts? ?\+ ?asts?|points (?:and|\+) assists)\b/ },
  { key: "ra", label: "rebounds + assists", names: ["totalRebounds", "assists"], words: /\b(rebs? ?\+ ?asts?|rebounds (?:and|\+) assists)\b/ },
  { key: "passTds", label: "passing touchdowns", names: ["passingTouchdowns"], words: /\b(pass(?:ing)? (?:tds?|touchdowns?)|(?:td|touchdown) pass(?:es)?)\b/ },
  { key: "passYards", label: "passing yards", names: ["passingYards"], words: /\b(pass(?:ing)? (?:yards|yds)|(?:yards|yds) passing|throws? for|passes? for)\b/ },
  { key: "rushYards", label: "rushing yards", names: ["rushingYards"], words: /\b(rush(?:ing)? (?:yards|yds)|(?:yards|yds) rushing|(?:rush|run)s? for|on the ground)\b/ },
  { key: "recYards", label: "receiving yards", names: ["receivingYards"], words: /\b(rec(?:eiving)? (?:yards|yds)|(?:yards|yds) receiving)\b/ },
  { key: "rushAttempts", label: "rushing attempts", names: ["rushingAttempts"], words: /\b(rush(?:ing)? att(?:empts)?|carries)\b/ },
  { key: "receptions", label: "receptions", names: ["receptions"], words: /\b(receptions|catches|grabs)\b/ },
  { key: "completions", label: "completions", names: ["completions"], words: /\b(completions)\b/ },
  { key: "interceptions", label: "interceptions", names: ["interceptions"], words: /\b(interceptions|picks|ints)\b/ },
  { key: "touchdowns", label: "touchdowns", names: ["rushingTouchdowns", "receivingTouchdowns"], words: /\b(touchdowns?|tds?)\b/ },
  { key: "threes", label: "threes", names: ["threePointFieldGoalsMade-threePointFieldGoalsAttempted"], words: /\b(threes|three pointers|3s|3pm|3 pointers|triples|from three)\b/ },
  { key: "rebounds", label: "rebounds", names: ["totalRebounds"], words: /\b(rebounds?|boards|rebs?)\b/ },
  { key: "assists", label: "assists", names: ["assists"], words: /\b(assists?|asts?|dimes)\b/ },
  { key: "steals", label: "steals", names: ["steals"], words: /\b(steals?|stls?)\b/ },
  { key: "blocks", label: "blocks", names: ["blocks"], words: /\b(blocks?|blks?)\b/ },
  { key: "turnovers", label: "turnovers", names: ["turnovers"], words: /\b(turnovers?)\b/ },
  { key: "points", label: "points", names: ["points"], words: /\b(points?|pts)\b/ },
];
const DEF = new Map(STATS.map((s) => [s.key, s]));
export const statLabel = (k: StatKey) => DEF.get(k)!.label;
export const statNames = (k: StatKey) => DEF.get(k)!.names;

export type PropAsk = {
  /** What to look the player up by, nickname already swapped for the name. */
  name: string;
  stat: StatKey;
  line: number;
  /** "under 6.5" asks for fewer. */
  under: boolean;
  /** "20+" and "score 40" count the number itself; "over 20" does not. */
  inclusive: boolean;
  /** A team named after "against" or "vs", as said. */
  versus: string | null;
};

/** What people actually call them. */
const NICKNAMES: Record<string, string> = {
  dame: "Damian Lillard",
  steph: "Stephen Curry",
  curry: "Stephen Curry",
  bron: "LeBron James",
  lebron: "LeBron James",
  luka: "Luka Doncic",
  giannis: "Giannis Antetokounmpo",
  jokic: "Nikola Jokic",
  joker: "Nikola Jokic",
  ant: "Anthony Edwards",
  sga: "Shai Gilgeous-Alexander",
  shai: "Shai Gilgeous-Alexander",
  kd: "Kevin Durant",
  wemby: "Victor Wembanyama",
  kat: "Karl-Anthony Towns",
  tatum: "Jayson Tatum",
  embiid: "Joel Embiid",
  ja: "Ja Morant",
  trae: "Trae Young",
  book: "Devin Booker",
  kyrie: "Kyrie Irving",
  harden: "James Harden",
  cp3: "Chris Paul",
  ad: "Anthony Davis",
  zion: "Zion Williamson",
  brunson: "Jalen Brunson",
  mahomes: "Patrick Mahomes",
  lamar: "Lamar Jackson",
  burrow: "Joe Burrow",
  hurts: "Jalen Hurts",
  cmc: "Christian McCaffrey",
  saquon: "Saquon Barkley",
  kelce: "Travis Kelce",
  jj: "Justin Jefferson",
  jettas: "Justin Jefferson",
  chase: "Ja'Marr Chase",
};

/** Words that are never part of a name in a question like this. */
const FILLER = new Set(
  "sunday monday tuesday wednesday thursday friday saturday week weekend night will would does do did can could should is are was a an the to of in on at for with and or more than less least most get gets getting got have has having had hit hits hitting go goes going score scores scoring drop drops put puts up over under plus at tonight today tomorrow game games next his her their this that he she they you think like good bet bets take pick line prop props parlay how many much what whats who when often usually average averages chance chances odds likely again against vs versus lock safe fam yo bro hey so um uh ok okay i me my we it its if or more plus minus total plus".split(
    " ",
  ),
);

/**
 * The player line a question asks about, or null when it is not one. Needs a number, a stat (a bare
 * "score 40" means points) and something left over that could be a name.
 */
export function propAsk(said: string): PropAsk | null {
  const text = said
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9.+ -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || /\b(parlay|spread|moneyline|cover)\b/.test(text)) return null;
  const num = /(\d{1,3}(?:\.\d)?)\s*(\+|plus\b|or more\b)?/.exec(text);
  if (!num) return null;
  const line = Number(num[1]);
  if (!(line > 0 && line < 700)) return null;
  const scoring = /\b(scores?|scoring|drops?|goes? for|go for|puts? up)\b/.test(text);
  const def = STATS.find((s) => s.words.test(text)) ?? (scoring ? DEF.get("points")! : null);
  if (!def) return null;
  // "The Lakers score 120": a team's number, or a game total, is not a player's line.
  if (/\b(total|combined|both teams|team total)\b/.test(text)) return null;
  const under = /\b(under|fewer than|less than|stay under|below)\b/.test(text);
  const over = /\b(over|more than|above)\b/.test(text);
  const inclusive = !under && !over;
  // The opponent, when one is named, is kept apart so it is never taken for the player.
  const vs = /\b(?:against|versus|vs|at(?! least| home| all)|@)\s+(?:the\s+)?([a-z0-9 ]{3,30}?)(?=\s+(?:tonight|today|tomorrow|this|on|in)\b|$)/.exec(text);
  const head = vs ? text.slice(0, vs.index) + text.slice(vs.index + vs[0].length) : text;
  const words = head
    .replace(new RegExp(def.words.source, "g"), " ")
    .replace(/\b(pass(?:ing)?|rush(?:ing)?|rec(?:eiving)?|yards|yds|points?|pts)\b/g, " ")
    .split(" ")
    .filter((w) => w && !/^[\d.+-]+$/.test(w) && !FILLER.has(w));
  if (!words.length || words.length > 4) return null;
  const raw = words.join(" ");
  const name = NICKNAMES[raw] ?? (words.length === 1 ? NICKNAMES[words[0]] : undefined) ?? raw;
  if (name.length < 3) return null;
  return { name, stat: def.key, line, under, inclusive, versus: vs ? vs[1].trim() : null };
}

/** One game from a player's log, newest first in a list. */
export type LogGame = { date: string; opponent: string; opponentAbbr: string; home: boolean; minutes: number | null; value: number };

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const str = (x: unknown): string => (typeof x === "string" ? x : "");

/**
 * A player's regular-season games for one stat, newest first, from the feed's game log. Null when
 * the log does not carry that stat (a quarterback has no rebounds), which is an answer in itself.
 */
export function parseLog(json: unknown, stat: StatKey): LogGame[] | null {
  const root = obj(json);
  const names = arr(root.names).map(str);
  const at = statNames(stat).map((n) => names.indexOf(n));
  if (at.some((i) => i < 0)) return null;
  const minutesAt = names.indexOf("minutes");
  const events = obj(root.events);
  const out: LogGame[] = [];
  for (const season of arr(root.seasonTypes).map(obj)) {
    if (!/regular/i.test(str(season.displayName))) continue;
    for (const cat of arr(season.categories).map(obj)) {
      if (str(cat.type) !== "event") continue;
      for (const row of arr(cat.events).map(obj)) {
        const e = obj(events[str(row.eventId)]);
        const stats = arr(row.stats).map(str);
        // "2-8" is made-attempted: the first number is the one counted.
        const value = at.reduce((sum, i) => sum + (Number.parseFloat(stats[i] ?? "") || 0), 0);
        const opp = obj(e.opponent);
        const date = str(e.gameDate);
        if (!date || !stats.length) continue;
        out.push({ date, opponent: str(opp.displayName), opponentAbbr: str(opp.abbreviation), home: str(e.atVs) !== "@", minutes: minutesAt >= 0 ? Number.parseFloat(stats[minutesAt] ?? "") || null : null, value });
      }
    }
  }
  return out.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

const hit = (a: PropAsk) => (g: LogGame) => (a.under ? g.value < a.line : a.inclusive ? g.value >= a.line : g.value > a.line);
const rate = (n: number, of: number) => `${n} of ${of}${of ? ` (${Math.round((n / of) * 100)}%)` : ""}`;
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const one = (n: number) => (Math.round(n * 10) / 10).toString();

/** How the line is said back: "20+ points", "over 11.5 rebounds", "under 6.5 assists". */
export function propLabel(a: PropAsk): string {
  return a.under ? `under ${a.line} ${statLabel(a.stat)}` : a.inclusive ? `${a.line}+ ${statLabel(a.stat)}` : `over ${a.line} ${statLabel(a.stat)}`;
}

export type PropRead = {
  /** Share of the last ten (or fewer) games it happened in. */
  recent: number | null;
  games: number;
  facts: string[];
};

/**
 * What the game log says about a line: how often lately and all season, the split for where the next
 * game is played, and the games against the next opponent. `next` is the player's next game when known.
 */
export function readProp(player: string, a: PropAsk, log: LogGame[], next?: { opponent: string; opponentAbbr: string; home: boolean; day: string } | null): PropRead {
  const did = hit(a);
  const what = propLabel(a);
  const facts: string[] = [];
  if (!log.length) return { recent: null, games: 0, facts: [`${player} has no games in this season's log yet`] };
  const last10 = log.slice(0, 10);
  const last5 = log.slice(0, 5);
  facts.push(`${player}, ${statLabel(a.stat)} in the last ${last10.length} games, newest first: ${last10.map((g) => `${g.value}${g.home ? "" : " (away)"}`).join(", ")}`);
  facts.push(`${what}: ${rate(last5.filter(did).length, last5.length)} of the last ${last5.length}, ${rate(last10.filter(did).length, last10.length)} of the last ${last10.length}, ${rate(log.filter(did).length, log.length)} this season`);
  facts.push(`Average ${statLabel(a.stat)}: ${one(mean(last5.map((g) => g.value)))} over the last ${last5.length}, ${one(mean(log.map((g) => g.value)))} this season`);
  const mins = log.map((g) => g.minutes).filter((m): m is number => m != null);
  if (mins.length) facts.push(`Minutes: ${one(mean(mins.slice(0, 5)))} a game over the last ${Math.min(5, mins.length)}, ${one(mean(mins))} this season`);
  const home = log.filter((g) => g.home);
  const away = log.filter((g) => !g.home);
  facts.push(`At home ${rate(home.filter(did).length, home.length)}, on the road ${rate(away.filter(did).length, away.length)}`);
  if (next) {
    const venue = next.home ? home : away;
    facts.push(`Next game: ${next.home ? "home against" : "at"} ${next.opponent}, ${next.day}. In ${next.home ? "home" : "road"} games this season: ${rate(venue.filter(did).length, venue.length)}`);
    const same = log.filter((g) => g.opponentAbbr === next.opponentAbbr || g.opponent === next.opponent);
    facts.push(same.length ? `Against ${next.opponent} this season: ${same.map((g) => g.value).join(", ")} (${rate(same.filter(did).length, same.length)}; a tiny sample)` : `Has not played ${next.opponent} this season`);
  }
  if (log.length < 8) facts.push(`Only ${log.length} games this season, so every rate here is a small sample`);
  facts.push("No sportsbook price for this line is in hand, and how often it has happened is not the same as a fair price: the book already knows these numbers");
  return { recent: last10.length ? last10.filter(did).length / last10.length : null, games: log.length, facts };
}
