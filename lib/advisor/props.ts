/**
 * A question about one player's number ("Dame 20 plus points", "Jokic over 11.5 rebounds",
 * "will Mahomes throw for 300 yards"): read from the words, then answered from that player's own
 * game log. Pure: the words in, and a game log in, the facts out. No prices here; this is how often
 * it has happened, which is not the same as a fair price.
 */
export type StatKey = "points" | "rebounds" | "assists" | "threes" | "steals" | "blocks" | "turnovers" | "pra" | "pr" | "pa" | "ra" | "passYards" | "passTds" | "completions" | "interceptions" | "rushYards" | "rushAttempts" | "recYards" | "receptions" | "touchdowns" | "goals" | "shots" | "shotsOnTarget" | "saves" | "hits" | "homeRuns" | "rbis" | "runs" | "strikeouts" | "stolenBases" | "walks" | "earnedRuns" | "doubleDouble" | "tripleDouble";

type StatDef = { key: StatKey; /** How it is said in a sentence. */ label: string; /** The game log's stat names, added together. */ names: string[]; /** The same stat under another sport's names (soccer goals are "totalGoals"). */ alt?: string[]; words: RegExp };

/** Longer, more specific phrases first: "passing yards" before "yards", "points rebounds assists" before "points". */
const STATS: StatDef[] = [
  // Yes or no rather than a count: the game log's five counting stats, and how many reached ten.
  { key: "tripleDouble", label: "triple-doubles", names: ["points", "totalRebounds", "assists", "steals", "blocks"], words: /\b(triple[- ]?doubles?)\b/ },
  { key: "doubleDouble", label: "double-doubles", names: ["points", "totalRebounds", "assists", "steals", "blocks"], words: /\b(double[- ]?doubles?|dub dub)\b/ },
  { key: "pra", label: "points + rebounds + assists", names: ["points", "totalRebounds", "assists"], words: /\b(pra|pts? ?\+ ?rebs? ?\+ ?asts?|points,? rebounds,? (?:and )?assists)\b/ },
  { key: "pr", label: "points + rebounds", names: ["points", "totalRebounds"], words: /\b(pts? ?\+ ?rebs?|points (?:and|\+) rebounds)\b/ },
  { key: "pa", label: "points + assists", names: ["points", "assists"], words: /\b(pts? ?\+ ?asts?|points (?:and|\+) assists)\b/ },
  { key: "ra", label: "rebounds + assists", names: ["totalRebounds", "assists"], words: /\b(rebs? ?\+ ?asts?|rebounds (?:and|\+) assists)\b/ },
  { key: "passTds", label: "passing touchdowns", names: ["passingTouchdowns"], words: /\b(pass(?:ing)? (?:tds?|touchdowns?)|(?:td|touchdown) pass(?:es)?)\b/ },
  { key: "passYards", label: "passing yards", names: ["passingYards"], words: /\b(pass(?:ing)? (?:yards|yds)|(?:yards|yds) passing|throws? for|passes? for)\b/ },
  { key: "rushYards", label: "rushing yards", names: ["rushingYards"], words: /\b(rush(?:ing)? (?:yards|yds)|(?:yards|yds) rushing|(?:rush|run)s? for|on the ground)\b/ },
  { key: "recYards", label: "receiving yards", names: ["receivingYards"], words: /\b(rec(?:eiving)? (?:yards|yds)|(?:yards|yds) receiving)\b/ },
  { key: "rushAttempts", label: "rushing attempts", names: ["rushingAttempts"], words: /\b(rush(?:ing)? att(?:empts)?|carries)\b/ },
  { key: "receptions", label: "receptions", names: ["receptions"], words: /\b(receptions?|catch(?:es)?|grabs)\b/ },
  { key: "completions", label: "completions", names: ["completions"], words: /\b(completions?)\b/ },
  { key: "interceptions", label: "interceptions", names: ["interceptions"], words: /\b(interceptions?|picks|ints?)\b/ },
  { key: "touchdowns", label: "touchdowns", names: ["rushingTouchdowns", "receivingTouchdowns"], words: /\b(touchdowns?|tds?)\b/ },
  { key: "threes", label: "threes", names: ["threePointFieldGoalsMade-threePointFieldGoalsAttempted"], words: /\b(threes|three pointers|3s|3pm|3 pointers|triples|from three)\b/ },
  { key: "rebounds", label: "rebounds", names: ["totalRebounds"], words: /\b(rebounds?|boards|rebs?)\b/ },
  { key: "assists", label: "assists", names: ["assists"], alt: ["goalAssists"], words: /\b(assists?|asts?|dimes)\b/ },
  { key: "steals", label: "steals", names: ["steals"], words: /\b(steals?|stls?)\b/ },
  { key: "blocks", label: "blocks", names: ["blocks"], words: /\b(blocks?|blks?)\b/ },
  { key: "turnovers", label: "turnovers", names: ["turnovers"], words: /\b(turnovers?)\b/ },
  { key: "points", label: "points", names: ["points"], words: /\b(points?|pts)\b/ },
  // Hockey, soccer and baseball. After the rest, so "hits 25 points" is points.
  { key: "shotsOnTarget", label: "shots on target", names: ["shotsOnTarget"], words: /\b(shots on (?:target|goal)|sot)\b/ },
  { key: "shots", label: "shots", names: ["shotsTotal"], alt: ["totalShots"], words: /\b(shots|sog)\b/ },
  { key: "goals", label: "goals", names: ["goals"], alt: ["totalGoals"], words: /\b(goals?|to score)\b/ },
  { key: "saves", label: "saves", names: ["saves"], words: /\b(saves)\b/ },
  { key: "homeRuns", label: "home runs", names: ["homeRuns"], words: /\b(home runs?|homers?|hrs?|dingers?)\b/ },
  { key: "strikeouts", label: "strikeouts", names: ["strikeouts"], words: /\b(strikeouts?|punchouts?|ks)\b/ },
  { key: "rbis", label: "RBIs", names: ["RBIs"], words: /\b(rbis?|runs batted in)\b/ },
  { key: "stolenBases", label: "stolen bases", names: ["stolenBases"], words: /\b(stolen bases?|steals a base)\b/ },
  { key: "walks", label: "walks", names: ["walks"], words: /\b(walks)\b/ },
  { key: "earnedRuns", label: "earned runs", names: ["earnedRuns"], words: /\b(earned runs?)\b/ },
  { key: "runs", label: "runs", names: ["runs"], words: /\b(runs scored|runs)\b/ },
  { key: "hits", label: "hits", names: ["hits"], words: /\b(\d\+? hits|base hits)\b/ },
];
const DEF = new Map(STATS.map((s) => [s.key, s]));
export const statLabel = (k: StatKey) => DEF.get(k)!.label;
export const statNames = (k: StatKey) => DEF.get(k)!.names;

