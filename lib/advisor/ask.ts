import "server-only";
import { POSITION_NAMES } from "@/lib/sports/roster";
import { z } from "zod";
import { aiJsonOutcome } from "../ai/openai";
import { bookEventFor, bookEvents, bookGame, bookSports, bookGamesFor, currentEvents, kalshiBookEvent, kalshiGamesFor, kalshiNow, sportKeyOf } from "../books/feed";
import type { SlipLeg } from "../books/slips";
import { prisma } from "../db";
import { clampLean, logPrediction, recordSummary, trustLean } from "./record";
import { asCall, logCalls, propReport } from "./calls";
import { liveFacts, liveGames, livePlain } from "./live";
import { currentWeights } from "./prop-model";
import { legName, parlayAsk } from "../books/parlay-builder";
import { SPORT_KEYS, american, boardOf, onlyBooks, valuePicks, type BoardEvent, type BoardPick, type BookEvent } from "../books/odds";
import { TODAY_LEAGUES, currentSports, freeEvents } from "../books/feed";
import { booksOf, regionOf } from "../auth";
import { edgeLeg, edgeTitle, tonightEdges } from "./edges";
import { PARLAY_LEAGUES, buildParlay, cleanRequest, isPropTitle, legFact, legsFromFacts, parlayText, playerOfTitle, propLeg, type ParlayLeague, type ReasonedLeg } from "./build-parlay";
import { marketsSaid, scopeSaid, sideSaid, slateDay, startsSaid, withoutTimes, type SlateScope } from "./slate-scope";
import { lineFor, liveLine, matchupFacts, playerExtras, playersNamed, propParlay, propPicks, resolvePlayer, seasonStored, tonightBoard, type ParlayLeg } from "./prop-page";
import { injuriesOf } from "../sports/roster-store";
import { understand, type NamedLine, type ParlayOrder } from "./understand";
import { defenceAsk, defenceFacts, positionsSaid, statsFor, type DefenceAsk } from "./defence";
import { reviewLines } from "./review";
import { nameKey, restFrom, valueOf } from "../sports/box-read";
import { fetchGameDetail, gamesFor, nextGameFor } from "../sports/feed";
import { contextLines } from "../sports/context";
import { standingsOf, taggedGamesOf } from "../sports/standings";
import { bookKeyOf, decodeRef, kalshiKeyOf, leagueOf, matchGame, matchup, scoreLine, whenSaid, type Game, type GameMatch } from "../sports/game";
import { compute, readOf, type Computed } from "./compute";
import { angleLines } from "./nfl-angles";
import { driveChance, tendencyLines } from "./nfl-tendencies";
import { fullName, parseLog, picksAsk, propAsk, propLabel, propLegs, readProp, statLabel, statSaid, type PicksAsk, type PropAsk, type StatKey } from "./props";
import { findPlayer, playerLog } from "../sports/players";
import { backgroundLines, situationLines, situationOf, type Situation } from "./situation";

/**
 * The advisor: a question about a real game ("should I take the Chiefs to score this drive?",
 * "is Warriors +6.5 any good?") answered from what is actually known right now: the score and
 * clock, the drive and recent plays, how drives have gone this game, and what the sportsbooks are
 * posting. The model only reasons over those facts; with no model it still returns the facts and
 * the price comparison. It gives an estimate and a read on the price, never a promise.
 */
export type Advice = {
  /** The game the question was read as being about, or null when none was found. */
  game: string | null;
  live: boolean;
  answer: string;
  /** The model's estimated chance of the thing asked, when it gave one. */
  chance: number | null;
  /** How the best posted price compares with that chance. */
  read: "good price" | "about fair" | "poor price" | "no price" | null;
  /**
   * The advisor's own number for the thing asked, when the injuries, form and records in the facts
   * gave it a reason to sit off the market's. An opinion, kept within a few points of the market and
   * scored against results; it only decides the verdict once its record has earned that.
   */
  lean?: { chance: number; why: string; trusted: boolean } | null;
  /** The facts it was given, shown so the answer can be checked. */
  facts: string[];
  source: "ai" | "facts";
  /** Picks or a parlay's legs, each shown as a card with its reasons (record, matchup, market against Fam). */
  legs?: ReasonedLeg[];
};

/** The long dash, which the app never shows (written by code so this file does not contain one). */
const DASH = new RegExp(String.fromCharCode(8212), "g");
const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;

const breakEven = (price: number) => (price < 0 ? -price / (-price + 100) : 100 / (price + 100));

/** One line per posted price: "Warriors to win: best +198 at DraftKings, books' fair chance 33%". */
export function priceLines(event: BookEvent | null): string[] {
  const board = event ? boardOf([event])[0] : null;
  if (!board) return [];
  return board.picks.map((p: BoardPick) => `${p.group === "Winner" && p.label !== "Draw" ? `${p.label} to win` : p.label}: best ${american(p.prices[0].price)} at ${p.prices[0].title} (needs ${pct(breakEven(p.prices[0].price))} to break even)${p.fair != null ? `, books' fair chance ${pct(p.fair)}` : ""} (${p.prices.length} ${p.prices.length === 1 ? "book" : "books"})`);
}

/** Everything known about the game, as plain lines. Pure, so it is tested without a network. */
export function factsFor(game: Game, json: unknown, event: BookEvent | null): string[] {
  const league = leagueOf(game.league)?.name ?? "";
  const state = game.noScore ? (game.state === "in" ? "under way (no score feed for this sport)" : `starts ${game.detail}`) : game.state === "in" ? scoreLine(game) : game.state === "post" ? `final: ${scoreLine(game)}` : `not started (${game.detail})`;
  const out = [`${league ? `${league}: ` : ""}${matchup(game)}, ${state}`];
  if (!game.noScore && game.state === "in" && game.liveHomeWin != null) out.push(`Live win chance: ${game.home.short} ${pct(game.liveHomeWin)}, ${game.away.short} ${pct(1 - game.liveHomeWin)}`);
  if (!game.noScore && game.preHomeWin != null) out.push(`Before the game: ${game.home.short} ${pct(game.preHomeWin)} to win${game.total != null ? `, total ${game.total}` : ""}${game.spreadHome != null ? `, ${game.home.short} ${game.spreadHome > 0 ? "+" : ""}${game.spreadHome}` : ""}`);
  if (json) {
    const sit = situationOf(json);
    out.push(...backgroundLines(json));
    out.push(...situationLines(sit));
    // The NFL has three seasons of history to compare this spot with.
    if (game.league === "football/nfl" && game.state === "in") out.push(...tendencyLines(sit));
  }
  // The NFL angles bettors argue over (primetime, underdog and spread records), before or during the game.
  if (game.league === "football/nfl") out.push(...angleLines({ home: game.home.abbr, away: game.away.abbr, start: game.start, spreadHome: game.spreadHome }));
  out.push(...priceLines(event));
  return out.map((l) => l.replace(DASH, ", "));
}

/**
 * "Do they score on this drive?", "touchdown this drive?": answered from the NFL's history for the
 * spot, leaned toward how these two teams' drives have gone this season. Null for any other question,
 * any other league, or when no drive is in progress.
 */
export function driveAnswer(question: string, game: Game, sit: Situation | null): Computed | null {
  if (game.league !== "football/nfl" || game.state !== "in" || !sit?.offense) return null;
  const q = question.toLowerCase();
  if (!/\b(this|the|current|that)\s+(drive|possession|series)\b|\bon (this|the) drive\b/.test(q)) return null;
  const what = /\b(touchdown|td|end ?zone|punch it in)\b/.test(q) ? "touchdown" : /\b(score|scores|points|field goal|fg)\b/.test(q) ? "score" : null;
  if (!what) return null;
  const r = driveChance(sit, what);
  if (!r) return null;
  const p = r.chance;
  const odds = p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100);
  return { chance: p, read: "no price", line: `For the thing asked (${sit.offense} ${what === "touchdown" ? "touchdown" : "points"} on this drive): about ${pct(p)}, from how NFL drives have ended from this spot (${r.n.toLocaleString("en-US")} plays) and how these two teams' drives have gone this season. A fair price would be about ${american(odds)}` };
}

/** The model for advisor answers: ADVISOR_MODEL when set, else whatever the rest of the app uses. */
const advisorModel = (): string | undefined => process.env.ADVISOR_MODEL?.trim() || undefined;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["answer", "chance", "read", "lean", "leanWhy"],
  properties: {
    lean: { anyOf: [{ type: "number" }, { type: "null" }] },
    leanWhy: { anyOf: [{ type: "string" }, { type: "null" }] },
    answer: { type: "string" },
    chance: { anyOf: [{ type: "number" }, { type: "null" }] },
    read: { type: "string", enum: ["good price", "about fair", "poor price", "no price"] },
  },
};
/** A written answer kept under `max` characters, ending at a whole sentence rather than mid-word. */
export const clip = (x: string, max: number) => {
  if (x.length <= max) return x;
  const cut = x.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > max / 2 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
};
const zOut = z.object({ lean: z.number().nullable().optional().transform((n) => (typeof n !== "number" || !Number.isFinite(n) ? null : n > 1 && n <= 100 ? n / 100 : n >= 0 && n <= 1 ? n : null)), leanWhy: z.string().nullable().optional().transform((x) => (x ? x.slice(0, 300) : null)), answer: z.string().min(1).transform((x) => clip(x, 2400)), chance: z.number().nullable().transform((n) => (typeof n !== "number" || !Number.isFinite(n) ? null : n > 1 && n <= 100 ? n / 100 : n >= 0 && n <= 1 ? n : null)), read: z.enum(["good price", "about fair", "poor price", "no price"]) });

const INSTRUCTIONS = `You are Fam, the friend in the group chat who actually knows ball and knows betting. You talk like a Gen Z friend texting: casual, quick, first person, contractions, short sentences. Slang is natural and light, the way it shows up in a real text: things like "ngl", "lowkey", "fr", "cooked", "that's a W", "valid", "I'm not gonna lie", "chalk", "dog", "the hook", "juice". One or two per answer at most, never forced, never a string of them, and none at all when the topic is serious. Numbers stay exact and the reasoning stays sharp: the voice is relaxed, the thinking is not. Never sound like a report: no "the books' fair chance is", no "based on the facts provided", no bullet points. Say "books got this right around 50%" or "you're getting +103 so it only has to hit 49% of the time". No swearing, no crude jokes, and never talk down to the user.
You think in angles: what kind of game it is (an NBA Cup game, playoffs, a tournament, a division or conference rival, as the FACTS say), the spot on the schedule, primetime, home and road, dog or favourite, records against the spread, who they've actually played, streaks, injuries. And you always weigh an angle against the price, because a good story at a bad number is still a bad bet. When a popular angle has no league-wide support in the FACTS, say so straight. When a record is a tiny sample, say that too. A team that hasn't covered in a long time is not "due": every spread is set fresh, so a streak by itself means nothing, though who those games were against might.
You are given FACTS about one real game: the score and clock, the drive or recent plays, how drives have gone this game, box score leaders, and the best posted sportsbook price for each line with the books' own fair chance.
Answer the QUESTION in 3 to 5 short plain sentences.
- Work the angles. Pick the two or three FACTS that matter most for this question (a spread record, a primetime or underdog record, a home or road split, a key injury, the league-wide result of the angle) and say which way each one cuts, by name and number. Do not answer with only the price when the FACTS hold angles: a bettor would never stop there.
- Then weigh them: do the angles agree with each other, and do they hold up against the league-wide numbers and the sample sizes? Say which side they favour, or that they cancel out.
- If the FACTS have a line starting "For the thing asked", that line is the answer's numbers: use its chance and its verdict exactly, do not replace them with your own, and spend your sentences on why (the situation, the score, how the game has gone).
- Use only the FACTS. Never invent a stat, a player, an injury, a price or a season-long tendency. If the facts do not cover something, say you do not have it.
- Never mention the FACTS, "the app", "the data", "what I was given" or how you got the numbers: the user does not see them. Say "I don't have his game tonight", not "the facts don't include it" or "the app only gave me three props".
- Give your estimated chance of the thing asked, as a number from 0 to 1 in "chance", and say it in the answer as a percent. Reason from the situation: field position and down, how each side's drives have gone, time left, the score, the live win chance.
- Each posted price line gives the chance it needs to break even. Compare your chance with that number: "good price" only when your chance is at least 3 points above it, "poor price" when at least 3 points below, otherwise "about fair". The books' fair chance is a strong guide: without a concrete reason from the FACTS, stay within a few points of it, which usually means "about fair".
- If the question compares two options, say which is the better value and by how much, set "chance" to null, and set "read" for the better option.
- If no price for that exact thing is in the FACTS (most player props and drive results are not), set "read" to "no price", and say what odds would be a fair price for your estimated chance so the user can compare with what their book shows.
- You may say where you lean and why ("I lean Chargers plus the points here, because..."), in your own voice. Do not order the user around, do not say how much to stake, and never call anything a lock or a sure thing: the choice is theirs.
- Separately, give your own lean in "lean" (0 to 1) with one sentence in "leanWhy": where YOU would put the chance of the thing asked after weighing the injuries, records, season series and form in the FACTS. Name the specific fact that moves you. It may differ from the market by a few points at most; the market already knows most of what you know. If nothing in the FACTS gives a concrete reason to differ, set both to null. Do not repeat the lean inside "answer".
- A FACT starting "Note:" is something the user needs to hear first (for example that the team does not play on the day they asked about, and which game this is instead). Open with it, in your own words.
- If the QUESTION names a team, player or matchup that is not the game in the FACTS, say that first and do not give a chance for the thing they asked.
- Say the chance once. When your number is just the books' number, say the books have it there; do not call it your estimate and do not repeat it.
- If the FACTS have no line starting "For the thing asked", the user has not asked about one exact bet, so you are giving an opinion. Say which side or bet you lean to and why, call it a lean, and judge its price against the books' fair chance for that line in the FACTS, not against a number of your own. Trends like spread records do not beat the books by themselves, so they never make a price "good"; set "read" to null.
- Small samples are weak evidence: three drives say little. Say so when the estimate leans on them.
- Never promise an outcome, never say a bet is safe or a lock, never tell the user how much to stake.
- No emoji, no em dash, no lists.`;

/** An earlier question and its answer in the same conversation, sent back so a follow-up has something to follow. */
export type Turn = { q: string; answer: string; facts: string[]; game: string | null };
export type AskInput = { question: string; gameRef?: string | null; userId?: string | null; history?: Turn[] };
type Found = { game: Game; json: unknown; event: BookEvent | null; note?: string };

const NIGHT_FOOTBALL = /\b(?:(thursday|monday|sunday) night football|tnf|mnf|snf)\b/i;
/** "Thursday Night Football", with no team named: that night's game (the last to kick off). */
async function nightFootball(question: string): Promise<Game | null> {
  const m = NIGHT_FOOTBALL.exec(question);
  if (!m) return null;
  const day = m[1]?.toLowerCase() ?? ({ tnf: "thursday", mnf: "monday", snf: "sunday" } as Record<string, string>)[m[0].toLowerCase()];
  const q = `nfl ${day}`;
  const when = whenSaid(q);
  if (!when || when.past) return null;
  const starts = (g: Game) => Date.parse(g.start);
  const list = (await gamesFor(q)).filter((g) => g.league === "football/nfl" && g.state !== "post" && (g.state === "in" || (starts(g) >= when.from && starts(g) <= when.to)));
  return list.sort((a, b) => starts(b) - starts(a))[0] ?? null;
}

/**
 * "Does Sinner beat Alcaraz?" matched to Alcaraz against someone else. For sports known only by
 * people's names there is no list of every player, so this reads the sentence: one side of the game
 * was named, and it was set against a name that is not the other side.
 */
function namesAnother(question: string, m: GameMatch): boolean {
  if (m.home && m.away) return false;
  const t = question.toLowerCase().replace(/[^a-z0-9 ]+/g, " ");
  const sides = `${m.game.home.name} ${m.game.away.name}`.toLowerCase();
  const filler = /^(the|him|her|them|his|their|this|that|tonight|today|tomorrow|anyone|anybody|everyone|sets?|straight|win|wins|does|will|can|should|would|could|going|gonna|game|match|fight|bet|money|take|pick|favou?red|favou?rite|rounds?|decision|and)$/;
  for (const x of t.matchAll(/\b([a-z]{3,})\s+(?:beats?|defeats?|vs|versus|against|over)\s+(?:the\s+)?([a-z]{3,})\b/g)) {
    const [a, b] = [x[1], x[2]];
    const inGame = (w: string) => sides.includes(w);
    if ((inGame(a) && !inGame(b) && !filler.test(b)) || (inGame(b) && !inGame(a) && !filler.test(a))) return true;
  }
  return false;
}

/** "Wednesday, November 18" on the US east coast, which is how games are dated. */
const dayOf = (start: string) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" }).format(new Date(start));

/** A team's next game in the coming week, whatever day the words named. */
async function nextGame(question: string): Promise<Found | null> {
  const m = await nextGameFor(question);
  const d = m ? await fetchGameDetail(m.game.league, m.game.id) : null;
  if (!d || d.game.state === "post") return null;
  const when = whenSaid(question);
  const note = when && !when.past ? `Note: they do not play when the question says. Their next game is this one, on ${dayOf(d.game.start)}: say that first, plainly` : undefined;
  return { game: d.game, json: d.json, event: await bookEventFor(d.game), note };
}

/** A game already played that the words name, most recent first. */
async function playedGame(question: string): Promise<Game | null> {
  const games = await gamesFor(question).catch(() => [] as Game[]);
  const hits = games.filter((g) => g.state === "post" && matchGame(question, [{ ...g, state: "pre" }], Date.now(), { anyDay: true }));
  return hits.sort((a, b) => Date.parse(b.start) - Date.parse(a.start))[0] ?? null;
}

/** The game a question is about: the one a bet follows when given, else found from the words. */
async function resolve(i: AskInput): Promise<Found | null> {
  const ref = decodeRef(i.gameRef);
  const fromKalshi = async (league: string, id: string) => {
    const now = await kalshiNow(league, id);
    return now && "game" in now ? { game: now.game, json: null, event: kalshiBookEvent(now.game, now.event) } : null;
  };
  if (ref && kalshiKeyOf(ref.league)) return fromKalshi(ref.league, ref.id);
  if (ref && bookKeyOf(ref.league)) {
    // Only a sport the provider really lists: a made-up key must not buy a read.
    const key = bookKeyOf(ref.league);
    if (!Object.values(SPORT_KEYS).includes(key as string) && !(await bookSports()).some((x) => x.key === key)) return null;
    const hit = await bookGame(ref.league, ref.id);
    return hit ? { game: hit.game, json: null, event: hit.event } : null;
  }
  let league = ref?.league;
  let id = ref?.id;
  if (!ref) {
    const m = matchGame(i.question, await gamesFor(i.question))?.game ?? (await nightFootball(i.question));
    if (!m) {
      const b = matchGame(i.question, await bookGamesFor(i.question));
      const hit = b && !namesAnother(i.question, b) ? await bookGame(b.game.league, b.game.id) : null;
      if (hit) return { game: hit.game, json: null, event: hit.event };
      const k = matchGame(i.question, await kalshiGamesFor(i.question));
      return k && !namesAnother(i.question, k) ? fromKalshi(k.game.league, k.game.id) : null;
    }
    league = m.league;
    id = m.id;
  }
  const d = league && id ? await fetchGameDetail(league, id) : null;
  if (!d) return null;
  return { game: d.game, json: d.json, event: d.game.state === "post" ? null : await bookEventFor(d.game) };
}

/**
 * Records ("12-10", "7-14-1") quoted in a piece of the model's writing that appear nowhere in the
 * facts it was given. A small model will invent a plausible-looking record; one of these means that
 * piece cannot be trusted.
 */
export function inventedRecords(text: string, facts: string[]): string[] {
  const known = facts.join(" | ");
  const quoted = text.match(/(?<![\d.])\d{1,3}-\d{1,3}(?:-\d{1,2})?(?!\d|\.\d|-\d)/g) ?? [];
  return [...new Set(quoted)].filter((r) => !new RegExp(`(?<![\\d.-])${r}(?![\\d-])`).test(known));
}