/** The stat a sentence names, if any: "how's Luka points + reb" is points + rebounds. */
export function statSaid(said: string): StatKey | null {
  const t = said.toLowerCase().replace(/[’']/g, "").replace(/\b(?:points?|pts) ?(?:\+|and|plus) ?(?:rebounds?|rebs?|boards) ?(?:\+|and|plus) ?(?:assists?|asts?)\b/g, "pra").replace(/\b(?:points?|pts) ?(?:\+|and|plus) ?(?:rebounds?|rebs?|boards)\b/g, "pts+reb").replace(/\b(?:points?|pts) ?(?:\+|and|plus) ?(?:assists?|asts?)\b/g, "pts+ast").replace(/\b(?:rebounds?|rebs?|boards) ?(?:\+|and|plus) ?(?:assists?|asts?)\b/g, "reb+ast").replace(/\bpicks?\b|\bto score\b/g, " ");
  return STATS.find((d) => d.words.test(t))?.key ?? null;
}

export type PicksAsk = { /** How many to suggest, 1 to 8. */ count: number; league: "nba" | "nfl" | null; stat: StatKey | null; style: "safer" | "balanced" | "longshot"; /** Asked for as one parlay, so the legs are multiplied. */ parlay: boolean; /** "More", "different ones": not the ones just given. */ fresh: boolean };
const HOW_MANY: Record<string, number> = { one: 1, two: 2, couple: 2, three: 3, few: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
/**
 * "Give me 4 NBA player props to bet on", "best props tonight", "build me a player prop parlay":
 * props asked for with no player named, so the app picks them. Null when the words are not that
 * (a question about what a prop is, or anything that is not about props or players to bet).
 */
export function picksAsk(said: string): PicksAsk | null {
  const t = said.toLowerCase().replace(/[’`]/g, "'");
  if (!/\bprops?\b|\bplayer (?:bets?|picks?|lines?|plays?|parlays?|overs?|unders?|stats? (?:bets?|picks?))\b|\bplayers? (?:to|i should|should i|i can|can i|worth) (?:bet|take|play|back|parlay|betting|taking|playing)\b/.test(t)) return null;
  if (/\b(?:what(?:'s| is| are)|whats) (?:a |an )?(?:player )?props?(?: bets?)?\s*\??$|\bhow do(?:es)? (?:a |an )?(?:player )?props? (?:bets? )?work\b|\bprops? (?:mean|means)\b/.test(t)) return null;
  const n = /\b([1-8]|one|two|three|four|five|six|seven|eight|couple|few)\b(?!\s*(?:\+|plus\b|or more\b|%|percent\b))/.exec(t);
  const parlay = /\bparlays?\b|\bleg(?:s|ger)?\b|\bsgp\b/.test(t);
  const many = /\bprops\b|\bplayers\b|\bpicks\b|\bbets\b|\blines\b|\bplays\b/.test(t) || parlay;
  const count = n ? (HOW_MANY[n[1]] ?? Number(n[1])) : many ? 3 : 1;
  // "Player picks" is not interceptions, and "to score" is not hockey.
  const forStat = t.replace(/\bpicks?\b|\bto score\b/g, " ");
  const stat = STATS.find((d) => d.words.test(forStat))?.key ?? null;
  return {
    count: Math.min(8, Math.max(parlay ? 2 : 1, count)),
    league: /\b(nba|basketball|hoops)\b/.test(t) ? "nba" : /\b(nfl|football)\b/.test(t) ? "nfl" : null,
    stat,
    style: /\b(safe|safer|safest|likely|low risk|conservative|chalk|locks?|sure)\b/.test(t) ? "safer" : /\b(long ?shots?|big payout|risky|lottery|plus money|high risk|spicy|ladder)\b/.test(t) ? "longshot" : "balanced",
    parlay,
    fresh: /\b(more|different|other|others|another|else|new|again)\b/.test(t),
  };
}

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
export const fullName = (said: string): string => NICKNAMES[said.trim().toLowerCase()] ?? said.trim();
const NICKNAMES: Record<string, string> = {
  dame: "Damian Lillard",
  king: "LeBron James",
  "king james": "LeBron James",
  chef: "Stephen Curry",
  "chef curry": "Stephen Curry",
  "greek freak": "Giannis Antetokounmpo",
  "slim reaper": "Kevin Durant",
  "the joker": "Nikola Jokic",
  "the brow": "Anthony Davis",
  "sun god": "Amon-Ra St. Brown",
  "st brown": "Amon-Ra St. Brown",
  "saint brown": "Amon-Ra St. Brown",
  "amon ra": "Amon-Ra St. Brown",
  mcdavid: "Connor McDavid",
  ovi: "Alex Ovechkin",
  ohtani: "Shohei Ohtani",
  judge: "Aaron Judge",
  haaland: "Erling Haaland",
  messi: "Lionel Messi",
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
export const FILLER = new Set(
  "sunday monday tuesday wednesday thursday friday saturday week weekend night will would does do did can could should is are was a an the to of in on at for with and or more than less least most get gets getting got have has having had hit hits hitting go goes going score scores scoring drop drops put puts up over under plus at tonight today tomorrow game games next his her their this that he she they you think like good bet bets take pick line prop props parlay how many much what whats who when often usually average averages chance chances odds likely again against vs versus lock safe fam yo bro hey so um uh ok okay i me my we it its if or more plus minus total plus".split(
    " ",
  ),
);

/**
 * The player line a question asks about, or null when it is not one. Needs a number, a stat (a bare
 * "score 40" means points) and something left over that could be a name.
 */
export function propAsk(said: string): PropAsk | null {
  const text = regularLegs(said)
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
    .filter((w) => w && !/^[\d.+-]+$/.test(w) && !FILLER.has(w) && !CHATTER.has(w));
  if (!words.length || words.length > 4) return null;
  const raw = words.join(" ");
  const name = NICKNAMES[raw] ?? (words.length === 1 ? NICKNAMES[words[0]] : undefined) ?? raw;
  if (name.length < 3) return null;
  return { name, stat: def.key, line, under, inclusive, versus: vs ? vs[1].trim() : null };
}

/** Words around a list of legs that are never part of a name ("im trying to create this player prop parlay right now i got"). */
export const CHATTER = new Set("im ive id one two another next first second third last other trying try create creating build building make making want wanna gonna thinking about player players proper prop props parlay parlays leg legs legger right now here also then him them guys all whole and with plus put together these those picks pick ticket slip same game sgp please give tell bucks dollars units unit bet placed place placing played playing took taking locked tailed riding ride rolling went gone threw throw thoughts thought rate rating hows worth".split(" "));

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50 };
/**
 * A slip as people say it, made regular before it is read: numbers spelt out ("six assists",
 * "twenty five points") as digits, and a double-double (which has no number) as "1+ double-double".
 */
export function regularLegs(said: string): string {
  return said
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/\b(twenty|thirty|forty|fifty)[ -](one|two|three|four|five|six|seven|eight|nine)\b/g, (_m, a: string, b: string) => String(NUMBER_WORDS[a] + NUMBER_WORDS[b]))
    .replace(new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b(?=\\s*(?:\\+|plus\\b|or more\\b|more\\b)?\\s*(?:${STATS.map((s) => s.words.source.replace(/^\\b\(|\)\\b$/g, "")).join("|")}))`, "g"), (w) => String(NUMBER_WORDS[w]))
    .replace(/\b(?:(?:to )?(?:get|have|record|grab|notch|hit)s? )?(?:an? )?(double|triple)[- ]?doubles?\b/g, " 1+ $1-double ")
    // A yes-or-no football stat said with no number ("daniel jones int", "a kelce td") is one or more.
    // Not "2 passing tds" or "rushing td": those carry their own number or kind.
    .replace(/([a-z])(?<!\b(?:pass|passing|rush|rushing|rec|receiving)) (?:to (?:throw|score) )?(?:an? )?(ints?|interceptions?|tds?|touchdowns?|anytime td)\b(?! pass)/g, "$1 1+ $2");
}

/**
 * Every player line in one message: "Dame 20 plus points, Scottie Barnes 22 plus points, Wemby 14
 * plus rebounds and Luka 40 plus points". Each number followed by a stat is a leg; the name is the
 * last few words before it. A number with no stat after it ("a 4 leg parlay") is not a leg.
 */
export function propLegs(said: string): PropAsk[] {
  const text = regularLegs(said)
    .replace(/[^a-z0-9.+ -]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const numbers = [...text.matchAll(/(?<![a-z0-9.])(\d{1,3}(?:\.\d)?)\s*(\+|plus\b|or more\b)?/g)];
  const out: PropAsk[] = [];
  let from = 0;
  for (const [i, m] of numbers.entries()) {
    const end = m.index + m[0].length;
    const tail = text.slice(end, numbers[i + 1]?.index ?? text.length);
    // The stat has to come straight after the number: within the next few words.
    const near = tail.split(" ").filter(Boolean).slice(0, 4).join(" ");
    const def = STATS.find((s) => s.words.test(near));
    const line = Number(m[1]);
    if (!def || !(line > 0 && line < 700)) continue;
    // A name never runs across the end of a sentence ("...for today. daniel jones 1+ int").
    const head = text.slice(from, m.index).split(/\.\s/).at(-1)!;
    const words = head.split(" ").filter((w) => w && !/^[\d.+-]+$/.test(w) && !FILLER.has(w) && !CHATTER.has(w));
    const stat = def.words.exec(tail);
    from = end + (stat ? stat.index + stat[0].length : 0);
    const last = words.slice(-3);
    // "LeBron 25 points and 8 rebounds": a leg with no name of its own is the same player again.
    if (!last.length) {
      if (out.length) out.push({ ...out[out.length - 1], stat: def.key, line, under: false, inclusive: true });
      continue;
    }
    const raw = last.join(" ");
    const name = NICKNAMES[raw] ?? NICKNAMES[last.slice(-2).join(" ")] ?? (NICKNAMES[last[last.length - 1]] && last.length === 1 ? NICKNAMES[last[0]] : undefined) ?? raw;
    const lead = head.split(" ").filter(Boolean).slice(-2).join(" ");
    const under = /\b(under|fewer|less|below)\b/.test(lead);
    const over = /\b(over|above)\b/.test(lead);
    if (name.length >= 3) out.push({ name, stat: def.key, line, under, inclusive: !under && !over, versus: null });
  }
  return out;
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
  let at = statNames(stat).map((n) => names.indexOf(n));
  const alt = DEF.get(stat)!.alt;
  if (at.some((i) => i < 0) && alt) at = alt.map((n) => names.indexOf(n));
  if (at.some((i) => i < 0)) return null;
  const minutesAt = names.indexOf("minutes");
  const events = obj(root.events);
  const out: LogGame[] = [];
  for (const season of arr(root.seasonTypes).map(obj)) {
    // The season proper: not preseason, playoffs or an all-star game. (A soccer league's season is just named for the league.)
    if (/pre.?season|post.?season|playoff|play-in|all.?star|exhibition/i.test(str(season.displayName))) continue;
    for (const cat of arr(season.categories).map(obj)) {
      if (str(cat.type) !== "event") continue;
      for (const row of arr(cat.events).map(obj)) {
        const e = obj(events[str(row.eventId)]);
        const stats = arr(row.stats).map(str);
        // "2-8" is made-attempted: the first number is the one counted.
        const each = at.map((i) => Number.parseFloat(stats[i] ?? "") || 0);
        const need = stat === "doubleDouble" ? 2 : stat === "tripleDouble" ? 3 : 0;
        const value = need ? (each.filter((v) => v >= 10).length >= need ? 1 : 0) : each.reduce((sum, v) => sum + v, 0);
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
  if (a.stat === "doubleDouble" || a.stat === "tripleDouble") return `${a.under ? "no" : "a"} ${a.stat === "doubleDouble" ? "double-double" : "triple-double"}`;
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

/** Short names for the stat picker on the props page, in the order they are offered. */
export const STAT_CHIPS: [StatKey, string][] = [
  ["points", "Points"],
  ["rebounds", "Rebounds"],
  ["assists", "Assists"],
  ["threes", "Threes"],
  ["pra", "Pts + Reb + Ast"],
  ["pr", "Pts + Reb"],
  ["pa", "Pts + Ast"],
  ["ra", "Reb + Ast"],
  ["steals", "Steals"],
  ["blocks", "Blocks"],
  ["turnovers", "Turnovers"],
  ["passYards", "Pass yards"],
  ["passTds", "Pass TDs"],
  ["completions", "Completions"],
  ["interceptions", "Interceptions"],
  ["rushYards", "Rush yards"],
  ["rushAttempts", "Carries"],
  ["recYards", "Rec yards"],
  ["receptions", "Receptions"],
  ["touchdowns", "Touchdowns"],
  ["hits", "Hits"],
  ["homeRuns", "Home runs"],
  ["rbis", "RBIs"],
  ["runs", "Runs"],
  ["stolenBases", "Stolen bases"],
  ["strikeouts", "Strikeouts"],
  ["earnedRuns", "Earned runs"],
  ["walks", "Walks"],
  ["goals", "Goals"],
  ["shots", "Shots"],
  ["shotsOnTarget", "Shots on target"],
  ["saves", "Saves"],
];

export type StatLog = { key: StatKey; label: string; games: LogGame[] };

/**
 * Every stat a game log carries that this player actually puts up (a quarterback gets passing, not
 * receptions), each with its games newest first. Empty when the log has no regular-season games.
 */
export function statsIn(json: unknown): StatLog[] {
  const out: StatLog[] = [];
  for (const [key, label] of STAT_CHIPS) {
    const games = parseLog(json, key);
    if (games?.length && games.some((g) => g.value > 0)) out.push({ key, label, games });
  }
  return out;
}

/** The stat a player at that position is mostly bet on, so the page opens on it. */
export function mainStat(position: string, stats: StatLog[]): StatKey {
  const want: StatKey[] = /^QB$/i.test(position) ? ["passYards"] : /^(WR|TE)$/i.test(position) ? ["recYards", "receptions"] : /^(RB|FB)$/i.test(position) ? ["rushYards"] : /^(SP|RP|P)$/i.test(position) ? ["strikeouts"] : ["points", "hits", "goals", "saves"];
  return want.find((k) => stats.some((s) => s.key === k)) ?? stats[0].key;
}

/** The season before the one a game log is for, as the feed names it ("2026"), when it lists one. */
export function previousSeason(json: unknown): string | null {
  const season = arr(obj(json).filters).map(obj).find((f) => str(f.name) === "season");
  const years = arr(season?.options).map((o) => str(obj(o).value)).filter((v) => /^\d{4}$/.test(v));
  return years[1] ?? null;
}

/** A half-point line near what the player usually does: the middle of the last ten games. */
export function startLine(games: LogGame[]): number {
  const xs = games.slice(0, 10).map((g) => g.value).sort((a, b) => a - b);
  if (!xs.length) return 0.5;
  const mid = xs.length % 2 ? xs[(xs.length - 1) / 2] : (xs[xs.length / 2 - 1] + xs[xs.length / 2]) / 2;
  return Math.max(0.5, Math.floor(mid - 0.01) + 0.5);
}

export type Split = { label: string; hit: number; of: number; /** The games counted, newest first, so a number can be opened up. */ games: LogGame[] };
export type NextGame = {
  opponent: string;
  opponentAbbr: string;
  home: boolean;
  day: string;
  /** The league's tag for the game ("NBA Cup - Group Play"), and his team's earlier games of that event. */
  tag?: string | null;
  event?: { name: string; games: { opp: string; date: string }[] } | null;
  /** The opponent's division or conference when his team shares it, and the other teams in it. */
  rivals?: { name: string; teams: string[] } | null;
};

/**
 * How often a line has hit, sliced the ways that matter: lately, all season, where the next game
 * is played, against the next opponent, and last season. A slice with no games is left out.
 */
export function propSplits(games: LogGame[], line: number, under: boolean, next?: NextGame | null, before: LogGame[] = []): Split[] {
  const did = (g: LogGame) => (under ? g.value < line : g.value > line);
  const cut = (label: string, gs: LogGame[]): Split => ({ label, hit: gs.filter(did).length, of: gs.length, games: gs });
  // "Last 10" of a nine-game season is the season: a slice that adds nothing is not shown twice.
  const out = [...(games.length > 5 ? [cut("Last 5", games.slice(0, 5))] : []), ...(games.length > 10 ? [cut("Last 10", games.slice(0, 10))] : []), cut("This season", games)];
  if (next) {
    out.push(cut(next.home ? "At home" : "On the road", games.filter((g) => g.home === next.home)));
    const same = (g: LogGame) => g.opponentAbbr === next.opponentAbbr || g.opponent === next.opponent;
    out.push(cut(`vs ${next.opponentAbbr || next.opponent}`, [...games, ...before].filter(same)));
    // Games like this one: the same event ("NBA Cup games"), and the rest of the division or conference.
    const ev = next.event;
    if (ev?.games.length) out.push(cut(`${ev.name} games`, games.filter((g) => ev.games.some((t) => t.opp === g.opponentAbbr && Math.abs(Date.parse(t.date) - Date.parse(g.date)) < 36 * 3_600_000))));
    if (next.rivals) out.push(cut(`vs ${next.rivals.name}`, games.filter((g) => next.rivals!.teams.includes(g.opponentAbbr))));
  } else {
    out.push(cut("At home", games.filter((g) => g.home)), cut("On the road", games.filter((g) => !g.home)));
  }
  if (before.length) out.push(cut("Last season", before));
  return out.filter((x) => x.of > 0);
}

export const average = (games: LogGame[]): number | null => (games.length ? Math.round(mean(games.map((g) => g.value)) * 10) / 10 : null);