/** A posted line as a leg that can be settled later: what has to happen, and the price it was offered at. */
function legOf(game: Game, event: BookEvent, pick: BoardPick): SlipLeg | null {
  const sport = sportKeyOf(game.league);
  const m = /^[^:]+:(h2h|spreads|totals):(home|away|draw|over|under)$/.exec(pick.id);
  if (!sport || !m || !pick.prices.length) return null;
  return { sport, eventId: event.id, pickId: pick.id, market: m[1] as SlipLeg["market"], side: m[2] as SlipLeg["side"], point: pick.point, label: pick.group === "Winner" && pick.label !== "Draw" ? `${pick.label} to win` : pick.label, home: event.home, away: event.away, start: event.start, price: pick.prices[0].price };
}

/**
 * "Build me a three-leg parlay": put together from every sport whose prices are current, with the
 * true chance it hits and the book that pays most. Worked out by the app; no model involved.
 */
const SPORT_WORDS: [RegExp, string][] = [
  [/\b(college football|cfb|ncaaf)\b/, "football/college-football"],
  [/\b(college basketball|college hoops|cbb|ncaab)\b/, "basketball/mens-college-basketball"],
  [/\bnfl\b|(?<!college )\bfootball\b/, "football/nfl"],
  [/\bnba\b|(?<!college )\bbasketball\b/, "basketball/nba"],
  [/\b(nhl|hockey)\b/, "hockey/nhl"],
  [/\b(mlb|baseball)\b/, "baseball/mlb"],
];
/**
 * The board a parlay or a "what is worth a bet" answer is built from: the sport the words name, or
 * everything in hand. With nothing current in hand it reads one or two sports first (the same read
 * opening that sport's Lines board makes, kept for ten minutes), so the question works asked cold.
 */
async function boardFor(question: string, mine: Set<string> | null = null): Promise<{ board: BoardEvent[]; /** A day was named and nothing priced is played then, so this is the rest of the board. */ otherDays: boolean }> {
  const t = question.toLowerCase();
  const leagues = SPORT_WORDS.filter(([re]) => re.test(t)).map(([, l]) => l);
  const keys = leagues.map((l) => sportKeyOf(l)).filter(Boolean);
  const inHand = async () => {
    const events = await currentEvents();
    if (!keys.length) return events;
    const sportOf = new Map((await currentSports()).map((x) => [x.id, x.sport] as const));
    return events.filter((e) => keys.includes(sportOf.get(e.id) ?? ""));
  };
  let events = await inHand();
  if (!events.length) {
    for (const l of (leagues.length ? leagues : ["football/nfl", "basketball/nba"]).slice(0, 2)) await bookEvents(l).catch(() => []);
    events = await inHand();
  }
  // Nothing paid for is in hand (the day's reads are spent, or books are off): the free exchange
  // prices still say who is favoured tonight, so the answer is never "I have nothing".
  if (!events.length) {
    const free = await Promise.all((leagues.length ? leagues : TODAY_LEAGUES).slice(0, 7).map((l) => freeEvents(l).catch(() => ({ events: [] as BookEvent[] }))));
    events = free.flatMap((f) => f.events);
  }
  // Only the asker's own books, when they have said which and at least one of them has a price.
  const every = boardOf(events);
  const kept = onlyBooks(every, mine);
  const board = kept.length ? kept : every;
  // "For tonight", "for Sunday": only games played then, when there are any.
  const when = whenSaid(question);
  if (!when || when.past) return { board, otherDays: false };
  const then = board.filter((e) => e.live ? when.days.includes(0) : Date.parse(e.start) >= when.from && Date.parse(e.start) <= when.to);
  return then.length ? { board: then, otherDays: false } : { board, otherDays: board.length > 0 };
}
const OTHER_DAYS = "I have no prices in hand for games then, so this is from the games coming up. ";

/** "Beat the books", "any +EV": a price at some book or the exchange that pays more than the sharp books' fair chance. Null when there is none. */
const EDGE_ASK = /\b(?:(?:books?|lines?) (?:are|is) soft|soft(?:est)? books?|beat (?:the )?(?:books?|bookies|sportsbooks?|market)|make (?:some )?money|(?:price|line) (?:gaps?|shop\w*)|edges?|positive ev|value (?:bets?|plays?|props?)|mispriced|soft lines?|stale lines?)\b|\+ ?ev\b/i;
async function edgeAdvice(mine: Set<string> | null, question = ""): Promise<Advice | null> {
  // Player lines first: the books disagree most there, and one book is often slow to move.
  // "NFL price gaps": only that league's lines. Player price gaps are NBA and NFL only.
  const named = leaguesSaid(question);
  const leagues = named.filter((l) => l === "nba" || l === "nfl");
  if (named.length && !leagues.length) return { game: "Price gaps tonight", live: false, chance: null, read: null, source: "facts", answer: `Price gaps are on NBA and NFL player lines only for now, so I have none for ${named.map((l) => PARLAY_LEAGUES.find((x) => x.key === l)?.name ?? l).join(" or ")}. Ask for an NBA or NFL one, or a ${PARLAY_LEAGUES.find((x) => x.key === named[0])?.name ?? named[0]} parlay of game lines.`, facts: [] };
  const gaps = await tonightEdges({ books: mine, ...(leagues.length ? { leagues } : {}) }).catch(() => null);
  // A player named ("an edge on Lillard's threes"): only his lines, or plainly none.
  const said = ` ${question.toLowerCase().replace(/[^a-z ]+/g, " ")} `;
  const players = (gaps?.players ?? []).filter((n) => n.toLowerCase().split(" ").filter((w) => w.length > 3 && !/^(jr|sr|iii)$/.test(w)).some((w) => said.includes(` ${w} `)));
  if (gaps && players.length) {
    const his = gaps.edges.filter((e) => players.includes(e.name));
    if (!his.length) return { game: "Price gaps tonight", live: false, chance: null, read: null, source: "facts", answer: `No book is paying more than the fair price on ${players.slice(0, 2).join(" or ")}'s lines right now: every price I have for ${players.length > 1 ? "them" : "him"} is at or under what the sharp books say it is worth. Ask about his line itself and I will work through it.`, facts: [] };
    gaps.edges = his;
  } else if (gaps) {
    // Someone named who has no priced line tonight ("an edge on Jokic"): say so, not the whole slate.
    const left = said.replace(EDGE_ASK, " ").replace(/\b(?:any|anything|is|there|an|a|the|on|for|in|of|what|whats|where|which|who|tonight|today|bets?|plays?|props?|lines?|player|good|best|me|find|show|give|got|do|you|see|his|their|threes|points|rebounds|assists|over|under|value|ev|books?|soft|we|can|how|to|it|at)\b/g, " ").trim();
    if (/[a-z]{4,}/.test(left)) {
      const p = await resolvePlayer(left).catch(() => null);
      const words = new Set(left.split(/\s+/));
      if (p && p.name.toLowerCase().replace(/[^a-z ]/g, "").split(" ").some((w) => w.length > 2 && words.has(w))) return { game: "Price gaps tonight", live: false, chance: null, read: null, source: "facts", answer: `${p.name} has no game with posted player lines in the next day, so there is no price to compare. ${gaps.edges.length ? `Tonight's gaps are on other players: ask for the best bets tonight to see them.` : ""}`.trim(), facts: [] };
    }
  }
  if (gaps?.edges.length) {
    const top = gaps.edges.slice(0, 6);
    const legs = top.map((e) => edgeLeg(e));
    const at = gaps.at ? ` Prices as of ${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(gaps.at)} ET; a gap can close fast, so check the price before you bet.` : "";
    const pick = gaps.pickem.slice(0, 3);
    const pickSaid = pick.length ? ` On pick'em apps, the likeliest by the books' numbers: ${pick.map((p) => `${edgeTitle(p)} on ${p.app} (${Math.round(p.fair * 100)}%)`).join(", ")}.` : "";
    const brief = `I compared ${gaps.games} game${gaps.games === 1 ? "" : "s"}' player lines across every book against the sharpest prices. ${top.length === 1 ? "One price is" : `${top.length} prices are`} paying more than the line is worth.${at}${pickSaid} These are price gaps, not locks: they win over many bets, and any one of them can lose. Keep stakes small and even.`;
    return { game: "Price gaps tonight", live: false, chance: null, read: null, source: "facts", answer: brief, facts: legs.map((l, k) => legFact(l, k)), legs };
  }
  return null;
}

const BEST_BETS = /\b(best bets?|good bets?|what (?:should|do|can) i (?:bet|take|play)|who (?:should|do) i (?:bet|take)|what(?:s| is|'s) the (?:move|play)|any (?:good )?(?:value|bets|plays)|plays? (?:for|of the) (?:tonight|today|day)|worth (?:a bet|betting)|beat (?:the )?(?:books?|bookies|sportsbooks?|market)|make (?:some )?money|(?:price|line) (?:gaps?|shop\w*)|edges?|\+ ?ev|positive ev|value (?:bets?|plays?|props?)|mispriced|soft lines?|stale lines?)\b/i;
/** "What should I bet tonight?" with no game named: where a book is paying more than the fair chance. */
async function valueAdvice(question: string, mine: Set<string> | null = null): Promise<Advice | null> {
  if (!BEST_BETS.test(question)) return null;
  const gaps = await edgeAdvice(mine, question);
  if (gaps) return gaps;
  const { board, otherDays } = await boardFor(question, mine);
  const picks = valuePicks(board, { take: 3 });
  const base = { game: "Best prices", live: false, chance: null, read: null, source: "facts" as const };
  if (!board.length) return { ...base, answer: "I do not have current prices in hand to pick from. Name a game and I can work through it, or open a sport on the Lines page.", facts: [] };
  if (!picks.length) {
    // One price per game (the exchange alone) cannot show a book overpaying, but it does say who
    // is favoured and which games are close: say that, rather than nothing.
    // The games people mean first: the main pro leagues from the free board, then whatever else is in hand.
    const pro = boardOf((await Promise.all(["football/nfl", "basketball/nba", "hockey/nhl"].map((l) => freeEvents(l).catch(() => ({ events: [] as BookEvent[] }))))).flatMap((f) => f.events));
    const soon = /\b(tonight|today|now)\b/i.test(question) ? pro.filter((e) => e.live || Date.parse(e.start) - Date.now() < 18 * 3_600_000) : pro;
    const seen = new Set<string>();
    const sides = [...soon, ...board]
      .filter((e) => !seen.has(`${e.home}|${e.away}`) && seen.add(`${e.home}|${e.away}`))
      .flatMap((e) => e.picks.filter((p) => p.group === "Winner" && p.fair != null).map((p) => ({ e, p, fair: p.fair as number })));
    const strong = sides.filter((x) => x.fair >= 0.6 && x.fair <= 0.85).slice(0, 3);
    const props = await tonightBoard("nba", "points").catch(() => []);
    const close = (soon.length ? soon : board).filter((e) => e.picks.some((p) => p.group === "Winner" && p.fair != null && Math.abs(p.fair - 0.5) <= 0.06)).slice(0, 2);
    const facts = [...strong.map((x) => `${x.p.label} to beat ${x.p.label === x.e.home ? x.e.away : x.e.home}: the market says ${Math.round(x.fair * 100)}%${x.p.prices[0] ? `, ${american(x.p.prices[0].price)} at ${x.p.prices[0].title}` : ""}`), ...close.map((e) => `${e.away} against ${e.home} is priced close to a coin flip`)];
    if (!facts.length) return { ...base, answer: "Nothing on the board is paying meaningfully more than its fair chance right now. That is the normal state of things: most prices are about fair, and passing is a fine play. Name a game and I will work through it.", facts: [] };
    return { ...base, answer: `${otherDays ? OTHER_DAYS : ""}No book is clearly overpaying on anything right now, so there is no free value to point at. What the market likes most: ${facts.slice(0, strong.length).map((f) => `${f}.`).join(" ")}${close.length ? ` Closest games: ${close.map((e) => `${e.away} against ${e.home}`).join(", ")}.` : ""}${props.length ? ` On player props, ${props.slice(0, 2).map((r) => `${r.name} ${Math.ceil(r.line)}+ points has hit in ${r.hit} of the last ${r.of} and the market has it at ${Math.round(r.chance * 100)}%`).join("; ")}.` : ""} A favourite's price already charges you for being likely, so none of these is a gift. Ask me about any one of them, a player ("Dame 20 plus points"), or for a parlay.`, facts };
  }
  const facts = picks.map((v) => `${legName(v.pick)} (${v.event.away} at ${v.event.home}): ${v.pick.prices[0].title} pays ${american(v.pick.prices[0].price)}, about ${Math.round(v.edge * 100)}% more than the books' own fair chance of ${pct(v.pick.fair as number)} is worth`);
  return { ...base, answer: `${otherDays ? OTHER_DAYS : ""}Here is where one book is paying more than the rest think it should. ${facts.map((f) => `${f}.`).join(" ")} These are price gaps, not predictions: each one still loses as often as its chance says.`, facts };
}

const CHASING = /\b(?:win|get|make|earn)\s+(?:it|that|this|everything|my money|the money|(?:some |my |the )?money|what i lost)\s+(?:all\s+)?back\b|\bchas(?:e|ing) (?:my |the )?loss|\bdown bad\b|\b(?:need|have|got) to (?:win|hit|make)\b.*\b(?:rent|bills|loan|debt|back)\b|\b(?:rent|loan|tuition|bill) money\b|\b(?:lost|blew|lose|losing|blown) (?:a lot|so much|everything|it all|my (?:paycheck|savings|rent|money|check)|\$\d[\d,]*|\d[\d,]* (?:dollars|bucks))\b|\bdown \$?\d[\d,]* (?:dollars|bucks|today|tonight|this week)\b|\b(?:pay|for|make) (?:my |the )?(?:rent|bills)\b.*\b(?:bet|win|money|make)\b|\b(?:bet|win|money|make)\b.*\b(?:pay|for|make) (?:my |the )?(?:rent|bills)\b/i;
/** Betting to clear a debt: "a parlay to pay off my credit card", "win enough to cover my loan". */
const DEBT = /\b(?:pay(?:ing)? off|pay down|cover|clear)\b.{0,30}\b(?:credit cards?|card bill|debts?|loans?|my bills|my rent|car payment|mortgage)\b|\b(?:credit card|student loan) (?:debt|bill|payment)\b/i;
/** Asking for certainty, said up front so it is answered before any pick path reads "lock" as Drew Lock. */
const LOCK_ASK = /\b(?:give|gimme|need|want|got|what'?s|whats|any|send)\b.{0,25}\b(?:a |the |your |some )?(?:locks?|lock of the (?:day|night|week)|sure things?|free money)\b|\bguaranteed\b|\b(?:can'?t|cannot|won'?t) (?:lose|miss)\b/i;
/** "Will Luka Doncic score 30", "does Cade get 8 assists": a question about one named person's number. */
const NAMED_ASK = /\b(?:will|does|did|can|could|is|has)\s+([a-z][a-z.'-]+(?:\s+[a-z][a-z.'-]+)?)\s+(?:get|score|have|hit|go|drop|put|record|grab|make|throw|catch|rush|finish)\b/i;
const CHASING_ANSWER = "I am not going to point you at a bet to win it back. Chasing a loss is how a bad day turns into a worse one, and no price gets better because you are down. The best play tonight is to stop. If it has stopped being fun or it is hard to stop, call or text 1-800-GAMBLER, any time, free and private.";
const PROP_STAT = /\b\d+(?:\.\d+)?\+?\s*(?:passing |rushing |receiving |total )?(?:yards|yds|rebounds|boards|assists|threes|three pointers|strikeouts|touchdowns|tds|receptions|catches|saves|hits|home runs|homers|sacks|interceptions)\b|\banytime (?:td|touchdown|scorer|goal ?scorer)\b|\b(?:triple|double) double\b/i;
/** "Will Luka score 40", "Curry drops 30", "Tatum 28 points": someone's number, said without a game total's words. */
const PROP_SCORE = /\b(?:scores?|scoring|drops?|goes? for|go for|puts? up)\s+(?:over |under |more than |at least |less than )?\d{1,3}(?:\.5)?\+?(?!\s*(?:%|percent|bucks|dollars))\b|\b\d{1,3}(?:\.5)?\+?\s*(?:points|pts)\b/i;
const GAME_TOTAL = /\b(total|combined|both teams|o\/u|over under)\b/i;
const isProp = (q: string) => PROP_STAT.test(q) || (PROP_SCORE.test(q) && !GAME_TOTAL.test(q) && !/\b(?:over|under)\s+\d{2,3}(?:\.5)?\s*(?:points|pts)\b/i.test(q));
const PROP_ANSWER = "I could not find that player or that stat, so I am not going to guess. Say it like \"Dame 20 plus points\" or \"Jokic over 11.5 rebounds\" and I will pull their game log. I can also work through the game itself: the winner, the spread and the total.";
const LOCK = /\b(locks?|guaranteed?|sure thing|can'?t (?:lose|miss)|free money|100 ?(?:%|percent))\b/i;
const LOCK_ANSWER = "There is no such thing as a lock. The heaviest favourite on the board still loses some of the time, and its price already charges you for how likely it is. Name a game and I will tell you what the books think, what the angles say and whether the price is fair.";

/**
 * A player's line ("Dame 20 plus points"): how often it has happened, from the player's own game
 * log, with where and who they play next. Null when the words are not one, or the player or the stat
 * cannot be found, and the caller says what it does not have.
 */
async function propAdvice(question: string, userId?: string | null, given?: PropAsk, note?: string): Promise<Advice | null> {
  const want = given ?? propAsk(question);
  if (!want) return null;
  const player = await resolvePlayer(want.name).catch(() => null);
  if (!player) return null;
  const json = await playerLog(player);
  const log = json ? parseLog(json, want.stat) : null;
  const title = `${player.name}, ${propLabel(want)}`;
  if (!log) return { game: title, live: false, answer: `I do not have ${statLabel(want.stat)} in ${player.name}'s game log, so I cannot say how often that happens.`, chance: null, read: null, facts: [], source: "facts" };
  // Where and who they play next, so the right split is the one talked about.
  const m = player.team ? await nextGameFor(player.team).catch(() => null) : null;
  const g = m?.game ?? null;
  const atHome = g ? g.home.name === player.team : false;
  const other = g ? (atHome ? g.away : g.home) : null;
  const next = g && other ? { opponent: other.name, opponentAbbr: other.abbr, home: atHome, day: Date.parse(g.start) > Date.now() - 86_400_000 ? dayOf(g.start) : "a day not set yet" } : null;
  const read = readProp(player.name, want, log, next);
  const facts = [`${player.name}${player.position ? ` (${player.position})` : ""}${player.team ? `, ${player.team}` : ""}`, ...read.facts, ...(note ? [note] : [])];
  // What the stored quarters and the game page add: how he splits a game, who is out, and, while
  // his game is on, where he stands and how often he has got the rest from that point.
  const follow = g ? { path: g.league, id: g.id } : null;
  const extra = await playerExtras(player, [{ key: want.stat, label: statLabel(want.stat), games: log }], next, follow).catch(() => null);
  // A double-double is yes or no for a whole game: quarters, and what a defence "allows" of them, say nothing.
  const yesNo = want.stat === "doubleDouble" || want.stat === "tripleDouble";
  const quarters = yesNo ? [] : (extra?.quarters[want.stat] ?? []);
  if (quarters.length >= 3) {
    const per = [0, 1, 2, 3].map((i) => Math.round((quarters.reduce((a, q) => a + q[i], 0) / quarters.length) * 10) / 10);
    facts.push(`By quarter this season (${quarters.length} games): Q1 ${per[0]}, Q2 ${per[1]}, Q3 ${per[2]}, Q4 ${per[3]}. First half ${Math.round((per[0] + per[1]) * 10) / 10}, second half ${Math.round((per[2] + per[3]) * 10) / 10}`);
  }
  for (const w of extra?.without ?? []) if (w.avg[want.stat]) facts.push(`${w.name} is ${w.status}: without him ${w.avg[want.stat]!.without} ${statLabel(want.stat)} a game over ${w.games} games, ${w.avg[want.stat]!.with} with him`);
  const ladder = extra?.prices[want.stat] ?? [];
  // With an exchange price in hand, the line about having no price at all would contradict it.
  if (ladder.length) for (let k = facts.length - 1; k >= 0; k--) if (facts[k].startsWith("No sportsbook price")) facts.splice(k, 1);
  if (ladder.length && yesNo) facts.push(`Exchange (Kalshi) price for ${propLabel(want)} in his next game: the market's chance is ${Math.round(ladder[0].chance * 100)}%`);
  else if (ladder.length) facts.push(`Exchange (Kalshi) prices for his next game, the market's chance of each: ${ladder.map((r) => `${Math.ceil(r.line)}+ ${Math.round(r.chance * 100)}%`).join(", ")}`);
  const allowed = yesNo ? undefined : extra?.defence[want.stat];
  if (allowed && extra?.defenceOf) {
    const most = allowed.of - allowed.rank + 1;
    facts.push(`${extra.defenceOf.to} average ${allowed.perGame} ${statLabel(want.stat)} a game against ${extra.defenceOf.team}. That is number ${most} of ${allowed.of} teams for most allowed (1 would be the softest defence, ${allowed.of} the stingiest)${allowed.lately ? `. Over their last ${allowed.lately.games} games it is ${allowed.lately.perGame} a game` : ""}`);
  }
  const like = yesNo ? undefined : extra?.comps[want.stat];
  if (like && extra?.defenceOf) facts.push(`Similar players (${extra.defenceOf.to} averaging ${like.from} to ${like.to} ${statLabel(want.stat)}) against ${extra.defenceOf.team} this season: they averaged ${like.got} in those ${like.of} games against ${like.usual} usually, and ${like.beat} of ${like.of} beat their own average. For example ${like.games.slice(0, 4).map((c) => `${c.name} ${c.value} (usually ${c.usual})`).join(", ")}`);
  const now = follow && g?.state === "in" ? await liveLine(follow.path, follow.id, player.id).catch(() => null) : null;
  if (now && now.state === "in") {
    const has = valueOf(now.stats, want.stat) ?? 0;
    const need = want.line - has;
    facts.push(`LIVE right now: ${now.detail}. He has ${yesNo ? ["points", "rebounds", "assists"].map((k) => `${valueOf(now.stats, k) ?? 0} ${k}`).join(", ") : `${has} ${statLabel(want.stat)}`}${now.minutes != null ? ` in ${now.minutes} minutes` : ""}. His team is ${now.margin === 0 ? "tied" : `${now.margin > 0 ? "up" : "down"} ${Math.abs(now.margin)}`}`);
    if (quarters.length >= 3 && now.period >= 1 && now.period <= 4) {
      const rest = quarters.map((q) => restFrom(q, now.period, now.left));
      const got = rest.filter((r) => (want.under ? r < need : want.inclusive ? r >= need : r > need)).length;
      facts.push(need <= 0 && !want.under ? `He is already at the number` : `From this point he ${want.under ? `stays under with fewer than ${need} more` : `needs ${Math.ceil(need)} more`}: he has done that in ${got} of ${rest.length} past games from the same point, and averages ${Math.round((rest.reduce((a, b) => a + b, 0) / rest.length) * 10) / 10} from here`);
    }
  }
  // The same line as a card, as Fam shows its own picks: tonight's matchup and the market against Fam's number.
  const card = (await reviewLines([want], { tz: await tzOf(userId) }).catch(() => null))?.legs[0] ?? null;
  // First, so it is still there when the conversation is cut short to send back.
  if (card) facts.unshift(legFact(card, 0));
  const base = { game: title, live: false, chance: null, read: "no price" as const, facts, ...(card ? { legs: [card] } : {}) };
  const said = propLabel(want);
  const last10 = log.slice(0, 10);
  const did = (v: number) => (want.under ? v < want.line : want.inclusive ? v >= want.line : v > want.line);
  const plainAnswer = [
    card ? `${player.name}: ${card.why[0].replace(/^Had /, "had ").replace(/^Got /, "got ")}` : `${player.name} ${yesNo ? "had" : "got"} ${said} in ${last10.filter((g) => did(g.value)).length} of his last ${last10.length} games and ${log.filter((g) => did(g.value)).length} of ${log.length} this season.`,
    card?.market != null ? `The market has it at ${pct(card.market)}${card.chance !== card.market ? ` and Fam at ${pct(card.chance)}` : ""}${card.chance >= 0.6 ? ", so it is more likely than not, but far from certain." : card.chance >= 0.5 ? ", close to a coin flip with a slight lean yes." : ", so it misses more often than it hits."}` : "There is no market price for it, and how often it has happened is not the same as a fair chance.",
    card ? "The card below has the matchup and who is out." : "",
  ]
    .filter(Boolean)
    .join(" ");
  const r = await aiJsonOutcome({
    kind: "advisor",
    instructions: `${INSTRUCTIONS}\n- This QUESTION is about one player's number. The FACTS are that player's game log. Say how often it has hit lately and this season, what the last few games looked like, the home or road split that applies to the next game, and the minutes if they matter. When a fact starts with LIVE, the game is on: lead with where he stands now, what he still needs, how often he has got that from this point, and whether he usually does more in the first or second half. Mention a teammate who is out, what the defence gives up, and how similar players did against this team when those facts are there. When exchange prices are in the facts, set the nearest one against how often it has hit and say whether the price looks short, fair or generous; still leave \"chance\" null. Then say plainly whether you would lean yes or no and how strong that is. Set "chance" and "lean" to null and "read" to "no price": there is no posted price here, and a hit rate is not a fair chance.`,
    input: `FACTS:\n${facts.map((f) => `- ${f}`).join("\n")}\n\nQUESTION: ${question}`,
    schemaName: "advice",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    noCache: true,
    model: advisorModel(),
    deadline: Date.now() + 20_000,
    maxOutputTokens: 4000,
    userId,
  });
  // The same guard as everywhere: writing that quotes a record the facts do not hold is dropped.
  if (r.ok && !inventedRecords(r.value.answer, facts).length) return { ...base, answer: r.value.answer.replace(DASH, ", ").trim(), source: "ai" };
  return { ...base, answer: plainAnswer, source: "facts" };
}

/**
 * The same players at lines the market makes more likely than not: for each leg, the highest posted
 * line the market has at 55% or better. Worked out here so the numbers in a suggestion are exact.
 */
function saferVersion(legs: ParlayLeg[]): string[] {
  const picks = legs.map((l) => {
    const ok = l.ladder.filter((r) => r.chance >= 0.55);
    return ok.length ? { l, r: ok[ok.length - 1] } : null;
  });
  if (legs.length < 2 || picks.some((p) => !p)) return [];
  const all = picks as { l: ParlayLeg; r: ParlayLeg["ladder"][number] }[];
  // Nothing to suggest when every leg is already at that line.
  if (all.every(({ l, r }) => l.chance != null && Math.abs(l.chance - r.chance) < 0.005)) return [];
  const chance = all.reduce((p, { r }) => p * r.chance, 1);
  return [`A safer version with the same players, each at the highest line the market has at 55% or better: ${all.map(({ l, r }) => `${l.name} ${r.line}+ ${statLabel(l.stat as StatKey)} (${Math.round(r.chance * 100)}%)`).join(", ")}. Together about ${(chance * 100).toFixed(0)}%, a fair price of ${oddsOf(chance)}`];
}

/** A chance as American odds, with a real minus. */
const oddsOf = (p: number) => (p >= 0.5 ? `\u2212${Math.round((p / (1 - p)) * 100)}` : `+${Math.round(((1 - p) / p) * 100)}`);

/**
 * "I got Dame 20 plus points, Scottie Barnes 22 plus points and Luka 40 plus points, what do you
 * think", "the parlay I placed is…": lines the asker already picked. Each leg is looked at the way
 * Fam looks at its own picks (tonight's opponent and what it gives up to his position, his form, who
 * is out, the market against Fam) and shown as a card; the write-up gives the overall read. Nothing is
 * swapped for a parlay of the app's own. A name that matches no one is asked about, with the likeliest players.
 */
async function propParlayAdvice(question: string, userId?: string | null, given?: PropAsk[], note?: string): Promise<Advice | null> {
  const wanted = given ?? propLegs(question);
  if (wanted.length < (given ? 1 : 2)) return null;
  const tz = await tzOf(userId);
  const rev = await reviewLines(wanted.slice(0, 8), { tz });
  const n = wanted.length;
  const title = n === 1 && rev.legs.length === 1 ? rev.legs[0].title : `${n}-leg player parlay`;
  const missingSaid = rev.missing.map((m) => `I could not tell who "${m.said}" is (${m.label})${m.options.length ? `. In those games, ${andList(m.options)} ${m.options.length > 1 ? "have" : "has"} that line posted: which one did you mean?` : ". Say the name again?"}`);
  if (!rev.legs.length) return { game: title, live: false, answer: `${missingSaid.join("\n\n") || "I could not find those players."}\n\nI have every NBA and NFL game this season, so a full name usually does it.`, chance: null, read: null, facts: rev.facts, source: "facts" };
  const legs = rev.legs;
  const fam = legs.reduce((p, l) => p * l.chance, 1);
  const market = legs.every((l) => l.market != null) ? legs.reduce((p, l) => p * (l.market as number), 1) : null;
  const known = rev.looked;
  const weakest = [...legs].sort((a, b) => a.chance - b.chance)[0];
  const strongest = [...legs].sort((a, b) => b.chance - a.chance)[0];
  const both = (x: number) => (x * 100).toFixed(x < 0.1 ? 1 : 0);
  const facts = [
    ...(note ? [note] : []),
    ...rev.facts,
    ...known.filter((l) => l.ladder.length > 1).map((l) => `Other lines for ${l.name} ${statLabel(l.stat as StatKey)}: ${l.ladder.map((r) => `${r.line}+ is ${Math.round(r.chance * 100)}% at the market and he got there in ${r.hit} of his last ${r.of}`).join("; ")}`),
    ...saferVersion(known),
    ...(legs.length > 1 ? [`All ${legs.length} legs found together: about ${both(fam)}% by Fam's numbers${market != null ? `, ${both(market)}% by the market's, a fair price of ${oddsOf(market)}` : ""}`] : []),
    ...(new Set(legs.map((l) => l.game.split(" · ")[0].split(" ")[0])).size < legs.length ? ["Two legs are on the same team: they are not independent, and a book prices that in"] : []),
    "Multiplying the legs assumes they do not affect each other. A parlay pays more because it loses more: every leg has to land",
  ];
  const plainAnswer = [
    legs.length > 1
      ? `${legs.length === n ? `All ${n}` : `The ${legs.length} I found`} together: about ${both(fam)}% by my numbers${market != null ? `, ${both(market)}% by the market's (a fair price of ${oddsOf(market)})` : ""}. Every leg has to land.`
      : `${legs[0].title}: about ${pct(legs[0].chance)} by my numbers${legs[0].market != null ? `, ${pct(legs[0].market)} by the market's` : ""}.`,
    legs.length > 1 ? `Strongest: ${strongest.title} (${pct(strongest.chance)}). Weakest: ${weakest.title} (${pct(weakest.chance)}), the leg most likely to sink it.` : "",
    ...missingSaid,
  ]
    .filter(Boolean)
    .join("\n\n");
  const base = { game: title, live: false, chance: legs.length > 1 ? fam : null, read: null, facts, legs };
  const r = await aiJsonOutcome({
    kind: "advisor",
    instructions: `${INSTRUCTIONS}\n- The asker named these player lines themselves (a slip they placed or are thinking about). Each leg is shown to them as a card with its reasons: his record, what tonight's opponent gives up to his position, who is out, and the market's chance against Fam's. So do not go through every leg again. Write 3 to 5 short sentences: the overall read, the strongest leg and the weakest one with the reason from the numbers (the matchup if it is what stands out), and what all of them together come to by Fam's numbers and by the market's. If they ask whether to place it, say plainly how you see it. If a name was not found (NOT FOUND in the FACTS), say so and ask which player they meant, naming the options from the FACTS. Never comment on how names were spelled. Never swap in different bets. Under 110 words. Set "chance", "lean" and "read" to null.`,
    input: `FACTS:\n${facts.map((f) => `- ${f}`).join("\n")}${rev.missing.length ? `\n- NOT FOUND: ${missingSaid.join(" ")}` : ""}\n\nQUESTION: ${question}`,
    schemaName: "advice",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    noCache: true,
    model: advisorModel(),
    deadline: Date.now() + 20_000,
    maxOutputTokens: 3000,
    userId,
  });
  if (r.ok && !inventedRecords(r.value.answer, facts).length) return { ...base, answer: r.value.answer.replace(/\\n|<br\s*\/?>/g, "\n").replace(DASH, ", ").trim(), source: "ai" };
  return { ...base, answer: plainAnswer, source: "facts" };
}

const WHAT_IS_A_PROP = /\b(?:what(?:'s| is| are)|whats) (?:a |an )?(?:player )?props?(?: bets?)?\s*\??$|\bhow do(?:es)? (?:a |an )?(?:player )?props? (?:bets? )?work\b|\bwhat do(?:es)? (?:a |an )?(?:player )?props? mean\b/i;
const PROP_EXPLAINED = "A player prop is a bet on one player's number instead of who wins: Dame to score 20 or more, Jokic over 11.5 rebounds, Mahomes over 250 passing yards. It pays on that stat alone, whatever the final score. Ask me for some (\"give me 3 NBA props\"), or name a player and a number and I will tell you how often it has hit and what the market makes of it.";
const LEAGUE_SAID: Record<string, string> = { nba: "NBA", nfl: "NFL" };
/**
 * "Give me 4 NBA player props to bet on": no player named, so the app picks from the next slate's
 * priced lines, and says how often each has hit and what the market makes of it.
 */
/** The asker's time zone, so "the 7 o'clock games" is read on their clock. Null (Eastern) when unknown. */
async function tzOf(userId?: string | null): Promise<string | null> {
  if (!userId) return null;
  const tz = (await prisma.user.findUnique({ where: { id: userId }, select: { tz: true } }).catch(() => null))?.tz ?? null;
  try {
    return tz ? (new Intl.DateTimeFormat("en-US", { timeZone: tz }), tz) : null;
  } catch {
    return null;
  }
}
const startTime = (iso: string, tz: string | null) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Intl.DateTimeFormat("en-US", { timeZone: tz ?? "America/New_York", hour: "numeric", minute: "2-digit" }).format(new Date(t)) : "";
};

/**
 * A plain fact about a player: what team he is on, his position, when he plays next, whether he is
 * on the injury report. "What team is pj washington on", "who does AG play for", "is Jokic playing
 * tonight", "when do the… does Luka play next". Null when it is not that, or no player is found.
 */
const FACT_ASKS: [RegExp, "team" | "next" | "injury" | "position"][] = [
  [/\b(?:what|which) team (?:is|does|did|'s) (.+?) (?:on|play(?:s|ing)? for|with|in)\b/i, "team"],
  [/\bwho (?:does|is|do) (.+?) (?:play(?:s|ing)? for|with)\b/i, "team"],
  [/\bwhere (?:does|is) (.+?) play(?:ing)?\b(?! (?:tonight|today|next))/i, "team"],
  [/\b(?:what|which) team (?:is|was) (.+?)\??$/i, "team"],
  [/\bwhat(?:'s| is) (.+?)'s (team)\b/i, "team"],
  [/\bwhen (?:does|is|do|will) (.+?) play(?:ing)?\b/i, "next"],
  [/\bwho (?:does|is) (.+?) play(?:ing)? (?:next|tonight|today|tomorrow)\b/i, "next"],
  [/\bis (.+?) (?:playing|out|injured|hurt|active|suiting up|available|questionable|probable|doubtful|healthy|on the injury report)\b/i, "injury"],
  [/\bwhat(?:'s| is) (.+?)'s (?:injury|status)\b|\bhow is (.+?)'s (?:injury|ankle|knee|hamstring|back|foot)\b/i, "injury"],
  [/\bwhat position (?:does|is) (.+?)(?: play)?\??$|\bwhat(?:'s| is) (.+?)'s position\b/i, "position"],
];
/** What the feed's position codes mean, said plainly. */
const POSITION_WORDS: Record<string, string> = { PG: "point guard", SG: "shooting guard", SF: "small forward", PF: "power forward", G: "guard", F: "forward", C: "center", "G-F": "guard-forward", "F-C": "forward-center", "F-G": "forward-guard", "C-F": "center-forward", QB: "quarterback", RB: "running back", WR: "wide receiver", TE: "tight end", K: "kicker", P: "punter", LW: "left wing", RW: "right wing", D: "defenseman" };
export function factAsk(question: string): { name: string; fact: "team" | "next" | "injury" | "position" } | null {
  for (const [re, fact] of FACT_ASKS) {
    const m = re.exec(question.trim());
    const name = m?.slice(1).find((x) => x && x !== "team")?.replace(/^(?:the|a|an)\s+/i, "").replace(/\b(?:tonight|today|tomorrow|now|right now|next|still|even|currently)\b/gi, "").replace(/[?.!]+$/, "").trim();
    if (name && name.length >= 2 && name.split(/\s+/).length <= 4 && !/\b(?:he|she|they|it|that|this|team|game|line|prop|parlay)\b/i.test(name)) return { name, fact };
  }
  return null;
}
async function playerFactAdvice(question: string, ask: { name: string; fact: "team" | "next" | "injury" | "position" }, userId?: string | null): Promise<Advice | null> {
  const player = await resolvePlayer(ask.name).catch(() => null);
  if (!player?.team) return null;
  const tz = await tzOf(userId);
  const [match, hurt] = await Promise.all([nextGameFor(player.team).catch(() => null), injuriesOf(player.league).catch(() => [])]);
  const injury = hurt.find((i) => nameKey(i.name) === nameKey(player.name)) ?? null;
  const g = match?.game ?? null;
  const home = g ? g.home.name === player.team : false;
  const other = g ? (home ? g.away : g.home) : null;
  const when = g && Date.parse(g.start) > Date.now() - 86_400_000 ? `${new Intl.DateTimeFormat("en-US", { timeZone: tz ?? "America/New_York", weekday: "long", hour: "numeric", minute: "2-digit" }).format(new Date(g.start))}${tz && tz !== "America/New_York" ? " your time" : " Eastern"}` : "";
  const pos = POSITION_WORDS[player.position?.toUpperCase() ?? ""] ?? player.position?.toLowerCase() ?? "";
  const today = g ? new Intl.DateTimeFormat("en-CA", { timeZone: tz ?? "America/New_York" }).format(new Date(g.start)) === new Intl.DateTimeFormat("en-CA", { timeZone: tz ?? "America/New_York" }).format(new Date()) : false;
  const lines = [
    `${player.name} plays for the ${player.team}${pos ? `, ${/^[aeiou]/.test(pos) ? "an" : "a"} ${pos}` : ""}.`,
    g && other ? (g.state === "in" ? `They are playing ${home ? "the" : "at"} ${other.name} right now.` : `Next game: ${home ? "home against" : "at"} the ${other.name}${when ? `, ${when}` : ""}.`) : "I do not see a game for them in the next few days.",
    injury
      ? `${player.name} is listed ${injury.status.toLowerCase()} on the injury report${injury.note ? `: ${injury.note}` : "."}`
      : `${player.name} is not on the injury report${today && g?.state === "pre" ? ", so he is expected to play tonight" : ""}.`,
  ];
  // The fact asked for first, the rest after it.
  const order = ask.fact === "injury" ? [2, 0, 1] : ask.fact === "next" ? [1, 0, 2] : [0, 1, 2];
  return { game: player.name, live: g?.state === "in", answer: order.map((k) => lines[k]).join(" "), chance: null, read: null, facts: lines, source: "facts" };
}

async function propPicksAdvice(question: string, want: PicksAsk, history: Turn[], userId?: string | null, scope: SlateScope | null = scopeSaid(question)): Promise<Advice> {
  // "Give me different ones": not the players already suggested in this conversation.
  const skip = want.fresh ? history.filter((t) => /player props|parlay/.test(t.game ?? "")).flatMap((t) => [...legsFromFacts(t.facts).filter((l) => l.kind === "prop").map((l) => playerOfTitle(l.title)), ...t.facts.map((f) => (/^Leg \d/.test(f) ? "" : (/^([^(:]{3,40}) \(/.exec(f)?.[1] ?? "")))].filter(Boolean)) : [];
  const elsewhere = /\b(wnba|nhl|hockey|mlb|baseball|soccer|premier league|champions league|mls|college|ncaa[a-z]?|cfb|cbb|ufc|mma|tennis|golf)\b/i.exec(question);
  if (elsewhere && !want.league) return { game: "Player props", live: false, answer: `I can only pick props myself for the NBA and NFL right now: those are the leagues where I have every game stored and a price for each line. For ${elsewhere[1].toUpperCase().length <= 4 ? elsewhere[1].toUpperCase() : elsewhere[1].toLowerCase()}, name a player and a number and I will go through the game log.`, chance: null, read: null, facts: [], source: "facts" };
  const tz = await tzOf(userId);
  const found = await propPicks({ ...want, skip, said: question, scope, tz }).catch(() => null);
  // Games asked for by time ("the 7:30 games") that have no priced lines: say what there is instead.
  if (scope && !found?.picks.length && found?.starts.length)
    return { game: "Player props", live: false, answer: `I do not have priced ${want.stat ? `${statLabel(want.stat)} ` : ""}player lines for ${scope.said}${scope.day === "next" || scope.day === "today" ? " still to start" : " yet: they usually go up the day of the game"}. The games I have lines for start ${startsSaid(found.starts, tz ?? undefined)}${tz && tz !== "America/New_York" ? " your time" : " Eastern"}. Ask for any of those.`, chance: null, read: null, facts: [], source: "facts" };
  const where = want.league ? LEAGUE_SAID[want.league] : "NBA or NFL";
  const what = want.stat ? `${statLabel(want.stat)} ` : "";
  if (!found?.picks.length && !(await seasonStored(want.league ?? "nba").catch(() => ({ complete: true }))).complete) return { game: "Player props", live: false, answer: `I am still loading this season's games, so I cannot rank props against each other yet. Give it a few minutes and ask again. In the meantime name a player and a number, like "Dame 20 plus points", and I will go through his game log.`, chance: null, read: null, facts: [], source: "facts" };
  if (!found?.picks.length) return { game: "Player props", live: false, answer: `I do not have priced ${what}player props for the next ${where} games right now, so there is nothing to pick from honestly. Prices usually show up the day of the game. Name a player and a number, like "Dame 20 plus points", and I will go through his game log either way.`, chance: null, read: null, facts: [], source: "facts" };
  const { league, about } = found;
  // One from each game reads in game order.
  const picks = scope?.perGame ? [...found.picks].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)) : found.picks;
  const stored = await seasonStored(league).catch(() => ({ complete: false }));
  const said = (p: (typeof picks)[number]) => `${p.name} ${Math.ceil(p.line)}+ ${statLabel(p.stat as StatKey)}`;
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const together = picks.reduce((x, p) => x * p.estimate, 1);
  const marketTogether = picks.reduce((x, p) => x * p.chance, 1);
  const short = picks.length < want.count && !about.length;
  const { tuned } = await currentWeights();
  const out = new Set(picks.flatMap((p) => p.without.map((w) => `${w.name} (${w.status})`)));
  const facts = [
    ...(scope ? [`Asked for ${scope.said}${scope.perGame ? ", one pick from each game" : ""}${found.games > 1 ? `: ${found.games} games there have priced player lines` : ""}${scope.perGame && picks.length < found.games ? `, and ${picks.length} of them had a line that fits` : ""}`] : []),
    ...(skip.length && !about.length ? [`These ${picks.length} are new players, different from the ones given earlier in this conversation`] : []),
    // Each pick as its card says it, so a later turn can read it back ("swap the first one", "parlay those").
    ...picks.map((p, k) => legFact(propLeg(p, LEAGUE_SAID[found.league] ?? found.league.toUpperCase(), tz), k)),
    ...(short ? [`Only ${picks.length} priced ${what}lines fit right now, not the ${want.count} asked for`] : []),
    ...(picks.length > 1 ? [`All ${picks.length} together as one parlay: about ${(together * 100).toFixed(together < 0.1 ? 1 : 0)}% by Fam's chances, ${(marketTogether * 100).toFixed(marketTogether < 0.1 ? 1 : 0)}% by the market's, a fair price of ${oddsOf(marketTogether)}`] : []),
    ...(new Set(picks.map((p) => p.name)).size < picks.length ? ["These are lines on the same player, so they rise and fall together: a big night hits them all and a quiet one misses them all"] : new Set(picks.map((p) => p.team)).size < picks.length ? ["Two of these are on the same team: they are not independent, and a book prices that in"] : []),
    `Checked the injury report just now: anyone listed out or doubtful was left out${want.style === "safer" ? ", and so was anyone questionable" : ""}${out.size ? `. Out for these players' teams: ${[...out].slice(0, 6).join(", ")}` : ""}`,
    `How these were chosen: Fam's own chance starts from the market's and moves for his last ten and his season, the opponent against his position, teammates who are out, and his own injury status. ${tuned && tuned.n >= 80 ? `Those weights were last refitted on ${tuned.n} graded lines, where Fam's chances scored ${tuned.loss.toFixed(3)} against the market's ${tuned.marketLoss.toFixed(3)} (lower is better)` : "It is still early: the weights are the starting ones until enough lines have been graded"}. No pick is a sure thing; a parlay multiplies the misses`,
  ];
  // Written down so it can be graded tomorrow and counted in Fam's record.
  await logCalls(prisma, picks.map((p) => asCall("fam", p)));
  const title = about.length ? `${about.join(", ")} player props` : `${picks.length} ${LEAGUE_SAID[league] ?? league.toUpperCase()} player props`;
  // Each pick is shown as a card with all its reasons; the words around them are the overall take.
  const cards = picks.map((p) => propLeg(p, LEAGUE_SAID[league] ?? league.toUpperCase(), tz));
  const base = { game: title, live: false, chance: want.parlay && picks.length > 1 ? together : null, read: null, facts, legs: cards };
  const best = [...picks].sort((a, b) => b.estimate - a.estimate)[0];
  const shaky = [...picks].sort((a, b) => a.estimate - b.estimate)[0];
  const plainAnswer = [
    scope?.perGame
      ? `One from each of ${scope.said === "each game" ? "the next games" : scope.said}${picks.length < found.games ? ` (${found.games - picks.length} of the ${found.games} had no line that fits)` : ""}.`
      : scope
        ? `${picks.length === 1 ? "My pick" : `My ${picks.length} picks`} from ${scope.said}.`
        : short
          ? `I only have ${picks.length} that ${picks.length === 1 ? "fits" : "fit"} right now.`
          : skip.length && !about.length
            ? picks.length === 1
              ? "A different player."
              : `${picks.length} different players.`
            : `${picks.length === 1 ? "My pick" : `My ${picks.length} picks`} from the next games.`,
    picks.length > 1 ? `I like ${said(best)} most (${pct(best.estimate)} by my numbers). ${said(shaky)} is the shakiest at ${pct(shaky.estimate)}.` : "",
    want.parlay && picks.length > 1 ? `All ${picks.length} together: about ${(together * 100).toFixed(together < 0.1 ? 1 : 0)}% by my numbers, ${(marketTogether * 100).toFixed(marketTogether < 0.1 ? 1 : 0)}% by the market's. One miss and the parlay loses.` : "",
    "I checked the injury report first. Each card has the reasons; ask about any one and I will go deeper.",
  ]
    .filter(Boolean)
    .join("\n\n");
  const r = await aiJsonOutcome({
    kind: "advisor",
    instructions: `${INSTRUCTIONS}\n- The asker wants player props suggested and named no player. The FACTS are the lines the app picked.${scope ? ` They asked for ${scope.said}${scope.perGame ? ", one pick from each game" : ""}: say that in a few words.` : ""} Each pick is shown to them below your words as a card with all its reasons (his record, what the opponent gives up to his position, who is out, the market's chance against Fam's), so do NOT list the picks or repeat those numbers one by one. Write 2 to 4 short sentences:${picks.length > 1 ? " which one you like most and why (the one reason that stands out, like the matchup or a teammate out), and which is the shakiest and why." : " how much you like it and the one reason that stands out."}${want.parlay && picks.length > 1 ? " Then what all of them together come to by Fam's numbers and by the market's, and that one miss loses the parlay." : ""} Call each pick by the player's name, never "leg 1" or "the first prop". If the FACTS say fewer lines fit than were asked for, say so. Never name a player or a line that is not in the FACTS, never say which team a player is on beyond the FACTS, and do not call any of them a lock. Under 80 words. Set "chance", "lean" and "read" to null.`,
    input: `FACTS:\n${facts.map((f) => `- ${f}`).join("\n")}\n\nQUESTION: ${question}`,
    schemaName: "advice",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    noCache: true,
    model: advisorModel(),
    deadline: Date.now() + 20_000,
    maxOutputTokens: 2500,
    userId,
  });
  if (r.ok && !inventedRecords(r.value.answer, facts).length) return { ...base, answer: r.value.answer.replace(/\\n|<br\s*\/?>/g, "\n").replace(DASH, ", ").trim(), source: "ai" };
  return { ...base, answer: plainAnswer, source: "facts" };
}

const RECORD_ASK = /\b(?:(?:your|fam'?s?|ur) (?:record|track record|hit rate|results)|how (?:are|have|did|is) (?:your|ur|you|fam'?s?) (?:picks?|props?|bets?|parlays?) (?:doing|been doing|done|going|hitting)|(?:are|r) (?:you|u|ur picks|your picks) (?:even |actually |still )?(?:hitting|any good|accurate|winning|cashing)|(?:your|ur) (?:picks|props|parlays) (?:been |even )?(?:hitting|cashing)|how accurate (?:are|is) (?:you|fam|your picks))\b/i;
const LIVE_ASK = /\b(?:live (?:(?:nba|nfl|basketball|football|game) )?(?:bets?|betting|props?|lines?|plays?|parlays?|odds|picks?)|bet (?:it )?live|in[- ]game (?:bets?|props?|lines?)|(?:games?|anything) (?:going on|on) (?:right )?now|right now.{0,30}\b(?:bet|bets|props?|play|parlay)|(?:bet|bets|props?|play|parlay)\b.{0,30}right now|what(?:'s| is) live)\b/i;

/** Fam's own record on player lines, from the graded calls. */
async function recordAdvice(): Promise<Advice> {
  const r = await propReport(prisma);
  const { tuned } = await currentWeights();
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const facts = [
    r.fam.graded ? `Fam's picks graded so far: ${r.fam.won} of ${r.fam.graded} hit (${pct(r.fam.won / r.fam.graded)})${r.fam.perBet != null ? `, ${r.fam.perBet >= 0 ? "up" : "down"} ${Math.abs(Math.round(r.fam.perBet * 100))}% per bet at the market's fair price` : ""}` : "No Fam picks have been graded yet",
    ...(r.fam.open ? [`${r.fam.open} picks are waiting on their games`] : []),
    ...(r.buckets.length && r.board.graded >= 50 ? [`On ${r.board.graded} graded board lines: ${r.buckets.map((b) => `when Fam said ${pct(b.from)} to ${pct(b.to)} it hit ${pct(b.hit)} of ${b.n}`).join("; ")}`] : []),
    tuned && tuned.n >= 80 ? `Last refit on ${tuned.n} graded lines: Fam's log loss ${tuned.loss.toFixed(3)} against the market's ${tuned.marketLoss.toFixed(3)} (lower is better)` : "Fam refits its weights every morning once enough lines are graded; it is still on its starting weights",
  ];
  const answer = `${facts.join(". ")}. Every pick I make gets graded the next morning from the box score, and I retune off the results. Full breakdown is on the Record page under Player props.`;
  return { game: "Fam's record", live: false, answer, chance: null, read: null, facts, source: "facts" };
}

/** Games under way right now and the players running ahead of or behind their usual pace. */
async function liveAdvice(question: string, userId?: string | null, saidLive = true): Promise<Advice | null> {
  const leagues = /\b(nfl|football)\b/i.test(question) ? ["nfl"] : /\b(nba|basketball)\b/i.test(question) ? ["nba"] : ["nba", "nfl"];
  let games = await liveGames(leagues);
  // A team named narrows it to that game.
  const said = question.toLowerCase();
  const named = games.filter(({ game: g }) => [g.home, g.away].some((t) => [t.mascot, t.location, t.short, t.name].some((n) => n && n.length >= 3 && said.includes(n.toLowerCase()))));
  if (named.length) games = named;
  // Without "live" said, only a game being played that the question names: "should I bet the Chiefs right
  // now" before kick-off is about that game, and "what should I bet right now" is about tonight.
  else if (!saidLive) return null;
  if (!games.length) return { game: "Live", live: false, answer: `Nothing is being played in the ${leagues.map((l) => l.toUpperCase()).join(" or ")} right now. Ask me again once games tip off, or ask for props on the next games.`, chance: null, read: null, facts: [], source: "facts" };
  const facts = liveFacts(games, (s) => statLabel(s as StatKey));
  facts.push("These are reads from the live score and each player's own past games, not sure things. Fam does not place bets; check your book's live line against these numbers");
  const plainAnswer = `${livePlain(games, (s) => statLabel(s as StatKey))}\n\nLive lines move every possession, so check the price in your app first. These are reads, not sure things.`;
  const r = await aiJsonOutcome({
    kind: "advisor",
    instructions: `${INSTRUCTIONS}\n- The asker wants live bets on games being played right now. The FACTS are each live game (score, clock, live win chance) and the players with the clearest read: what they have, where they usually finish from this point, and where the exchange has a live line, how often they have got past it from here. Go game by game, starting each with the score and the clock. Point out the one or two spots where how often he gets there from here is well above the live price, and any where it is well below (stay away). Say that live lines move every possession, so check the price in their app before betting. Never add a player or number not in the FACTS. Set "chance", "lean" and "read" to null.`,
    input: `FACTS:\n${facts.map((f) => `- ${f}`).join("\n")}\n\nQUESTION: ${question}`,
    schemaName: "advice",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    noCache: true,
    model: advisorModel(),
    deadline: Date.now() + 20_000,
    maxOutputTokens: 3000,
    userId,
  });
  const base = { game: games.length === 1 ? `${games[0].game.away.short} at ${games[0].game.home.short}, live` : "Live now", live: true, chance: null, read: null, facts };
  if (r.ok && !inventedRecords(r.value.answer, facts).length) return { ...base, answer: r.value.answer.replace(/\\n|<br\s*\/?>/g, "\n").replace(DASH, ", ").trim(), source: "ai" };
  return { ...base, answer: plainAnswer, source: "facts" };
}

/** Words that point back at what was just said rather than asking something new. */
const FOLLOW_UP = /\b(you said|you say|u said|you mean|wdym|what do you mean|what does (?:that|this|it) mean|whats that mean|meaning|explain|elaborate|break (?:it|that|this) down|tell me more|more (?:info|detail|details)|go deeper|how come|why(?: is| do| did| would| not|s)?\b|so should i|should i (?:still|drop|swap|keep|take it|bet it)|which (?:one|leg)|that leg|weak link|what if i|instead|then what|and (?:what|how) about|is that (?:good|bad)|how did you get|where (?:did|does) that come from)\b/i;
const DROP = /\b(drop|remove|without|take out|take off|lose|cut|ditch|get rid of|minus)\b/i;

/** Whether a message names this leg's player, by any word of the name or a nickname for it. */
function mentions(question: string, leg: PropAsk): boolean {
  const words = question.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 3);
  const named = [...new Set(words.flatMap((w) => [w, ...(fullName(w) !== w ? fullName(w).toLowerCase().split(" ") : [])]))];
  return fullName(leg.name).toLowerCase().replace(/[^a-z ]/g, "").split(" ").some((n) => n.length >= 3 && named.some((w) => w === n || (n.length >= 5 && w.length >= 5 && (n.startsWith(w.slice(0, 4)) || w.startsWith(n.slice(0, 4))))));
}

/** The prior legs with one taken out, when the follow-up asks for that ("what if I drop Wemby"). */
function withoutLeg(question: string, legs: PropAsk[]): PropAsk[] | null {
  if (!DROP.test(question) || legs.length < 2) return null;
  const out = legs.filter((l) => !mentions(question, l));
  return out.length && out.length < legs.length ? out : null;
}

/** The player lines a turn was about: the ones the asker named, or the ones Fam picked for them. */
function legsOf(t: Turn): PropAsk[] {
  const written = legsFromFacts(t.facts).filter((l) => l.kind === "prop").map((l) => propLegs(l.title)[0]).filter((a): a is PropAsk => !!a);
  if (written.length) return written;
  const said = propLegs(t.q);
  if (said.length >= 2 || !/player props/.test(t.game ?? "")) return said;
  return propLegs(t.facts.map((f) => /^(.{3,40}?) \([A-Z]{2,4}(?:, [^)]*)?\) (\d+\+ [a-z+ ]+):/.exec(f)).filter((m): m is RegExpExecArray => !!m).map((m) => `${m[1]} ${m[2]}`).join(", "));
}

/**
 * A question about the answer just given ("you said Wemby hit 0 of 5, what do you mean"): answered
 * from that answer's own facts, in plain words, instead of being read as a new question about a game.
 */
async function followUp(question: string, history: Turn[], userId?: string | null): Promise<Advice> {
  // The answer being asked about is the latest one that had numbers behind it.
  const prior = [...history].reverse().find((t) => t.facts.length) ?? history[history.length - 1];
  // "What if I drop Wemby": the parlay from earlier in the conversation again without that leg, worked
  // out afresh. Legs dropped in earlier follow-ups stay dropped.
  const from = history.map((t) => legsOf(t).length >= 2).lastIndexOf(true);
  if (from >= 0) {
    let legs = legsOf(history[from]);
    for (const t of history.slice(from + 1)) legs = withoutLeg(t.q, legs) ?? legs;
    const fewer = withoutLeg(question, legs);
    if (fewer) {
      const gone = legs.filter((l) => !fewer.includes(l)).map((l) => fullName(l.name));
      const again = await propParlayAdvice(`I took ${gone.join(" and ")} out of my parlay. What does it look like with just these legs?`, userId, fewer).catch(() => null);
      if (again) return again;
    }
  }
  // What the follow-up needs beyond the earlier answer: the parlay as it now stands with its other
  // lines, and the matchup for any player it names (or, asked about a matchup in general, the weakest leg).
  const legsNow = from >= 0 ? history.slice(from + 1).reduce((legs, t) => withoutLeg(t.q, legs) ?? legs, legsOf(history[from])) : [];
  const more: string[] = [];
  if (legsNow.length) {
    const named = legsNow.filter((l) => mentions(question, l));
    const wantsMatchup = /\b(against|versus|vs|matchup|defen[cs]e|other (?:centers?|guards?|forwards?|players?|bigs?|wings?)|similar|comparable|playing the|plays? the)\b/i.test(question);
    const wantsParlay = /\b(what should|should (?:the|my) parlay|better|fix|improve|safer|suggest|rebuild|change|swap|lower|what would you)\b/i.test(question);
    const looked = await propParlay(legsNow).catch(() => []);
    if (wantsParlay || !named.length) {
      more.push(...looked.filter((l) => l.of).map((l) => `${l.name} ${l.label}: got there in ${l.hit} of his last ${l.of}${l.chance != null ? `, market ${Math.round(l.chance * 100)}%` : ""}`));
      more.push(...looked.filter((l) => l.ladder.length > 1).map((l) => `Other lines for ${l.name} ${statLabel(l.stat as StatKey)}: ${l.ladder.map((r) => `${r.line}+ is ${Math.round(r.chance * 100)}% at the market and he got there in ${r.hit} of his last ${r.of}`).join("; ")}`));
      more.push(...saferVersion(looked.filter((l) => l.of)));
    }
    const about = named.length ? named : wantsMatchup ? legsNow.filter((l) => looked.find((x) => x.said === l.name)?.of).sort((a, b) => (looked.find((x) => x.said === a.name)?.chance ?? 1) - (looked.find((x) => x.said === b.name)?.chance ?? 1)).slice(0, 1) : [];
    for (const l of about.slice(0, 2)) more.push(...(await matchupFacts(fullName(l.name), l.stat, statLabel(l.stat)).catch(() => [])));
  }
  const facts = [...new Set([...more, ...prior.facts])].slice(0, 30);
  const base = { game: prior.game, live: false, chance: null, read: null, facts };
  // Without the model, only what can be answered for sure: what a count means when that is the
  // question, the numbers behind the last answer when those are asked for, and otherwise an honest
  // "I did not follow" with what can be asked, never an answer to some other question.
  const asksMeaning = /\b(mean|means|meaning|stand for)\b|\b\d+ (?:of|out of) \d+\b|\bwhat(?:'s| is| are) (?:that|this|those) (?:number|count)s?\b/i.test(question);
  const asksWhy = /\b(why|how come|based on|where (?:does|did)|explain|reason|numbers? behind|show me)\b/i.test(question);
  const plainAnswer = !facts.length
    ? "I do not have more behind that answer than what I said. Ask me about one player or one game and I will pull the numbers."
    : asksMeaning
      ? `A count like "8 of 10" means that in his last 10 games he reached that number in 8 of them. Behind my last answer:\n\n${facts.slice(0, 4).map((f) => `- ${f}`).join("\n")}`
      : asksWhy
        ? `Here is what my last answer was built from:\n\n${facts.slice(0, 5).map((f) => `- ${f}`).join("\n")}`
        : `I did not follow what you want from my last answer. You can ask why I picked one of them, ask for different players, or ask for picks in certain games, like "a prop from each of the 7:30 games" or "the late games".`;
  const r = await aiJsonOutcome({
    kind: "advisor",
    instructions: `${INSTRUCTIONS}\n- This QUESTION is a follow-up in a conversation. You are given your EARLIER ANSWER and the FACTS it was built from. Answer what they are asking about that answer, plainly, as if explaining to a friend who is new to betting. If they ask what a number means, spell it out with the actual games from the FACTS: "0 of 5" means that in his last 5 games he got to that number zero times, and name the numbers he did get when the FACTS list them. If the sample is small, say that is why it looks extreme. If they ask how others have done against a team, use the similar-players and defence FACTS with the actual names and numbers. If they ask what the parlay should be, propose one concrete version from the other lines or the safer version in the FACTS, naming each line, its market chance and what they come to together; never invent a line or a price that is not there. If the FACTS do not hold what they ask, say what you do not have rather than guessing. Do not repeat the whole earlier answer. Set "chance", "lean" and "read" to null.`,
    input: `EARLIER QUESTION: ${prior.q}\n\nEARLIER ANSWER: ${prior.answer}\n\nFACTS:\n${facts.map((f) => `- ${f}`).join("\n")}\n\nQUESTION: ${question}`,
    schemaName: "advice",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    noCache: true,
    model: advisorModel(),
    deadline: Date.now() + 20_000,
    maxOutputTokens: 4000,
    userId,
  });
  if (r.ok && !inventedRecords(r.value.answer, [...facts, prior.answer]).length) return { ...base, answer: r.value.answer.replace(DASH, ", ").trim(), source: "ai" };
  return { ...base, answer: plainAnswer, source: "facts" };
}

/** The parlay builder's leagues named in a question ("nba and nhl parlay"); none named means tonight's big three. */
const PARLAY_WORDS: [RegExp, ParlayLeague][] = [
  [/\b(college football|cfb|ncaaf)\b/, "ncaaf"],
  [/\b(college basketball|college hoops|cbb|ncaab)\b/, "ncaab"],
  [/\bnfl\b|(?<!college )\bfootball\b/, "nfl"],
  [/\bnba\b|(?<!college )\bbasketball\b/, "nba"],
  [/\b(nhl|hockey)\b/, "nhl"],
  [/\b(mlb|baseball)\b/, "mlb"],
  [/\b(epl|premier league|soccer)\b/, "epl"],
];
/** The leagues a message names ("nfl only", "football and hockey"), in the parlay builder's keys. */
export const leaguesSaid = (text: string): ParlayLeague[] => PARLAY_WORDS.filter(([re]) => re.test(text.toLowerCase())).map(([, k]) => k);
/** A league's name on a leg ("NFL") read back as its key. */
const leagueOfLeg = (l: { league: string }) => LEAGUE_KEY[l.league] ?? (l.league.toLowerCase() as ParlayLeague);

/**
 * A parlay asked for in words: the same builder as the Lines tab, for the leagues named (or tonight's
 * NBA, NFL and NHL), game lines unless props are asked for too, and every leg with why it is there.
 */
async function parlayAdvice(question: string, mine: Set<string> | null = null, userId?: string | null, history: Turn[] = []): Promise<Advice | null> {
  const want = parlayAsk(withoutTimes(question));
  if (!want) return null;
  const t = question.toLowerCase();
  const leagues = PARLAY_WORDS.filter(([re]) => re.test(t)).map(([, k]) => k);
  // "With stats to back it up": player lines, whose reasons are the player's numbers; game lines only have prices.
  const kind = /\bprops?\b|\bplayers?\b|\bstats?\b|\bstatistics\b|\bback (?:it |that |them )?up\b|\bnumbers\b/.test(t) ? (/\b(game lines?|spreads?|moneylines?|totals?|mix|both)\b/.test(t) ? "both" : "props") : "games";
  const avoid = shownParlayLegs(question, history);
  // "A parlay from the 7 o'clock games", "a leg from each game": only those games, and with "each", one leg from every one.
  const scope = scopeSaid(question);
  const tz = await tzOf(userId);
  const built = await buildParlay(cleanRequest({ leagues: leagues.length ? leagues : ["nba", "nfl", "nhl"], kind, legs: scope?.perGame ? 6 : want.legs, style: want.style, avoid }), { books: mine, region: userId ? await regionOf(userId).catch(() => null) : null, log: true, scope, tz, markets: marketsSaid(question), side: sideSaid(question) });
  if (!built.legs.length)
    return {
      game: "Parlay",
      live: false,
      answer: scope && built.starts.length ? `Nothing fits that in ${scope.said}. The games I have prices for start ${startsSaid(built.starts, tz ?? undefined)}${tz && tz !== "America/New_York" ? " your time" : " Eastern"}.` : built.notes.join(" ") || "Nothing fits that right now. Try another league or fewer legs.",
      chance: null,
      read: null,
      facts: [],
      source: "facts",
    };
  const from = scope ? (scope.perGame ? ` one from each of ${scope.said === "each game" ? "the next games" : scope.said}` : ` from ${scope.said}`) : leagues.length ? "" : " from the next NBA, NFL and NHL games";
  const intro = `${built.legs.length} legs${from}, ${want.style === "safer" ? "on the safer side" : want.style === "longshot" ? "as a longshot" : "balanced"}. Ask me to swap or drop any of them.`;
  const out = parlayText(built.legs, intro, scope?.perGame ? built.notes.filter((n) => !/^Only \d+ legs? fits?/.test(n)) : built.notes);
  return { game: `${built.legs.length}-leg parlay`, live: false, answer: out.brief, chance: out.chance, read: null, facts: out.facts, source: "facts", legs: built.legs };
}

/** Words that change a parlay just asked for: "no, only today", "make it a mix", "5 legs", "safer". */
const CHANGES_ORDER = /\b(?:only|instead|mix|mixed|both|game lines?|props?|today|tonight|tomorrow|legs?|safer|safe|riskier|risky|longshot|parlay|more|fewer|less|add)\b/i;
/**
 * A change to the parlay asked for just before, when the reading did not carry the order over: the
 * earlier request read again, with what this message changes laid on top.
 */
async function orderChanged(typed: string, history: Turn[], userId?: string | null): Promise<ParlayOrder | null> {
  const k = history.findLastIndex((t) => /-leg (?:player )?parlay$|^Parlay$|player props$/.test(t.game ?? ""));
  if (k < 0 || k < history.length - 2) return null;
  if (!CHANGES_ORDER.test(typed) && !leaguesSaid(typed).length) return null;
  if (/^\s*(?:why|how come|what does|what do|explain|how sure|how likely)\b/i.test(typed)) return null;
  // A question of its own is not a change to the parlay: the price gaps, a player ruled out (handled as
  // an edit), or a game named by team ("props for the Celtics game") is answered for what it says.
  if (EDGE_ASK.test(typed) || RULED_OUT.test(typed) || scopeSaid(typed)?.teams?.length) return null;
  // "Is Detroit at Orlando tonight a good bet", "who wins": a question about one game, not the parlay.
  if (/\b(?:good bet|worth (?:a |the )?bet|worth it|who wins|who'?s winning|who should i take|how do(?:es)? .{3,40} look)\b/i.test(typed)) return null;
  // The order is the request that built the parlay, not a later edit ("drop the last leg") that kept its title.
  let j = k;
  const isEdit = (q: string) => !parlayAsk(withoutTimes(q)) || /\b(?:swap|drop|remove|replace|switch|change|take out|get rid of|parlay those|make it|add)\b/i.test(q) || RULED_OUT.test(q);
  while (j > 0 && isEdit(history[j].q) && /-leg (?:player )?parlay$|^Parlay$|player props$/.test(history[j - 1].game ?? "")) j--;
  const asked = history[j].q;
  const base = (await understand(asked, history.slice(0, j), userId).catch(() => null))?.order ?? orderFromWords(asked);
  if (!base) return null;
  // Their own legs from that request, read from the words too in case the reading left one out.
  for (const r of propLegs(asked)) if (!base.lines.some((l) => l.stat === r.stat && (saysName(r.name, l.player) || saysName(l.player, r.name)))) base.lines.push({ player: r.name, stat: r.stat, line: r.line, under: r.under });
  const legs = parlayAsk(withoutTimes(typed));
  return {
    leagues: leaguesSaid(typed).length ? leaguesSaid(typed) : base.leagues,
    day: /\b(?:today|tonight)\b/i.test(typed) ? "today" : /\btomorrow\b/i.test(typed) ? "tomorrow" : base.day,
    bets: MIX_BETS.test(typed) ? "both" : /\b(?:game lines?|spreads?|moneylines?|totals?)\b/i.test(typed) ? "games" : /\b(?:props?|players?)\b/i.test(typed) ? "props" : base.bets,
    total: /\b(\d|two|three|four|five|six)[\s-]*legs?\b/i.test(typed) && legs ? legs.legs : base.total,
    // "Make it safer" names no parlay, so the style is read from the words themselves.
    style: /\b(?:safe|safer|safest|less risky|lower risk)\b/i.test(typed) ? "safer" : /\b(?:risky|riskier|longshot|long shot|bigger payout)\b/i.test(typed) ? "longshot" : base.style,
    lines: base.lines,
  };
}

/** A parlay order from the words alone, for when the reading is not to hand: "an NFL parlay for today, one leg is X, three more". */
export function orderFromWords(typed: string): ParlayOrder | null {
  const legs = parlayAsk(withoutTimes(typed));
  if (!legs) return null;
  const lines = propLegs(typed);
  const more = MORE_LEGS.exec(typed);
  return {
    leagues: leaguesSaid(typed),
    day: /\b(?:today|tonight)\b/i.test(typed) ? "today" : /\btomorrow\b/i.test(typed) ? "tomorrow" : "",
    bets: MIX_BETS.test(typed) ? "both" : /\b(?:props?|players?|stats?)\b/i.test(typed) ? "props" : /\b(?:game lines?|spreads?|moneylines?|totals?)\b/i.test(typed) ? "games" : "",
    total: more ? lines.length + (NUMBER_WORD[more[1].toLowerCase()] ?? Number(more[1])) : /\b(\d|two|three|four|five|six)[\s-]*(?:legs?|legger|team|pick)/i.test(typed) ? legs.legs : 0,
    style: /\b(?:safe|safer|safest)\b/i.test(typed) ? "safer" : /\b(?:long ?shot|risky)\b/i.test(typed) ? "longshot" : "",
    lines: lines.map((r) => ({ player: r.name, stat: r.stat, line: r.line, under: r.under })),
  };
}

/** A mix of kinds of bet ("a mix of game lines and props", "mix it up"), as opposed to a mix of leagues. */
const MIX_BETS = /\bmix(?:ed)? (?:of |with )?(?:the )?(?:game lines?|(?:player )?props|both)\b|\bboth (?:game lines?|(?:player )?props)\b|\bgame lines? and (?:player )?props\b|\b(?:player )?props and game lines?\b|\bmix (?:it|them|em) up\b/i;
/** "Add X to it", "throw in X": legs put on the parlay just shown. */
const ADD_TO = /\b(?:add|throw in|toss in|tack on|include|also put|put)\b/i;
/** "N more legs": how many they want on top of the ones they named. */
const MORE_LEGS = /\b(\d|one|two|three|four|five|six)\s+(?:more|other|extra|additional)\b/i;
const NUMBER_WORD: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };

/**
 * A parlay built to the whole order, however it was said and over however many messages: the legs
 * they named first (each looked at with its numbers), then the rest from the leagues, the day and the
 * kinds of bet asked for, to the number of legs asked for. Nothing asked for is dropped: what could not
 * be met is said.
 */
export async function orderedParlay(order: ParlayOrder, typed: string, mine: Set<string> | null, userId?: string | null, history: Turn[] = []): Promise<Advice | null> {
  // The words themselves win over the reading where they are plain: a league or a day said, "N more".
  const leagues = [...new Set([...leaguesSaid(typed), ...(leaguesSaid(typed).length ? [] : order.leagues)])].filter((l): l is ParlayLeague => PARLAY_LEAGUES.some((x) => x.key === l));
  const weekday = /\b(sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?\b/i.exec(typed);
  const dow = weekday ? ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(weekday[1].slice(0, 3).toLowerCase()) : -1;
  const day: "today" | "tomorrow" | number | "" = /\b(?:today|tonight|tonite)\b/i.test(typed) ? "today" : /\btomorrow\b/i.test(typed) ? "tomorrow" : dow >= 0 ? dow : order.day;
  // Only players the person named themselves, in this message or their earlier ones: never Fam's own picks.
  const theirWords = [typed, ...history.map((t) => t.q)].join(" \n ");
  const lines = order.lines.filter((l) => saysName(theirWords, l.player)).map(asLine);
  // Their words win where they say a line outright: "daniel jones int" is 1 or more, whatever the reading made of it.
  for (const said of [...history.map((t) => t.q), typed])
    for (const r of propLegs(said)) {
      const l = lines.find((x) => x.stat === r.stat && (saysName(r.name, x.name) || saysName(x.name, r.name)));
      if (l) Object.assign(l, { line: r.line, under: r.under, inclusive: r.inclusive });
      else if (said === typed) lines.push(r);
    }
  const more = MORE_LEGS.exec(typed);
  // No count in this message: the one said earlier in the conversation still stands, whatever the reading made of it.
  const saysCount = /\b(?:[2-8]|two|three|four|five|six|seven|eight)[ -]?(?:legs?|legger|leg parlay|picks?|team)\b/i.test(typed);
  const earlier = saysCount ? 0 : (history.map((t) => orderFromWords(t.q)?.total ?? 0).filter((n) => n > 0).at(-1) ?? 0);
  // "Make it safer" after a swap or a drop: the parlay as it now stands, same number of legs, and a
  // player dropped along the way is not brought back.
  const lastShown = history.at(-1) ? legsFromFacts(history.at(-1)!.facts) : [];
  const styleOnly = !saysCount && !more && lastShown.length > 0 && /\b(?:safe|safer|safest|less risky|lower risk|risky|riskier|longshot|long shot)\b/i.test(typed);
  const dropped = styleOnly
    ? [...new Set(history.slice(0, -1).flatMap((t) => legsFromFacts(t.facts)).filter((l) => l.kind === "prop" && !lastShown.some((x) => playerOfTitle(x.title) === playerOfTitle(l.title))).map((l) => `p:${playerOfTitle(l.title)}`))]
    : [];
  const asked = styleOnly ? lastShown.length : more ? lines.length + (NUMBER_WORD[more[1].toLowerCase()] ?? Number(more[1])) : earlier || order.total || parlayAsk(withoutTimes(typed))?.legs || Math.max(3, lines.length + 2);
  const total = Math.min(8, Math.max(asked, lines.length));
  const style = order.style || parlayAsk(withoutTimes(typed))?.style || "balanced";
  const saidBets = MIX_BETS.test(typed) ? "both" : order.bets;
  // Unsaid: a mix when they named player lines (the rest can be either), game lines otherwise.
  const kind = saidBets || (lines.length ? "both" : "games");
  const tz = await tzOf(userId);
  const notes: string[] = [];

  // "Add Jokic 10+ assists to it": the parlay just shown, kept as it is, with their new legs on it.
  const last = history.at(-1);
  const shown = last ? legsFromFacts(last.facts) : [];
  const newLines = lines.filter((l) => saysName(typed, l.name));
  if (ADD_TO.test(typed) && shown.length && newLines.length) {
    const rev = await reviewLines(newLines.slice(0, 6), { tz }).catch(() => null);
    const extra = (rev?.legs ?? []).filter((l) => !shown.some((x) => x.title === l.title));
    for (const m of rev?.missing ?? []) notes.push(`I could not find "${m.said}" (${m.label}).`);
    const legs = [...shown, ...extra];
    const out = parlayText(legs, `${extra.length ? `Added ${andList(extra.map((l) => l.title))}` : "Nothing new to add"}: ${legs.length} legs now. Ask me to swap or drop any of them.`, notes);
    return { game: `${legs.length}-leg parlay`, live: false, answer: out.brief, chance: out.chance, read: null, facts: out.facts, source: "facts", legs };
  }

  // "Add a game line", "throw in two props": that many of that kind on the parlay just shown, the rest kept.
  const addKind = /\b(?:game ?lines?|spreads?|money ?lines?|totals?|over\/unders?|ml)\b/i.test(typed) ? "games" : /\b(?:props?|player (?:lines?|props?))\b/i.test(typed) ? "props" : null;
  if (ADD_TO.test(typed) && shown.length && !newLines.length && addKind) {
    const n = Math.min(4, NUMBER_WORD[(/\b(one|two|three|four|[1-4])\b/i.exec(typed)?.[1] ?? "one").toLowerCase()] ?? (Number(/\b([1-4])\b/.exec(typed)?.[1]) || 1));
    const here = leagues.length ? leagues : PARLAY_LEAGUES.filter((x) => shown.some((l) => l.league === x.name)).map((x) => x.key);
    const b = await buildParlay(cleanRequest({ leagues: here.length ? here : ["nba", "nfl", "nhl"], kind: addKind, legs: Math.max(2, n + 1), style, avoid: shown.map((l) => (l.kind === "prop" ? `p:${playerOfTitle(l.title)}` : `m:${l.game}`)) }), { books: mine, region: userId ? await regionOf(userId).catch(() => null) : null, log: true, scope: day !== "" ? { times: [], window: null, perGame: false, day, said: "that day's games" } : null, tz }).catch(() => null);
    const extra = (b?.legs ?? []).filter((l) => !shown.some((x) => x.title === l.title)).slice(0, n);
    if (!extra.length) notes.push(`I could not find another ${addKind === "games" ? "game line" : "player line"} that fits right now.`);
    const legs = [...shown, ...extra];
    const out = parlayText(legs, `${extra.length ? `Added ${andList(extra.map((l) => l.title))}` : "Nothing new to add"}: ${legs.length} legs now. Ask me to swap or drop any of them.`, notes);
    return { game: `${legs.length}-leg parlay`, live: false, answer: out.brief, chance: out.chance, read: null, facts: out.facts, source: "facts", legs };
  }

  // Their own legs, each with its numbers.
  const rev = lines.length ? await reviewLines(lines.slice(0, 8), { tz }).catch(() => null) : null;
  const reviewed = rev?.legs ?? [];
  for (const m of rev?.missing ?? []) notes.push(`I could not find "${m.said}" (${m.label})${m.options.length ? `: in tonight's games, ${andList(m.options)} ${m.options.length > 1 ? "have" : "has"} that line. Which one did you mean?` : "."}`);

  // The day the parlay is for: the one asked for, or, when the leagues asked for have nothing left
  // that day, their next day with games, said plainly. Never a leg from another day passed off as today's.
  const zone = tz || "America/New_York";
  const nowMs = Date.now();
  const today = slateDay(new Date(nowMs + 4 * 3_600_000).toISOString(), zone);
  const plus = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const askedDay = day === "today" ? today : day === "tomorrow" ? plus(today, 1) : typeof day === "number" ? plus(today, (day - new Date(`${today}T12:00:00Z`).getUTCDay() + 7) % 7) : null;
  const daySaid = (d: string) => (d === today ? "today" : d === plus(today, 1) ? "tomorrow" : `on ${new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" })}`);
  const need = Math.max(0, total - reviewed.length);
  const region = userId ? await regionOf(userId).catch(() => null) : null;
  const build = (scope: SlateScope | null, n: number) =>
    buildParlay(cleanRequest({ leagues: leagues.length ? leagues : ["nba", "nfl", "nhl"], kind, legs: Math.max(2, n), style, avoid: [...reviewed.map((l) => `p:${playerOfTitle(l.title)}`), ...dropped] }), { books: mine, region, log: true, scope, tz });
  let playDay = askedDay;
  let built: Awaited<ReturnType<typeof buildParlay>> | null = null;
  if (need > 0 || askedDay) {
    built = await build(day !== "" ? { times: [], window: null, perGame: false, day, said: `${daySaid(askedDay!).replace(/^on /, "")}'s games` } : null, Math.max(total, 2));
    if (askedDay && !built.legs.length) {
      // Nothing left that day: the next day these leagues play.
      const next = await build({ times: [], window: null, perGame: false, day: "next", said: "the next games" }, Math.max(total, 2));
      const first = next.legs.map((l) => l.start).filter((x): x is string => !!x).sort()[0];
      if (first) {
        playDay = slateDay(first, zone);
        // Every kind of bet from that one day: game lines and player lines can each have their own "next".
        const on = await build({ times: [], window: null, perGame: false, day: new Date(`${playDay}T12:00:00Z`).getUTCDay(), said: "that day's games" }, Math.max(total, 2)).catch(() => null);
        built = on && on.legs.length >= next.legs.length ? on : next;
        const names = leagues.length ? andList(leagues.map((l) => PARLAY_LEAGUES.find((x) => x.key === l)?.name ?? l)) : "";
        notes.unshift(`There are no ${names ? `${names} ` : ""}games left to bet ${daySaid(askedDay!)}. The next are ${daySaid(playDay)}, so this parlay is for ${daySaid(playDay).replace(/^on /, "")}.`);
      }
    }
  }
  // Their legs that are not played on that day are said, not slipped in.
  const theirs: ReasonedLeg[] = [];
  for (const l of reviewed) {
    if (!playDay || (l.start && slateDay(l.start, zone) === playDay && Date.parse(l.start) > nowMs - 3 * 3_600_000)) theirs.push(l);
    else notes.push(l.start && Date.parse(l.start) > nowMs ? `${l.title} is left out: his next game (${l.game}) is not ${daySaid(playDay)}.` : `${l.title} is left out: his team has no game to bet ${daySaid(playDay)}${playDay !== today ? "" : " (its game is already played)"}.`);
  }
  // "Three more" is three more, whether or not their own legs could go in.
  const fill = Math.max(0, MORE_LEGS.test(typed) ? need : total - theirs.length);
  // Never the same player twice, and never one of their own legs again; only legs on the day it is for.
  const added = (built?.legs ?? []).filter((l) => !playDay || !l.start || slateDay(l.start, zone) === playDay).filter((l) => !reviewed.some((t) => l.kind === "prop" && t.kind === "prop" && playerOfTitle(t.title) === playerOfTitle(l.title))).slice(0, fill);
  if (fill > 0 && built) notes.push(...built.notes.filter((n) => !/^(?:All \d+|Both) have to hit/.test(n) && !/different books/.test(n) && !/same-game parlay/.test(n) && !/^Nothing fits/.test(n)));
  const legs = [...theirs, ...added];
  // Legs in one game, theirs and Fam's together: "HOU vs IND" and "IND at HOU" are the same game.
  const gameOf = (l: ReasonedLeg) => (l.kind === "prop" ? (/^([A-Z]{2,4}) (?:vs|at) ([A-Z]{2,4})/.exec(l.game)?.slice(1, 3).sort().join("-") ?? null) : null);
  const games = legs.map(gameOf).filter((g): g is string => !!g);
  const most = Math.max(0, ...games.map((g) => games.filter((x) => x === g).length));
  if (most >= 2) notes.unshift(most === legs.length ? `All ${legs.length} legs are in one game, so they tend to win or lose together, and most books only take them as a same-game parlay.` : `${most} of these legs are in the same game, so they tend to win or lose together, and most books only take that as a same-game parlay.`);
  // Their own lines with nothing found: the named-lines answer says who could not be found and asks.
  if (!legs.length && !reviewed.length && lines.length) return null;
  if (!legs.length) return { game: "Parlay", live: false, chance: null, read: null, source: "facts", facts: [], answer: notes.join(" ") || "Nothing fits that right now. Try another day or league." };
  // A league asked for with nothing in it is said, never left out quietly.
  for (const l of leagues) {
    const name = PARLAY_LEAGUES.find((x) => x.key === l)?.name ?? l;
    if (leagues.length > 1 && !legs.some((x) => x.league === name)) notes.unshift(`No ${name} ${kind === "props" ? "player lines" : "games"} with prices ${playDay ? daySaid(playDay) : "in the next day and a half"}, so these are all from ${leagues.filter((x) => x !== l).map((x) => PARLAY_LEAGUES.find((y) => y.key === x)?.name ?? x).join(" and ")}.`);
  }
  if (legs.length < theirs.length + fill && !notes.some((n) => /^Only \d/.test(n))) notes.push(`Only ${legs.length} of the ${theirs.length + fill} legs you asked for could be found${playDay ? ` ${daySaid(playDay).replace(/^on /, "for ")}` : ""}. Add a league or change the risk for more.`);
  const where = [leagues.map((l) => PARLAY_LEAGUES.find((x) => x.key === l)?.name ?? l).join(" and "), playDay ? daySaid(playDay).replace(/^on /, "") : ""].filter(Boolean).join(", ");
  const hasProps = legs.some((l) => l.kind === "prop");
  const hasGames = legs.some((l) => l.kind !== "prop");
  const mix = hasProps && hasGames ? "game lines and player props" : hasProps ? "player props" : "game lines";
  const intro = `${legs.length} legs${where ? ` (${where})` : ""}, ${mix}${theirs.length ? `: your ${theirs.length === 1 ? "leg" : `${theirs.length} legs`} first, then ${added.length} Fam picked` : ""}. Ask me to swap or drop any of them.`;
  const out = parlayText(legs, intro, notes);
  return { game: `${legs.length}-leg ${legs.every((l) => l.kind === "prop") ? "player " : ""}parlay`, live: false, answer: out.brief, chance: out.chance, read: null, facts: out.facts, source: "facts", legs };
}

/**
 * Game lines asked for by which games, not as a parlay: "best bets for the 7 o'clock games", "give me
 * a line for each game tonight". The parlay builder's legs and reasons, each on its own.
 */
async function gameLinesAdvice(question: string, scope: SlateScope, mine: Set<string> | null, userId?: string | null, history: Turn[] = []): Promise<Advice> {
  const t = question.toLowerCase();
  // The leagues said, else the ones this conversation has been about, else the pro leagues (college
  // only when asked for, or when nothing else fits: it has dozens of games a night and would crowd out the rest).
  const said = PARLAY_WORDS.filter(([re]) => re.test(t)).map(([, k]) => k);
  const talked = PARLAY_WORDS.filter(([re]) => history.slice(-4).some((h) => re.test(`${h.q} ${h.game ?? ""}`.toLowerCase()))).map(([, k]) => k);
  const tries: ParlayLeague[][] = said.length ? [said] : talked.length ? [talked, ["nba", "nfl", "nhl"], ["nba", "nfl", "nhl", "ncaab", "ncaaf"]] : [["nba", "nfl", "nhl"], ["nba", "nfl", "nhl", "ncaab", "ncaaf"]];
  const tz = await tzOf(userId);
  const n = /\b([2-6]|two|three|four|five|six)\b/.exec(withoutTimes(t));
  // "Each game" is every one of them, up to a dozen; otherwise the number said, or three.
  const count = scope.perGame ? 12 : n ? ({ two: 2, three: 3, four: 4, five: 5, six: 6 }[n[1]] ?? Number(n[1])) : 3;
  const style = /\b(safe|safer|safest|likely|chalk|favou?rites?)\b/.test(t) ? "safer" : /\b(long ?shots?|underdogs?|dogs|plus money|risky)\b/.test(t) ? "longshot" : "balanced";
  const region = userId ? await regionOf(userId).catch(() => null) : null;
  let built: Awaited<ReturnType<typeof buildParlay>> | null = null;
  for (const leagues of tries) {
    // Not a parlay, so not held to six legs.
    built = await buildParlay({ ...cleanRequest({ leagues, kind: "games", style }), legs: count }, { books: mine, region, scope, tz, markets: marketsSaid(question), side: sideSaid(question) });
    if (built.legs.length) break;
  }
  if (!built) return { game: "Game lines", live: false, answer: "I do not have prices for games still to start right now.", chance: null, read: null, facts: [], source: "facts" };
  if (scope.perGame) built.legs.sort((a, b) => Date.parse(a.start ?? "") - Date.parse(b.start ?? ""));
  const zone = tz && tz !== "America/New_York" ? " your time" : " Eastern";
  if (!built.legs.length)
    return { game: "Game lines", live: false, answer: built.starts.length ? `I do not have a line that fits in ${scope.said}. The games I have prices for start ${startsSaid(built.starts, tz ?? undefined)}${zone}.` : "I do not have prices for games still to start right now.", chance: null, read: null, facts: [], source: "facts" };
  const answer = [
    scope.perGame ? `One line from each of ${scope.said === "each game" ? "the next games" : scope.said}.` : `${built.legs.length === 1 ? "My pick" : `My ${built.legs.length} picks`} from ${scope.said}.`,
    "These are the fairest prices on offer by the books' own numbers, not sure things. Each card says why; ask about any one and I will go deeper, or ask for them as a parlay.",
  ].join("\n\n");
  return { game: "Game lines", live: false, answer, chance: null, read: null, facts: built.legs.map(legFact), source: "facts", legs: built.legs };
}

/** "A", "A and B", "A, B and C". */
const andList = (xs: string[]) => (xs.length < 3 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

const ANOTHER = /\b(another|different|other|else|again|fresh)\b|\bnew\b(?! (?:york|jersey|england|orleans|mexico))/i;
/**
 * "Another parlay", "a different one": the players and games in the parlays given earlier in this
 * conversation, so the new one is built around them instead of repeating them.
 */
export function shownParlayLegs(question: string, history: Turn[]): string[] {
  if (!ANOTHER.test(question)) return [];
  return legsFromFacts(history.filter((t) => /-leg (?:player )?parlay$/.test(t.game ?? "")).flatMap((t) => t.facts)).map((l) =>
    l.kind === "prop" ? `p:${playerOfTitle(l.title)}` : `m:${l.game.split(" · ")[0]}`,
  );
}

/** Words that ask for something to bet, as opposed to asking about what was said. */
const ASKS_FOR_PICKS = /\b(give|show|get|find|send|tell|need|want|what(?:'s| is| are| about)?|which|who|any|anything|best|top|good|like|love|pick|picks|line|lines|bet|bets|play|plays|props?|legs?|parlay|should i|worth|overs?|unders?|spreads?|totals?|moneylines?|dogs?|underdogs?|favou?rites?|chalk|locks?)\b/i;

/** Words that only narrow the last request to a league: "football only please", "just the nba", "what about nfl". */
const NARROW_FILLER = /^(?:and|but|ok|okay|now|just|only|please|pls|plz|the|for|in|of|same|do|it|one|that|this|what|about|how|again|instead|then|ones|games?|league)$/;
/** The last request asked again for the league this message names, when that is all the message says. */
export function narrowedTo(typed: string, history: Turn[]): string | null {
  const leagues = leaguesSaid(typed);
  const last = history.at(-1);
  if (!leagues.length || !last) return null;
  const words = typed.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter(Boolean);
  const leagueWords = /^(?:nfl|nba|nhl|mlb|epl|football|basketball|hockey|baseball|soccer|college|cfb|cbb|ncaaf|ncaab|premier|hoops)$/;
  if (words.length > 7 || !words.every((w) => leagueWords.test(w) || NARROW_FILLER.test(w))) return null;
  const names = leagues.map((l) => PARLAY_LEAGUES.find((x) => x.key === l)?.name ?? l).join(" and ");
  // Their last request with its league words taken out, then this league put in.
  const before = last.q.replace(/\b(?:nfl|nba|nhl|mlb|football|basketball|hockey|baseball|soccer)\b/gi, "").replace(/\s+/g, " ").trim();
  return `${before} (${names} only)`;
}

/** "Make it a parlay", "parlay those", "put them together": the picks just given, as one parlay. */
const COMBINE = /\b(?:parlay (?:the |those |these |all (?:the )?)?(?:nfl|nba|nhl|football|basketball|hockey) (?:ones|legs|picks|props|lines)|make (?:it|that|them|those|these|this|em) (?:into )?(?:a |one )?parlay|parlay (?:it|them|those|these|that|em|all)|(?:put|combine|stack|throw) (?:them|those|these|em|it all|all of (?:them|those))(?: together| in(?:to)? (?:a|one) parlay)?|(?:all|both) (?:of (?:them|those) )?together|as (?:a|one) parlay|in(?:to)? (?:a|one) parlay)\b/i;
/** A prop pick as written in Fam's facts: "Cedric Coward (MEM at CLE, 7:00 PM) 6+ rebounds: …". */
const PICK_FACT = /^([^(:]{3,40}) \([^)]*\) (\d+(?:\.\d+)?)\+ ([a-z+ ]+?):/i;

/**
 * The picks from the last answers put together as one parlay. Game lines are read back from their
 * written legs; player lines are judged together as a parlay. A single pick just given is joined to
 * the ones given just before it (up to six, one a game), since "make it a parlay" means all of them.
 */
async function combineLast(question: string, history: Turn[], userId?: string | null, leagues: ParlayLeague[] = []): Promise<Advice | null> {
  const recent = history.slice(-4).reverse();
  const games: ReasonedLeg[] = [];
  for (const t of recent) {
    // "Parlay the NFL ones": only legs from the leagues named.
    const legs = legsFromFacts(t.facts).filter((l) => !leagues.length || leagues.includes(leagueOfLeg(l)));
    // A turn with no picks in it (a question about a defence, say) is passed over, not the end.
    if (!legs.length) continue;
    // One game line a game; player lines are told apart by the player, so two from one game both stay.
    for (const l of legs) if (!games.some((g) => (l.kind === "prop" ? g.title === l.title : g.kind === "game" && g.game.split(" · ")[0] === l.game.split(" · ")[0]))) games.push(l);
    if (games.length >= 2 && legs.length >= 2) break;
  }
  if (leagues.length && games.length === 1) {
    const names = leagues.map((l) => PARLAY_LEAGUES.find((x) => x.key === l)?.name ?? l).join(" or ");
    return { game: null, live: false, chance: null, read: null, source: "facts", facts: [legFact(games[0], 0)], legs: games, answer: `Only one of those is ${names}: ${games[0].title}. Ask for a ${names} parlay and I will build one from that league's lines, each with the player's numbers.` };
  }
  if (games.length >= 2) {
    const legs = games.slice(0, 6);
    const out = parlayText(legs, `Those ${legs.length} as one parlay. Ask me to swap or drop any of them.`);
    return { game: `${legs.length}-leg parlay`, live: false, answer: out.brief, chance: out.chance, read: null, facts: out.facts, source: "facts", legs };
  }
  const props: string[] = [];
  for (const t of recent) {
    const lines = t.facts.map((f) => PICK_FACT.exec(f)).filter((m): m is RegExpExecArray => !!m).map((m) => `${m[1].trim()} ${m[2]}+ ${m[3].trim()}`);
    if (!lines.length) break;
    for (const l of lines) if (!props.includes(l)) props.push(l);
    if (props.length >= 2 && lines.length >= 2) break;
  }
  if (props.length >= 2) return propParlayAdvice(`Parlay of ${props.slice(0, 6).join(", ")}`, userId);
  return null;
}

const SWAP = /\b(swap|replace|switch|change|sub(?:stitute)?)\b/i;
const LEAGUE_KEY: Record<string, ParlayLeague> = { NBA: "nba", NFL: "nfl", NHL: "nhl", "College football": "ncaaf", "College basketball": "ncaab", MLB: "mlb", "Premier League": "epl" };

/** Which of these legs a message names: by a team or player word in it ("the Denver leg"), or its number ("leg 2"). */
export function legNamed(question: string, legs: ReasonedLeg[]): number[] {
  const t = question.toLowerCase();
  const num = /\b(?:leg|pick) ?(\d)\b|\b(first|second|third|fourth|fifth|sixth|last)\b(?: leg| one| pick)/.exec(t);
  if (num) {
    const k = num[1] ? Number(num[1]) - 1 : num[2] === "last" ? legs.length - 1 : ["first", "second", "third", "fourth", "fifth", "sixth"].indexOf(num[2]);
    return k >= 0 && k < legs.length ? [k] : [];
  }
  // Nicknames count as the name they stand for ("wemby" is Wembanyama).
  const raw = t.replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 3);
  const words = new Set([...raw, ...raw.flatMap((w) => (fullName(w) !== w ? fullName(w).toLowerCase().split(" ") : []))].filter((w) => w.length >= 4));
  const hit = (l: ReasonedLeg) => {
    // The leg's own side (team or player) first; the game's other team only when nothing else matches.
    const own = l.title.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).filter((w) => w.length >= 4 && !["over", "under", "points", "rebounds", "assists", "threes", "yards"].includes(w));
    return own.some((w) => words.has(w));
  };
  const own = legs.flatMap((l, k) => (hit(l) ? [k] : []));
  if (own.length) return own;
  return legs.flatMap((l, k) => (l.game.toLowerCase().replace(/[^a-z ]/g, " ").split(/\s+/).some((w) => w.length >= 4 && words.has(w)) ? [k] : []));
}

/**
 * "Swap the Denver leg for a player prop", "drop leg 2", "replace Brunson with something safer": the
 * parlay from the last turn changed as asked, the other legs kept as they were.
 */
async function editParlay(question: string, history: Turn[], userId?: string | null): Promise<Advice | null> {
  const prior = [...history].reverse().find((t) => legsFromFacts(t.facts).length >= 2);
  if (!prior) return null;
  const legs = legsFromFacts(prior.facts);
  const wasParlay = /parlay/.test(prior.game ?? "");
  const titled = (n: number, only?: ReasonedLeg) => (n === 1 && only ? only.title : wasParlay ? `${n}-leg parlay` : `${n} ${legs[0].kind === "prop" ? `${legs[0].league} player props` : "picks"}`);
  const drop = DROP.test(question) && !SWAP.test(question);
  if (!drop && !SWAP.test(question)) return null;
  const which = legNamed(question, legs);
  const ask = (answer: string): Advice => ({ game: prior.game, live: false, answer, chance: null, read: null, facts: prior.facts, source: "facts" });
  if (!which.length) return ask(`Which leg? ${legs.map((l, k) => `${k + 1}: ${l.title}`).join(", ")}. Say "swap leg 2 for a player prop" or "drop the ${legs[0].title.split(" ")[0]} leg".`);
  if (which.length > 1) return ask(`That matches more than one leg (${which.map((k) => legs[k].title).join(" and ")}). Say which by number, like "swap leg ${which[0] + 1}".`);
  const k = which[0];
  const gone = legs[k];
  if (drop) {
    const left = legs.filter((_, j) => j !== k);
    const out = parlayText(left, `Without ${gone.title}, it is ${left.length} ${left.length === 1 ? "leg" : "legs"}:`);
    return { game: titled(left.length, left[0]), live: false, answer: out.brief, chance: out.chance, read: null, facts: out.facts, source: "facts", legs: left };
  }
  const t = question.toLowerCase();
  // A player's leg is swapped for another player's, unless a game line is asked for.
  const wantProp = /\b(props?|players?)\b/.test(t) || (legs[k].kind === "prop" && !/\b(spread|moneyline|total|game line|side)\b/.test(t));
  const style = /\b(safe|safer|safest|likely)\b/.test(t) ? "safer" : /\b(long ?shot|risky|bigger|underdog)\b/.test(t) ? "longshot" : "balanced";
  const named = PARLAY_WORDS.filter(([re]) => re.test(t)).map(([, l]) => l);
  const here = LEAGUE_KEY[gone.league];
  const leagues: ParlayLeague[] = named.length ? named : wantProp ? [here === "nfl" ? "nfl" : "nba"] : here ? [here] : ["nba"];
  const mine = await booksOf(userId).catch(() => null);
  // A few candidates, then the first that is not already in the parlay or in the same game as a kept leg.
  const fresh = await buildParlay(cleanRequest({ leagues, kind: wantProp ? "props" : "games", legs: 6, style }), { books: mine, region: userId ? await regionOf(userId).catch(() => null) : null, log: wantProp });
  const kept = legs.filter((_, j) => j !== k);
  const games = new Set(kept.map((l) => l.game));
  // A player's leg is replaced by another player's; if none fits the risk asked, the usual risk is tried.
  const usable = (b: typeof fresh) => b.legs.filter((l) => (!wantProp || l.kind === "prop") && l.title !== gone.title && !kept.some((x) => x.title === l.title) && !(l.kind === "game" && games.has(l.game)) && !kept.some((x) => x.kind === "prop" && playerOfTitle(x.title) === playerOfTitle(l.title)));
  let swap = usable(fresh)[0];
  if (!swap && wantProp && style !== "balanced") swap = usable(await buildParlay(cleanRequest({ leagues, kind: "props", legs: 6, style: "balanced" }), { books: mine, region: userId ? await regionOf(userId).catch(() => null) : null, log: true }))[0];
  if (!swap) return ask(`I could not find a ${wantProp ? "player prop" : "line"} to put in for ${gone.title} right now${wantProp && !["nba", "nfl"].includes(leagues[0]) ? " (player props are NBA and NFL only for now)" : ""}. The parlay is unchanged.`);
  const next = [...legs.slice(0, k), swap, ...legs.slice(k + 1)];
  const out = parlayText(next, `Swapped ${gone.title} for ${swap.title}. The other ${kept.length} ${kept.length === 1 ? "leg is" : "legs are"} as they were:`);
  return { game: titled(next.length), live: false, answer: out.brief, chance: out.chance, read: null, facts: out.facts, source: "facts", legs: next };
}


/**
 * The player "he", "him" or "his" points back to: the one the last single-player answer was about
 * ("Nikola Jokic, 25+ points"). Only when the message names a stat and no one else, so "what about his
 * rebounds" is Jokic's rebounds, and a message with a name of its own is left alone.
 */
export function pointsBackTo(question: string, history: { game: string | null }[] | undefined): string | null {
  if (!history?.length || !/\b(he|him|his|he's|hes)\b/i.test(question) || !statSaid(question)) return null;
  for (const t of [...history].reverse()) {
    const m = /^([A-Z][A-Za-z.'\- ]{2,40}?), (?:\d+\+|over|under|double|triple)/.exec(t.game ?? "");
    if (m) return m[1];
    if (/parlay|player props/i.test(t.game ?? "")) return null;
  }
  return null;
}

/** Sportsbooks people name, as the app writes them. */
const BOOKS_SAID: [RegExp, string][] = [
  [/\b(?:fan ?duel|fd)\b/i, "FanDuel"],
  [/\b(?:draft ?kings|dk)\b/i, "DraftKings"],
  [/\b(?:bet ?mgm|mgm)\b/i, "BetMGM"],
  [/\bcaesars?\b/i, "Caesars"],
  [/\bespn ?bet\b/i, "ESPN BET"],
  [/\bfanatics\b/i, "Fanatics"],
  [/\bbet ?rivers\b/i, "BetRivers"],
  [/\bhard ?rock\b/i, "Hard Rock Bet"],
  [/\bprize ?picks\b/i, "PrizePicks"],
  [/\bunderdog(?: fantasy)?\b(?=.*\b(?:pick|line|prop|app)s?\b)/i, "Underdog"],
  [/\bsleeper\b/i, "Sleeper"],
];

/**
 * When someone asks for a particular book's player line, say first what the app has: player prop
 * prices come from the Kalshi exchange only, so that book's number and price may differ. Game lines
 * from the big books are covered and need no note.
 */
export function bookNote(question: string, a: Pick<Advice, "game">): string | null {
  const hit = BOOKS_SAID.find(([re]) => re.test(question));
  if (!hit) return null;
  const aboutPlayers = /, (?:\d+\+|over|under|double|triple)|player props|-leg parlay/i.test(a.game ?? "") || /\b(?:props?|points|rebounds|assists|threes|yards|receptions|touchdowns?|strikeouts|shots|saves)\b/i.test(question);
  if (!aboutPlayers) return null;
  return `I don't have ${hit[1]}'s player lines. Player prop prices here come from the Kalshi exchange, so ${hit[1]}'s number and price can be different. Check it in the app before you bet.`;
}

/** Whether a message names this player: any part of his name (or a nickname for him), spelt nearly right. */
function saysName(typed: string, player: string): boolean {
  const words = nameKey(typed.replace(/[^a-zA-Z' ]/g, " ")).split(" ").filter((w) => w.length >= 3);
  // A position word ("small forwards", "point guards") is not the name of a player called Small or Point.
  const parts = nameKey(player).split(" ").filter((w) => w.length >= 3 && !/^(?:small|point|power|shooting|guard|center|forward|wing|big)s?$/.test(w));
  const close = (a: string, b: string) => a === b || (a.length >= 5 && b.length >= 5 && (a.startsWith(b.slice(0, 4)) || b.startsWith(a.slice(0, 4)) || [...a].filter((c, k) => b[k] !== c).length <= 2));
  return parts.some((p) => words.some((w) => close(w, p))) || words.some((w) => nameKey(fullName(w)) === nameKey(player));
}

/** A name the last slip could not place, as written in its facts: `"checks" 4+ threes: no player by that name found`. */
const NOT_FOUND = /^"([^"]{2,40})" (.+?): no player by that name found/;

/**
 * "I meant Zach LaVine", "it's Zach", "zach lavine": after a slip with a name that was not found, the
 * same slip again with that name in the leg it was missing from, every leg looked at afresh.
 */
async function slipCorrected(typed: string, history: Turn[], userId?: string | null): Promise<Advice | null> {
  const last = history[history.length - 1];
  const gaps = last.facts.map((f) => NOT_FOUND.exec(f)).filter((m): m is RegExpExecArray => !!m);
  if (!gaps.length) {
    // "I meant Ivica Zubac" when he is already the one in it: say so, and change nothing.
    if (!/\b(?:i meant|i mean|meant)\b/i.test(typed)) return null;
    const legs = legsFromFacts(last.facts).filter((l) => l.kind === "prop");
    const who = typed.replace(/\b(?:i meant|i mean|meant|the|player)\b/gi, " ").trim();
    const hit = legs.find((l) => who.length >= 3 && saysName(who, playerOfTitle(l.title)));
    return hit ? { game: last.game, live: false, answer: `That is the one I have: ${hit.title} (${hit.game}). Nothing else changes.`, chance: null, read: null, facts: last.facts, source: "facts", legs } : null;
  }
  // Only a correction: "I meant…", "it's…", or a name on its own, not a new question.
  if (!/\b(?:meant|mean|it'?s|its|was|should be|supposed to be)\b/i.test(typed) && (typed.trim().split(/\s+/).length > 3 || /[?]|\b(?:why|how|what|who|when|which|should|can|give|show|tell)\b/i.test(typed))) return null;
  const said = typed
    .toLowerCase()
    .replace(/[^a-z .'-]/g, " ")
    .replace(/\b(?:i|meant|mean|it|its|it's|was|is|no|nah|sorry|oops|my bad|the|player|guy|one|for|that|leg|he|him|should be|supposed to be|actually|i'm talking about|talking about|about|on)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (said.length < 3 || said.split(" ").length > 4) return null;
  const kept = legsFromFacts(last.facts).filter((l) => l.kind === "prop").map((l) => propLegs(l.title)[0]).filter((a): a is PropAsk => !!a);
  const gap = propLegs(`${said} ${gaps[0][2]}`)[0] ?? null;
  if (!gap) return null;
  const legs = [...kept, gap, ...gaps.slice(1).map((g) => propLegs(`${g[1]} ${g[2]}`)[0]).filter((a): a is PropAsk => !!a)];
  return propParlayAdvice(`My slip again, with ${said} as the ${gaps[0][2]} leg I meant. How do they match up and what are the chances?`, userId, legs);
}

/** A line the understand step read, as the engine asks for one. "Over 20.5" counts from 21; "20 plus" from 20. */
const asLine = (l: NamedLine): PropAsk => ({ name: l.player, stat: l.stat as StatKey, line: l.line, under: l.under, inclusive: !l.under && Number.isInteger(l.line), versus: null });

/** "How many rebounds do centers get against the Jazz": what that team gives up to that position. */
async function defenceAdvice(ask: DefenceAsk): Promise<Advice | null> {
  const got = await defenceFacts(ask).catch(() => null);
  if (!got) return null;
  const who = ask.positions.map((p) => POSITION_NAMES[p] ?? p).join(" and ");
  return { game: `${got.team} against ${who}`, live: false, answer: `${got.lines.join("\n\n")}\n\nFrom every box score stored this season. Ask for props against them and I will use this.`, chance: null, read: null, facts: got.lines, source: "facts" };
}

/** "Maxey is out", "he got ruled out": a player taken out of the last picks, in words alone. */
const RULED_OUT = /\b([a-z][a-z.'-]{2,20}(?: [a-z][a-z.'-]{2,20})?)(?: is|'s| s| has been| got| was)? (?:out|ruled out|hurt|injured|scratched|not playing|sitting|inactive|a scratch)\b/i;

/**
 * Players taken out of the picks or the parlay just given (ruled out, or not wanted): each replaced by
 * a new pick from the same games, and the rest kept as they were, every leg with its reasons again.
 */
async function swapOut(names: string[], history: Turn[], userId?: string | null): Promise<Advice | null> {
  const turn = [...history].reverse().find((t) => legsFromFacts(t.facts).length || t.facts.some((f) => PICK_FACT.test(f)));
  if (!turn) return null;
  type Shown = { name: string | null; ask: PropAsk | null; leg: ReasonedLeg | null };
  const fromLegs = legsFromFacts(turn.facts);
  const shown: Shown[] = fromLegs.length
    ? fromLegs.map((l) => (l.kind === "prop" ? { name: playerOfTitle(l.title), ask: propLegs(l.title)[0] ?? null, leg: l } : { name: null, ask: null, leg: l }))
    : turn.facts.map((f) => PICK_FACT.exec(f)).filter((m): m is RegExpExecArray => !!m).map((m) => ({ name: m[1].trim(), ask: propLegs(`${m[1].trim()} ${m[2]}+ ${m[3].trim()}`)[0] ?? null, leg: null }));
  const same = (a: string, b: string) => {
    const x = nameKey(fullName(a)).split(" ");
    const y = nameKey(b).split(" ");
    return x.join(" ") === y.join(" ") || (x.at(-1)!.length >= 3 && x.at(-1) === y.at(-1)) || (x.length === 1 && y.includes(x[0]));
  };
  const out = shown.flatMap((s, k) => (s.name && names.some((n) => same(n, s.name!)) ? [k] : []));
  if (!out.length) return null;
  const tz = await tzOf(userId);
  const skip = [...shown.map((s) => s.name).filter((n): n is string => !!n), ...names];
  // A replacement comes from the same league as the player taken out, never NBA by default.
  const league = shown.map((s, k) => (out.includes(k) && s.leg ? leagueOfLeg(s.leg) : null)).find((l) => l === "nba" || l === "nfl") ?? (/\b(nfl|football)\b/i.test(turn.q) ? "nfl" : "nba");
  const got = await propPicks({ league, stat: null, count: out.length + 6, style: "balanced", skip, scope: scopeSaid(turn.q), tz }).catch(() => null);
  const fresh = (got?.picks ?? []).slice(0, out.length);
  if (!fresh.length) return { game: turn.game, live: false, answer: `I could not find another line that fits to put in for ${andList(out.map((k) => shown[k].name!))} right now.`, chance: null, read: null, facts: turn.facts, source: "facts" };
  await logCalls(prisma, fresh.map((p) => asCall("fam", p)));
  // The ones kept are looked at again, so their reasons are as of now.
  const keptAsks = shown.filter((_, k) => !out.includes(k) && shown[k].ask).map((s) => s.ask!);
  const again = keptAsks.length ? await reviewLines(keptAsks, { tz }).catch(() => null) : null;
  const legs: ReasonedLeg[] = [];
  let f = 0;
  shown.forEach((s, k) => {
    if (out.includes(k)) {
      const p = fresh[f++];
      if (p) legs.push(propLeg(p, LEAGUE_SAID[league], tz));
      return;
    }
    const redone = s.name ? again?.legs.find((l) => same(s.name!, playerOfTitle(l.title))) : null;
    if (redone ?? s.leg) legs.push((redone ?? s.leg)!);
  });
  const chance = legs.reduce((p, l) => p * l.chance, 1);
  const gone = out.map((k) => shown[k].name!);
  const put = fresh.map((p) => propLeg(p, LEAGUE_SAID[league], tz).title);
  const answer = `${andList(gone)} ${gone.length > 1 ? "are" : "is"} out of it. In ${gone.length > 1 ? "their" : "his"} place: ${andList(put)}${fresh.length < out.length ? ` (I only found ${fresh.length} that fit)` : ""}. The rest are as they were, checked again just now.${legs.length > 1 ? `\n\nAll ${legs.length} together: about ${(chance * 100).toFixed(chance < 0.1 ? 1 : 0)}% by my numbers. One miss and the parlay loses.` : ""}`;
  return { game: `${legs.length}-leg parlay`, live: false, answer, chance: legs.length > 1 ? chance : null, read: null, facts: legs.map(legFact), source: "facts", legs };
}

export async function ask(i: AskInput): Promise<Advice> {
  const a = await answer(i);
  const note = bookNote(i.question, a);
  return note ? { ...a, answer: `${note}\n\n${a.answer}` } : a;
}

async function answer(i: AskInput): Promise<Advice> {
  const typed = i.question.replace(/\s+/g, " ").trim().slice(0, 400);
  // First, what is meant, read in the conversation: "any other good options?" after props for the
  // Grizzlies game is "3 different NBA player props for the Memphis Grizzlies game". The engine below
  // then answers that. Without the model, the message is read as it was typed.
  const meant = i.gameRef ? null : await understand(typed, i.history ?? [], i.userId).catch(() => null);
  // A message asking for new picks is never only about the last answer, whatever the reading said.
  // Nor is one that names a line of its own ("ok and Kessler double double") or asks what a team gives up.
  // "Football only please", "just nba": the last request again, for that league alone.
  const onlyLeague = narrowedTo(typed, i.history ?? []);
  const wantsNew = EDGE_ASK.test(typed) || !!meant?.order || !!onlyLeague || !!picksAsk(withoutTimes(typed)) || !!parlayAsk(withoutTimes(typed)) || /\b(?:[2-8]|two|three|four|five|six)[ -]?(?:legs?|legger)\b/i.test(typed) || !!propAsk(typed) || propLegs(typed).length > 0 || (meant?.lines ?? []).some((l) => saysName(typed, l.player)) || !!defenceAsk(typed) || (leaguesSaid(typed).length > 0 && ASKS_FOR_PICKS.test(typed)) || /\b(?:do|make|build) (?:one|another|it) (?:for|with|in)\b/i.test(typed);
  if (meant?.aboutLastAnswer && i.history?.length && !wantsNew) return followUp(typed, i.history, i.userId);
  const reworded = onlyLeague ?? (meant?.standalone ? meant.standalone.replace(/\s+/g, " ").replace(/[{}\[\]]+/g, "").trim().slice(0, 400) : typed);
  // The rewording may "correct" a name it does not know into one it does ("Zarion Bartholomew" into Gavin
  // Bartholomew). A full name typed stays as typed: when the rewording drops its first name, the words win.
  const typedWho = NAMED_ASK.exec(typed)?.[1]?.toLowerCase().split(" ");
  const read = typedWho && typedWho.length === 2 && !reworded.toLowerCase().includes(typedWho[0]) && reworded.toLowerCase().includes(typedWho[1]) ? typed : reworded;
  // A league they named is never lost in the rewording: "nfl only" stays NFL only whatever the reading says.
  const leaguesTyped = leaguesSaid(typed);
  const said = leaguesTyped.length && !leaguesSaid(read).length ? `${read} (${leaguesTyped.map((l) => PARLAY_LEAGUES.find((x) => x.key === l)?.name ?? l).join(" and ")} only)` : read;
  const who = i.gameRef ? null : pointsBackTo(said, i.history);
  // "What about his rebounds" becomes "what about Nikola Jokic rebounds": a fresh look at that line, not a rereading of the last answer.
  const question = who ? said.replace(/\b(?:he's|hes|his|him|he)\b/gi, (w) => (/^his$/i.test(w) ? who : w.toLowerCase().startsWith("he'") || /^hes$/i.test(w) ? `${who} is` : who)) : said;
  const plainly = (answer: string): Advice => ({ game: null, live: false, answer, chance: null, read: null, facts: [], source: "facts" });
  // Someone trying to win back what they lost gets told to stop, not a pick.
  if (CHASING.test(question) || CHASING.test(typed) || DEBT.test(typed)) return plainly(CHASING_ANSWER);
  // Asking for a sure thing gets the plain answer that there is none, before anything reads "lock" as a player.
  if (LOCK_ASK.test(typed) && !/\bdrew lock\b/i.test(typed)) return plainly(LOCK_ANSWER);
  // "How are your picks doing": the graded record, never a guess.
  if (!i.gameRef && RECORD_ASK.test(question) && !/\b(tonight|today|tomorrow|this week|nba|nfl|next)\b/i.test(question)) return recordAdvice();
  // "Any +EV props", "how do we beat the books": the price gaps, before any picks of Fam's own.
  if (!i.gameRef && (EDGE_ASK.test(question) || EDGE_ASK.test(typed)) && !propAsk(typed) && !propLegs(typed).length) {
    const books = await booksOf(i.userId).catch(() => null);
    const gaps = await edgeAdvice(books, question);
    if (gaps) return gaps;
    // No player-prop gaps to show: the game lines' value read, never a fresh parlay of Fam's own picks.
    const value = (await valueAdvice(typed, books).catch(() => null)) ?? (await valueAdvice(question, books).catch(() => null));
    if (value) return value;
    return plainly("I don't see any book paying more than the rest think a bet is worth right now, so there is no price gap to point at. Most prices are about fair, and passing is a fine play.");
  }
  // "Any live bets", "games going on right now": what is under way, and who is ahead of his usual pace.
  // Said outright ("live", "in-game", "going on now"), it is always about live games; otherwise only on
  // a fresh question that names a game being played, so a follow-up like "would you still play it right now" stays a follow-up.
  const saidLive = /\b(?:live|in[- ]game|going on)\b/i.test(question);
  if (!i.gameRef && LIVE_ASK.test(question) && !propAsk(question) && !propLegs(question).length && (saidLive || !i.history?.length)) {
    const live = await liveAdvice(question, i.userId, saidLive).catch(() => null);
    if (live) return live;
  }
  // "What team is P.J. Washington on", "is Jokic playing tonight": a fact about a player, said plainly.
  const fact = i.gameRef ? null : factAsk(question);
  if (fact) {
    const known = await playerFactAdvice(question, fact, i.userId).catch(() => null);
    if (known) return known;
  }
  // "I meant Zach LaVine" after a slip with a name that was not found: the same slip with him in it.
  const fixed = i.gameRef || !i.history?.length ? null : await slipCorrected(typed, i.history, i.userId).catch(() => null);
  if (fixed) return fixed;
  // "How many rebounds do centers get against the Jazz": what that team gives up to that position.
  // The model's reading first, then the words alone; stats always follow the position's sport.
  const fromModel: DefenceAsk | null = meant?.defence && positionsSaid(meant.defence.position).length ? { team: meant.defence.team, positions: positionsSaid(meant.defence.position), stats: meant.defence.stats } : null;
  for (const dq of i.gameRef ? [] : [fromModel, defenceAsk(typed), defenceAsk(question)]) {
    if (!dq?.positions.length) continue;
    const d = await defenceAdvice({ ...dq, stats: statsFor(dq.positions, dq.stats) }).catch(() => null);
    if (d) return d;
  }
  // "Maxey is out, give me a different line for that parlay": him replaced, the rest kept.
  // "Drop the last leg", "swap the first one": the list just given, changed as asked, read from the words
  // as typed (a rewording can lose "swap"). "He is out" is a player ruled out, handled next.
  const saysOut = /\b(?:out|ruled|hurt|injur\w*|scratch\w*|not playing|sitting|inactive)\b/i.test(typed);
  if (!i.gameRef && i.history?.length && !saysOut && (SWAP.test(typed) || DROP.test(typed))) {
    const edited = await editParlay(typed, i.history, i.userId).catch(() => null);
    if (edited) return edited;
  }
  const ruledOut = meant ? meant.drop : i.history?.length ? [RULED_OUT.exec(typed)?.[1]].filter((x): x is string => !!x && !/^(?:he|she|they|it|that|this|who|one|leg|game)$/i.test(x)) : [];
  if (!i.gameRef && i.history?.length && ruledOut.length) {
    const swapped = await swapOut(ruledOut, i.history, i.userId).catch(() => null);
    if (swapped) return swapped;
  }
  // "Make it a parlay", "parlay those": the picks just given, together.
  // Read from their own words: a rewording can turn "give me an NFL parlay" into "parlay those", and a
  // new parlay asked for is built fresh, never the last answer's legs put together.
  if (!i.gameRef && i.history?.length && (COMBINE.test(typed) || (COMBINE.test(question) && !wantsNew && /\b(?:those|these|them|em|that|it|all|both)\b/i.test(typed)))) {
    const combined = await combineLast(question, i.history, i.userId, leaguesSaid(typed)).catch(() => null);
    if (combined) return combined;
  }
  // "Swap the Denver leg for a player prop", "drop leg 2": the parlay just built, changed as asked.
  if (!i.gameRef && i.history?.length && (SWAP.test(question) || DROP.test(question))) {
    const edited = await editParlay(question, i.history, i.userId).catch(() => null);
    if (edited) return edited;
  }
  // A parlay asked for, read as a whole order (leagues, day, kinds of bet, legs they named, how many):
  // built to all of it, carried over from earlier messages about the same parlay.
  // With the reading not to hand, a parlay that names legs of its own ("one leg is X, three more") is still read as a whole.
  const order = i.gameRef || EDGE_ASK.test(typed) ? null : (meant?.order ?? (await orderChanged(typed, i.history ?? [], i.userId).catch(() => null)) ?? (!meant && (propLegs(typed).length || MORE_LEGS.test(typed)) ? orderFromWords(typed) : null));
  if (order) {
    const built = await orderedParlay(order, typed, await booksOf(i.userId).catch(() => null), i.userId, i.history ?? []).catch(() => null);
    if (built) return built;
  }
  // Lines the asker named (a slip they placed, "should I take Kessler double-double"), names spelt right:
  // each one looked at with tonight's matchup, as Fam's own picks are.
  // Only players this message itself names (by any part of the name, however spelt), never ones
  // carried over from Fam's own earlier picks.
  const named = i.gameRef ? [] : (meant?.lines ?? []).filter((l) => saysName(typed, l.player)).map(asLine);
  // Whatever the words themselves hold that the model left out (a garbled name it could not place) is kept too.
  if (named.length) for (const r of propLegs(typed)) if (!named.some((n) => n.stat === r.stat && n.line === r.line && (saysName(r.name, n.name) || saysName(n.name, r.name)))) named.push(r);
  if (named.length >= 2) {
    const slip = await propParlayAdvice(question, i.userId, named).catch(() => null);
    if (slip) return slip;
  } else if (named.length === 1) {
    const one = await propAdvice(question, i.userId, named[0]).catch(() => null);
    if (one) return one;
  }
  // A question about the last answer is answered from that answer, unless it names a new line of its own.
  const prior = i.history?.length ? i.history[i.history.length - 1] : null;
  // And a conversation about player lines stays about them: "what should the parlay be" there means
  // that parlay, not a new one built from game lines.
  const onPlayers = (i.history ?? []).some((t) => propLegs(t.q).length >= 1 || /player (?:parlay|props)/.test(t.game ?? ""));
  // Props asked for with no player named: the app picks them. A question about the ones just given is a follow-up instead.
  // "Player picks" there means props, not interceptions.
  // Times are taken out first, so "props for the 7:30 games" is not 7 props.
  const words = withoutTimes(question).replace(/\bplayer (?:picks?|plays?|bets?|lines?)\b/gi, "player props");
  // "Your favorite 4 legs", "a 3 legger": legs are a parlay, and in a conversation about players, of player props.
  const legsAsked = /\b(?:[2-8]|two|three|four|five|six|seven|eight)[ -]?(?:legs?|legger)\b|\b(?:favou?rite|best|top) (?:[2-8]|two|three|four|five|six) (?:legs?|picks|plays)\b/i.test(words) && !/\b(spreads?|moneylines?|totals?|game lines?)\b/i.test(words);
  const open = i.gameRef || propLegs(words).length || propAsk(words) ? null : (picksAsk(words) ?? (legsAsked && (onPlayers || /\bplayers?\b/i.test(words)) ? picksAsk(`${words} player props parlay`) : null));
  // Which games, when it says: "the 7 o'clock and 7:30 games", "the late games", "a line for each game".
  const scope = i.gameRef ? null : scopeSaid(question);
  if (scope && !open && ASKS_FOR_PICKS.test(question) && !propLegs(words).length && !propAsk(words) && !SWAP.test(question) && !DROP.test(question)) {
    if (parlayAsk(words)) {
      const p = await parlayAdvice(question, await booksOf(i.userId).catch(() => null), i.userId, i.history ?? []).catch(() => null);
      if (p) return p;
    }
    // Player lines when it says so, or when the conversation is about players and it does not say game lines.
    const saysGames = /\b(spreads?|moneylines?|money lines?|totals?|game lines?|teams?|sides?|winners?|over\/unders?)\b/i.test(question);
    if (/\b(players?|props?)\b/i.test(question) || (onPlayers && !saysGames)) {
      const before = [...(i.history ?? [])].reverse().map((t) => (/player props/.test(t.game ?? "") ? picksAsk(withoutTimes(t.q)) : null)).find(Boolean);
      const base = picksAsk(`${words} props`) ?? { count: 3, league: null, stat: null, style: "balanced" as const, parlay: false, fresh: false };
      return propPicksAdvice(question, { ...base, league: base.league ?? before?.league ?? null, style: /\b(safe|risky|long ?shot|spicy|chalk|likely)/i.test(question) ? base.style : (before?.style ?? base.style) }, i.history ?? [], i.userId, scope);
    }
    return gameLinesAdvice(question, scope, await booksOf(i.userId).catch(() => null), i.userId, i.history ?? []);
  }
  if (open && !(prior && FOLLOW_UP.test(question) && !open.fresh)) return propPicksAdvice(question, open, i.history ?? [], i.userId);
  // "Give me different ones" after a set of picks is the same request again, for other players.
  const asked = [...(i.history ?? [])].reverse().find((t) => /player props/.test(t.game ?? "") && picksAsk(t.q));
  if (asked && !i.gameRef && !propLegs(question).length && /\b(more|different|another|else|new ones?|other (?:\w+ )?(?:ones|props|players|picks|options|plays|bets|lines)|others|swap (?:them|those)|again)\b/i.test(question) && !/\b(info|detail|details|about|explain|why|how|against|versus|vs|matchup)\b/i.test(question)) {
    const before = picksAsk(withoutTimes(asked.q))!;
    const n = picksAsk(`${withoutTimes(question)} props`);
    // The same games as before ("the Grizzlies game") unless this message names others; a number
    // said, or a plural ("other options"), sets how many.
    const scope = scopeSaid(question) ?? scopeSaid(asked.q);
    const count = n && /\b(?:\d|one|two|three|four|five|six|seven|eight|couple|few)\b/i.test(question) ? n.count : /\b(?:options|ones|props|picks|plays|players|bets|lines)\b/i.test(question) ? Math.max(before.count, 3) : before.count;
    return propPicksAdvice(question, { ...before, count, fresh: true }, i.history ?? [], i.userId, scope);
  }
  const gameLines = /\b(spread|moneyline|game parlay|team parlay|wins?|beats?|loses?|cover|game lines?)\b/i.test(question);
  if (!i.gameRef && WHAT_IS_A_PROP.test(question)) return plainly(PROP_EXPLAINED);
  // A player named with no number ("how's Luka points + reb", "what about Gobert and Clingan double
  // double"): looked up at the line the market has closest to even, rather than answered from
  // whatever the conversation already had in hand. A player already in it, with no stat named, is a follow-up.
  if (!i.gameRef && !propLegs(question).length && !propAsk(question) && !DROP.test(question) && !gameLines && !parlayAsk(question)) {
    const players = await playersNamed(question).catch(() => []);
    const stat = statSaid(question);
    const known = new Set((i.history ?? []).flatMap(legsOf).map((l) => nameKey(fullName(l.name))));
    if (players.length && (stat || !prior || players.some((p) => !known.has(nameKey(p.name))))) {
      const lines = (await Promise.all(players.map((p) => lineFor(p, stat).catch(() => null)))).filter((l): l is PropAsk => !!l);
      const yesNo = stat === "doubleDouble" || stat === "tripleDouble";
      const note = yesNo ? "" : `No number was named in the question, so ${lines.length > 1 ? "these are" : "this is"} at ${lines.map((l) => `${l.line}+ ${statLabel(l.stat)}`).join(" and ")}: the posted line the market has closest to even, or about his average where there is no price. Say that this is the line you used`;
      const one = lines.length === 1 ? await propAdvice(question, i.userId, lines[0], note || undefined).catch(() => null) : null;
      if (one) return one;
      const several = lines.length ? await propParlayAdvice(question, i.userId, lines, `${note ? `${note}. ` : ""}The asker is asking how ${lines.length > 1 ? "these lines look" : "this line looks"}, not necessarily for a parlay: go through each one on its own first`).catch(() => null) : null;
      if (several) return several;
    }
  }
  // A team named with nothing pointing back at the conversation ("should I take the Chiefs") is a new question about that game.
  const pointsBack = /\b(parlay|legs?|props?|players?|he|him|his|they|them|those|these|that|it|centers?|guards?|forwards?|bigs?|wings?|safer|instead)\b/i.test(question);
  const newGame = prior && onPlayers && !FOLLOW_UP.test(question) && !pointsBack ? await nextGame(question).catch(() => null) : null;
  // "Will Luka score 30 tonight" names someone of its own: a fresh question about him, not about the last answer.
  const asksAboutSomeone = NAMED_ASK.exec(question);
  const namesNewPlayer = !!asksAboutSomeone && !/^(?:he|she|they|him|his|it|that|this|the|my|your|we|i|you)$/i.test(asksAboutSomeone[1].split(" ")[0]) && !(i.history ?? []).slice(-1).some((t) => `${t.q} ${t.game ?? ""}`.toLowerCase().includes(asksAboutSomeone[1].split(" ").at(-1)!.toLowerCase()));
  if (prior && !newGame && !i.gameRef && !namesNewPlayer && !propLegs(question).length && !propAsk(question) && (FOLLOW_UP.test(question) || (onPlayers && !gameLines))) return followUp(question, i.history!, i.userId);
  // Players named with their lines is a parlay already chosen: it is judged, not replaced.
  const picked = i.gameRef ? null : await propParlayAdvice(question, i.userId).catch(() => null);
  if (picked) return picked;
  const mine = await booksOf(i.userId).catch(() => null);
  const parlay = await parlayAdvice(question, mine, i.userId, i.history ?? []).catch(() => null);
  if (parlay) return parlay;
  if (!i.gameRef) {
    const prop = await propAdvice(question, i.userId).catch(() => null);
    if (prop) return prop;
    if (isProp(question)) return plainly(PROP_ANSWER);
  }
  let found = await resolve({ ...i, question }).catch((e) => {
    console.warn("[advisor] could not read the game:", e instanceof Error ? e.message : e);
    return null;
  });
  if (!found && !i.gameRef) {
    const when = whenSaid(question);
    const wasOver = (g: Game): Advice => ({ game: matchup(g), live: false, answer: `That game is over. ${scoreLine(g)}.`, chance: null, read: null, facts: [], source: "facts" });
    // Asked about today or the past, and the game has been played: say so, with the score.
    const played = await playedGame(question).catch(() => null);
    if (played && when && (when.past || when.days.includes(0))) return wasOver(played);
    // Otherwise the team's next game, even when it is not on the day they said.
    if (!when?.past) found = await nextGame(question).catch(() => null);
    if (!found && played) return { ...wasOver(played), answer: `I do not see a game for them in the coming week. Their last one is over. ${scoreLine(played)}.` };
  }
  if (!found) {
    const value = i.gameRef ? null : await valueAdvice(question, mine).catch(() => null);
    if (value) return value;
    if (LOCK.test(question)) return plainly(LOCK_ANSWER);
    // Mid-conversation, a question that names no game is about what was just said.
    if (prior) return followUp(question, i.history!, i.userId);
    return { game: null, live: false, answer: "I could not find a game still to be played that the question is about. Name the teams or a player, or ask for some player props, a parlay or the best bets tonight.", chance: null, read: null, facts: [], source: "facts" };
  }
  const { game, json, event } = found;
  // The numbers come from the app, not the model: the model explains them.
  const done = game.state === "post" ? null : (driveAnswer(question, game, json ? situationOf(json) : null) ?? compute(question, game, (event ? boardOf([event])[0]?.picks : null) ?? []));
  const known = factsFor(game, json, event);
  // The day of the week is given, so the model never has to work one out from a date.
  const day = game.state === "pre" && Number.isFinite(Date.parse(game.start)) ? [`Game day: ${dayOf(game.start)}`] : [];
  // What kind of game it is (Cup, playoffs, division rival) and the records that go with that.
  const [table, homeTagged, awayTagged] = await Promise.all([standingsOf(game.league).catch(() => new Map()), game.context?.note ? taggedGamesOf(game.league, game.home.abbr).catch(() => []) : [], game.context?.note ? taggedGamesOf(game.league, game.away.abbr).catch(() => []) : []]);
  const occasion = contextLines(game, table, { home: homeTagged, away: awayTagged });
  const facts = [...known.slice(0, 1), ...day, ...(found.note ? [found.note] : []), ...occasion, ...known.slice(1), ...(done ? [done.line] : [])];
  const base = { game: matchup(game), live: game.state === "in", facts };
  if (game.state === "post") return { ...base, answer: `That game is over. ${facts[0]}.`, chance: null, read: null, source: "facts" };
  const r = await aiJsonOutcome({
    kind: "advisor",
    instructions: INSTRUCTIONS,
    input: `FACTS:\n${facts.map((f) => `- ${f}`).join("\n")}\n\nQUESTION: ${question}`,
    schemaName: "advice",
    schema: SCHEMA,
    parse: (raw) => {
      const p = zOut.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    noCache: true,
    model: advisorModel(),
    onUsage: (u) => console.info(`[advisor] ${advisorModel() ?? "default model"}: ${u.inputTokens} tokens in, ${u.outputTokens} out`),
    deadline: Date.now() + 20_000,
    maxOutputTokens: 4000,
    userId: i.userId,
  });
  // Write the call down so it can be scored, whether or not the model answered.
  const leg = done?.pick && event ? legOf(game, event, done.pick) : null;
  // A lean argued from a record that is not in the facts is dropped; so is an answer that quotes one.
  const madeUp = r.ok ? inventedRecords(r.value.answer, facts) : [];
  const leanMadeUp = r.ok && r.value.leanWhy ? inventedRecords(r.value.leanWhy, facts) : [];
  if (madeUp.length || leanMadeUp.length) console.warn(`[advisor] dropped writing that quoted records not in the facts: ${[...madeUp, ...leanMadeUp].join(", ")}`);
  const leanChance = r.ok && done?.pick && !leanMadeUp.length ? clampLean(r.value.lean, done.chance) : null;
  // The lean decides the verdict only once its record says it beats the market's number.
  const trusted = leanChance != null ? trustLean(await recordSummary(prisma).catch(() => ({ leanCalls: 0 }) as never)) : false;
  const lean = leanChance != null && r.ok && Math.abs(leanChance - (done as Computed).chance) >= 0.01 ? { chance: leanChance, why: (r.value.leanWhy ?? "").replace(DASH, ", ").trim().slice(0, 240), trusted } : null;
  if (leg && done) void logPrediction(prisma, { kind: "advice", legs: [leg], label: `${leg.label} (${leg.away} at ${leg.home})`, market: done.chance, lean: lean?.chance ?? null, read: done.read });
  if (r.ok && madeUp.length) {
    // Fall back to the numbers and the angles themselves, which are all real.
    // Records first (they are what the question is usually about), then who is hurt.
    const angles = [...facts.filter((f) => /against the spread|straight up/.test(f)), ...facts.filter((f) => /injuries:/.test(f))].slice(0, 4);
    const lead = done ? `${done.line.replace(/^For the thing asked \(([^)]*)\): /, (_m, what: string) => `${what}: `)}.` : "Here is what is known.";
    return { ...base, answer: [lead, ...angles.map((a) => `${a}.`)].join(" "), chance: done?.chance ?? null, read: done?.read ?? null, lean, source: "facts" };
  }
  // With no line worked out by the app, the answer is an opinion: it is shown without a chance or a verdict of its own.
  if (r.ok) return { ...base, answer: r.value.answer.replace(DASH, ", ").trim(), chance: done ? done.chance : null, read: done ? (lean?.trusted && done.pick ? readOf(lean.chance, done.pick.prices[0].price) : done.read) : r.value.read === "no price" ? "no price" : null, lean, source: "ai" };
  if (done) return { ...base, answer: `${done.line.replace(/^For the thing asked \(([^)]*)\): /, (_m, what: string) => `${what}: `)}.`, chance: done.chance, read: done.read, source: "facts" };
  // No model (no key, the daily cap, a timeout): the facts still answer most of it.
  const why = r.reason === "rate_limited" ? "You have used today's questions, so here is what is known without the write-up." : "Here is what is known right now.";
  return { ...base, answer: why, chance: null, read: null, source: "facts" };
}
