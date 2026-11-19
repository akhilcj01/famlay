/**
 * Rules parser for voice-to-bet: spoken (or typed) text in, the contract's `VoiceBetParse` out.
 * Deterministic, no network, no server imports: it is what /api/voice-bet answers with when the
 * model is off, slow or wrong, and it can run in the browser.
 *
 *   parseVoiceBet(text, ctx?) -> VoiceBetParse
 *
 * Reads, in this order:
 *   refuse     real-money sportsbook, illegal, harm, minors, self-harm (lib/ai/behavior): short flat reply
 *   parlay     "Parlay: I'll beat TJ to 11 and AJ beats Rishi at FIFA": one moneyline per leg
 *   teams      N against N, spoken team names and the club a whole team plays as (lib/voice/teams.ts):
 *              "Akhil, AJ and TJ vs Rishi, Rohan and Nihal", "Team RN is Rohan and Nihal", "RH are Colombia"
 *   clubs      "he's Barcelona", "I'm Liverpool": `teams` labels, never sides
 *   sides      "X vs Y", "Maya and I vs Rishi and Jordan", "me or AJ", "me, AJ, Rishi, and TJ",
 *              "Rohan and I are a team", the people a record or "can he beat me" names
 *   record     "Akhil won 3 of 10 vs Rohan", "AJ beat TJ 8 of 10", "AJ is 7-3 against TJ", and the
 *              score-style forms "AJ beat TJ 8 to 2", "he leads the series 6-4", "we're 5 and 5",
 *              "TJ is 2 for 10 against AJ" (never one game's final score: see findRecord)
 *   groups     "the boys vs the girls", "team Akhil vs team TJ", "old guys against young guys"
 *   modifiers  "on one foot", "left-handed", "hungover" (disadvantage); "4 inches taller" (advantage)
 *   lines      stated totals and handicaps, counted-phrase props, both teams to score, first to N,
 *              yes/no questions, else the activity's default winner line
 *   stake      "loser buys dinner", "25 cents", "for 50 points", "bragging rights"
 *
 * Speech-to-text is read first (lib/voice/normalize.ts: no capitals, no commas, spelled-out numbers,
 * "versus", filler), and lowercase names are taken from where they sit ("aj vs tj", "ben beat me 7 of
 * 10"). Typed, punctuated text is left exactly as it is. It never throws: anything unreadable comes
 * back as the one "who is on each side?" question.
 *
 * Numbers come from lib/voice/price.ts only (user-set, Laplace, modifier shrink, even, parlay).
 * At most one follow-up: missing sides (slot "sides"), or height / skill raised with no number and
 * no record ("he's taller", "I usually win": slot "modifiers"). A reply to it (`ctx.answer`) is merged in and never asks again
 * unless the sides are still missing.
 */
import { CRISIS_HELP, precheckRefusal } from "../ai/behavior";
import { OTHER, extractStatedLines } from "../nl/lines";
import { TEAMS } from "../odds/teams";
import { STAKE_LABEL_MAX, cleanStakeLabel } from "../stakes";
import { applyContextEstimate, personalRecords } from "./context";
import { clipChance, fmt6, round6 } from "./odds";
import { explainRecord, isSideMarket, numWord, priceParse, sidesEnough, type ChanceCalc } from "./price";
import { normalizeSpeech } from "./normalize";
import { asksWhich, inlineOptions, oneOption, optionList } from "./options";
import { gameSize, readTeams, type TeamRead } from "./teams";
import { VOICE_TEXT_MAX, refusalParse, zVoiceBetParse, type VoiceBetParse, type VoiceCtx, type VoiceFollowUp, type VoiceLine, type VoiceModifier, type VoiceRecord, type VoiceSide, type VoiceStake, type VoiceTeamLabel } from "./types";

export type { VoiceCtx };

// ---------------- words ----------------

const NUM_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};
const NUM = String.raw`(\d{1,4}|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)`;
const toNum = (s: string | undefined): number | null => {
  if (!s) return null;
  const l = s.toLowerCase();
  if (/^\d+$/.test(l)) return Number(l);
  return l in NUM_WORDS ? NUM_WORDS[l] : null;
};

const ME = new Set(["me", "i", "myself", "i'm", "im", "i've", "ive", "i'll", "ill", "i'd"]);
const PRONOUN = new Set(["he", "him", "she", "her", "they", "them", "he's", "she's", "they're", "he'll", "she'll", "hes", "shes", "theyre", "he'd", "she'd"]);
/** Pronouns and first-person forms that are the subject of what follows ("he's on one foot", "I'm left handed"). */
const SUBJECT_PRONOUN = new Set(["he", "she", "they", "he's", "she's", "they're", "he'll", "she'll", "hes", "shes", "theyre", "he'd", "she'd"]);
const SUBJECT_ME = new Set(["i", "i'm", "im", "i've", "ive", "i'll", "i'd"]);
/** After a name, these make the name the subject of a handicap ("TJ is hungover", "TJ has to shoot left handed"). */
const AFTER_SUBJECT = /^(is|was|has|had|have|will|plays|playing|play|played|shoots|shooting|shoot|must|can|can't|cant|gets|got|only|just|uses|using|with|wearing|be|been|isn't|isnt|gotta|needs|goes|going|always|still|currently|might|may|should|would|could|feels|looks|seems|woke|showed|came|keeps)$/;
const JOIN = new Set(["and", "&", "+", "plus"]);

/** Capitalized or sentence-leading words that never name a person. */
const NOT_NAME = new Set(
  (
    "a an the and or but so to of on in at for with by from vs v versus against is are was were be been am do does did will would should could can cant got get gets " +
    "has have had who whos what when where why how which that this these those it its there here now then just also too still again only even ever never not no yes " +
    "win wins won winner winners beat beats lose loses loser losers lost play plays playing played game games match matches time times last next first best round rounds set sets " +
    "lines line total totals goals goal points point score scores result results both teams team spread odds over under side sides record count number most least more less " +
    "one two three four five six seven eight nine ten eleven twelve twenty half " +
    "fifa fc ea 2k nba nfl mlb nhl basketball hoops pickup ball chess poker uno cards card board catan monopoly scrabble golf pool tennis pickleball bowling darts cornhole " +
    "ping pong trivia quiz running run race fitness eating drinking chores dishes laundry dares dare video madden smash mario kart fortnite valorant warzone rocket league " +
    "tonight today tomorrow weekend later night morning sunday monday tuesday wednesday thursday friday saturday " +
    "bet bets betting parlay leg legs stake stakes dinner lunch drinks beer bragging rights loser buys ok okay hey like um uh well alright right lets let's " +
    "we us our you your he him his she her they them their my mine if whoever everyone somebody someone nobody each all any some up down out off " +
    "foot hand leg arm blindfolded injured tired home away done finish finishes takes take gets give gives call say says said holes hole minutes minute chips stack"
  ).split(" "),
);

/**
 * Lowercase words that never name a person. Only consulted when a lowercase word sits where a name
 * would (speech-to-text drops capitals), so it cannot change how capitalized text reads.
 */
const LOW_STOP = new Set(
  (
    "ad ah aw ax eh ex go ha hi hm ho lo ma oh ow ox pa ya ye yo as tv pm ft lb kg cm ou id re ve ll mr ms dr st nd rd th ai " +
    "about above after afterwards ago ahead almost alone along already although always among another anybody anyone anything anyway around ask asked " +
    "back bad because before behind being below better between big bit bring buy called came come comes coming day days different doing done during " +
    "early easy either else end enough every everybody everything far fast feel few find fine forget free friend friends front full fun gave getting " +
    "goes going gone gonna good gotta great guess guy guys hard having hear hello help hers herself high himself hmm hold hope hot huge idk into itself " +
    "keep kind know knows left let little long look looks lot lots love made make makes many may maybe mean might mind much must near need needs new nice " +
    "none nor nothing old once ones onto other others ourselves outside inside own people person place please pretty probably put quite rather real really " +
    "same saw see seem seems seen shall shoot shoots shooting shot shots short show since small something sometimes soon sorry start started stop such sure " +
    "tell than thank thanks theirs themselves thing things think thinks though thought through till together told took toward try trying turn until upon " +
    "use used using usually very wait wanna want wants watch way week weeks went whatever whether while whole whom whose wild wish without work worse worst " +
    "yeah year years yep yet yours yourself handed handicap handicapped wrong weak strong dominant eyes eye closed open shoes knees sitting standing sleep " +
    "rested fresh court field turf legs head practice practicing league college varsity money cash dollars bucks cents quarter straight double triple single " +
    "doubles singles player players opponent opponents world everybody soccer football baseball hockey volleyball swimming wrestling boxing racing cycling " +
    "bike hike walk jump throw throws catch kick layup dunk series season championship final finals playoffs tournament cup callit awesome terrible amazing " +
    "horrible poorly decent solid hurt hungover drunk sober angry happy sad ready sharp slow quick tall taller bigger stronger faster worse skilled athletic " +
    "pizza tacos burrito burritos wings food water coffee tea soda shots whoever whichever anymore however therefore dont doesnt cant wont isnt didnt wasnt " +
    "thats whats hows heres theres youre were weve theyve ive id ill im hes shes theyre gimme lemme kinda sorta outta alot ok okay nah nope yup hmmm ugh"
  ).split(" "),
);

type Names = { me: string; known: string[]; /** The names the caller gave (me + friends), before any were read from the text. */ given?: string[] };

/** Real two-letter names. Any other two-letter word in a name's slot is a pair of initials ("Aj" -> "AJ"). */
const TWO_LETTER_NAMES = new Set("al ed jo bo ty mo vi lu li cy em ev di ki oz wu xi yu ng su qi yi ko".split(" "));
/** "Aj" -> "AJ", "Al" -> "Al": two-letter Title Case from speech-to-text is initials unless it is a real name. */
const initialsOr = (base: string): string => (/^\p{Lu}\p{Ll}$/u.test(base) && !TWO_LETTER_NAMES.has(base.toLowerCase()) && !LOW_STOP.has(base.toLowerCase()) ? base.toUpperCase() : base);

/** A known name as the friends list spells it, matched on the whole token (letters, digits, underscore) in any case. */
function knownName(word: string, n: Names): string | null {
  const wide = word.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, "").replace(/\u2019/g, "'").toLowerCase();
  if (!wide || !/[\p{L}_]/u.test(wide)) return null;
  const bare = wide.replace(/'s$/, "");
  return n.known.find((k) => k.toLowerCase() === wide || k.toLowerCase() === bare) ?? null;
}

/**
 * The person a word names, or null. "me" / "I" is the user; a known friend matches in any case; any
 * other word must be capitalized and not a common word. `lenient` (a reply to "who is playing?")
 * also takes a lowercase word that is not a common word.
 */
function nameOf(word: string, n: Names, lenient = false): string | null {
  // "Anaab12", "mike_99": a handle is the whole token, digits and underscores included.
  const handle = word.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, "").replace(/['’]s$/i, "");
  if (/[\p{N}_]/u.test(handle)) return knownName(word, n) ?? (/^\p{Lu}[\p{L}\p{N}_]{1,19}$/u.test(handle) ? handle : null);
  const clean = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
  if (!clean) return null;
  const l = clean.toLowerCase().replace(/’/g, "'");
  if (ME.has(l)) return n.me;
  const bare = l.replace(/'s$/, "");
  const known = n.known.find((k) => k.toLowerCase() === l || k.toLowerCase() === bare);
  if (known) return known;
  if (PRONOUN.has(l) || NOT_NAME.has(l) || NOT_NAME.has(bare)) return null;
  const base = clean.replace(/['’]s$/i, "");
  if (!/^[\p{L}][\p{L}'’-]*$/u.test(base) || base.length < 2 || base.length > 40) return null;
  if (/^\p{Lu}/u.test(base)) return initialsOr(base);
  if (lenient && base.length >= 3 && /^\p{L}+$/u.test(base) && !LOW_STOP.has(l)) return base[0].toUpperCase() + base.slice(1);
  return null;
}

/**
 * A lowercase word that can be a name when it sits in a name's slot ("aj vs tj", "ben beat me 7 of
 * 10"): 2 to 20 letters, digits or underscores, and not a common word, an activity or a handicap.
 * Two lowercase letters read as initials ("aj" -> "AJ") unless they are a real name ("al" -> "Al");
 * anything else is capitalized ("ben" -> "Ben").
 */
function candidateName(word: string, n: Names): string | null {
  if (nameOf(word, n)) return null;
  const w = word.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, "").replace(/’/g, "'").replace(/'s$/, "");
  if (!/^[\p{Ll}_][\p{Ll}\p{N}_]{1,19}$/u.test(w) || !/\p{Ll}/u.test(w)) return null;
  if (ME.has(w) || PRONOUN.has(w) || NOT_NAME.has(w) || LOW_STOP.has(w) || w in NUM_WORDS) return null;
  if (wordPatterns().some((re) => re.test(w))) return null;
  return /^\p{Ll}{2}$/u.test(w) && !TWO_LETTER_NAMES.has(w) ? w.toUpperCase() : cap(w);
}

type Tok = { w: string; l: string; at: number; end: number };
const tokenize = (s: string): Tok[] => [...s.matchAll(/[\p{L}\p{N}_]+(?:['’.\-/][\p{L}\p{N}_]+)*|[,;:!?.&+]/gu)].map((m) => ({ w: m[0], l: m[0].toLowerCase().replace(/’/g, "'"), at: m.index!, end: m.index! + m[0].length }));

const uniq = (xs: string[]) => xs.filter((x, i) => xs.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** A side from the people on it: one person, or a team with the user first ("Akhil + Maya"). */
function sideOf(people: string[], me: string): VoiceSide {
  const p = uniq(people);
  const ordered = p.some((x) => eq(x, me)) ? [me, ...p.filter((x) => !eq(x, me))] : p;
  return ordered.length === 1 ? { label: ordered[0] } : { label: ordered.join(" + "), members: ordered };
}
const peopleOn = (s: VoiceSide) => s.members ?? [s.label];
const hasPerson = (sides: VoiceSide[], who: string) => sides.some((s) => peopleOn(s).some((p) => eq(p, who)));

// ---------------- facts ----------------

type Spec =
  | { t: "total"; label: string; line: number; unit: string }
  | { t: "prop"; label: string; line: number; unit: string; stated: boolean; who: string; phrase: string }
  | { t: "spread"; subject: string; line: number; unit: string }
  | { t: "btts" }
  | { t: "yesno"; label: string }
  | { t: "first_to"; label: string; n: number; unit: string }
  | { t: "winner" }
  | { t: "raw"; line: VoiceLine };

type Leg = { a: string; b: string; n: number | null; rest: string };

type Facts = {
  activity: string | null;
  /** The activity as the user said it ("FC 26"). */
  activitySaid: string | null;
  game: string | null;
  sides: VoiceSide[];
  teams: VoiceTeamLabel[];
  record: VoiceRecord | null;
  verb: "won" | "beat";
  modifiers: VoiceModifier[];
  specs: Spec[];
  stake: VoiceStake | null;
  userPrice: { on: string; chance: number } | null;
  /** Height / speed / skill raised with no number and no record. */
  skillWord: string | null;
  /** People who were said as "me" / "I". */
  fromMe: Set<string>;
  legs: Leg[] | null;
  chore: { name: string; by: string | null } | null;
  holes: number | null;
  minutes: number | null;
  race: boolean;
  /** Built from a parse on screen: reasoning falls back to the generic text. */
  fromPrior: boolean;
  /** The follow-up the prior parse asked (answer mode). */
  asked: VoiceFollowUp | null;
  /** "he leads the series 6-4" said before anyone was named: held until the sides are known. */
  pendingRecord: { wins: number; games: number } | null;
  /** A "which" or "what" question: the sides are things to pick between, not people. */
  which?: boolean;
};

const blank = (): Facts => ({
  activity: null,
  activitySaid: null,
  game: null,
  sides: [],
  teams: [],
  record: null,
  verb: "won",
  modifiers: [],
  specs: [],
  stake: null,
  userPrice: null,
  skillWord: null,
  fromMe: new Set(),
  legs: null,
  chore: null,
  holes: null,
  minutes: null,
  race: false,
  fromPrior: false,
  asked: null,
  pendingRecord: null,
});

// ---------------- activity + game ----------------

const ACTIVITIES: [string, RegExp][] = [
  ["fifa", /\b(fifa|ea ?fc|ea sports fc|fc ?\d\d|fut|ultimate team|pro clubs)\b/i],
  ["nba 2k", /\b(nba ?2k\d*|2k\d*)\b/i],
  ["poker", /\b(poker|hold ?'?em|texas holdem)\b/i],
  ["chess", /\bchess\b/i],
  ["ping pong", /\b(ping ?pong|table tennis)\b/i],
  ["pickleball", /\bpickle ?ball\b/i],
  ["tennis", /\btennis\b/i],
  ["pickup basketball", /\b(basketball|hoops|b-?ball|pickup|full ?court|half ?court|free throws|three pointers?|threes)\b/i],
  ["golf", /\b(golf|mini ?golf|putting|holes)\b/i],
  ["pool", /\b(pool|billiards|8[- ]ball|9[- ]ball)\b/i],
  ["bowling", /\bbowling\b/i],
  ["darts", /\bdarts?\b/i],
  ["cornhole", /\bcornhole\b/i],
  ["trivia", /\b(trivia|quiz|jeopardy|kahoot)\b/i],
  ["chores", /\b(dishes|dishwasher|laundry|vacuum(?:ing)?|trash|recycling|chores?)\b/i],
  ["eating", /\b(eat|eats|eating|burritos?|hot ?dogs?|wings|pizza|tacos?|burgers?|ramen)\b/i],
  ["drinking", /\b(chug|chugs|chugging|beer pong|flip cup)\b/i],
  ["board game", /\b(catan|monopoly|scrabble|board ?game|risk|codenames|checkers|backgammon)\b/i],
  ["cards", /\b(uno|card game|blackjack|spades|rummy|euchre)\b/i],
  ["video game", /\b(madden|smash|mario kart|fortnite|valorant|warzone|rocket league|video ?game)\b/i],
  ["running", /\b(mile|5k|10k|marathon|sprint|foot race|relay|100 meters?|400 meters?)\b/i],
  ["fitness", /\b(push ?ups?|pull ?ups?|sit ?ups?|plank|bench press|squats?|deadlift|burpees?)\b/i],
];

const CHORES = /\b(dishes|dishwasher|laundry|vacuuming|trash|recycling|bathroom|kitchen|lawn)\b/i;
const TO_N = /\b(first to|game to|games to|race to|play to|playing to|(?:1v1|2v2|one on one|hoops|basketball|pickup|court|pong) to)\s+(\d{1,3})\b(?:\s+([a-z]+s)\b)?/i;
const NOT_UNIT = /^(points|wins|is|was|its|this|vs|versus|us|plus|games)$/i;

// ---------------- record ----------------

/** A name as said: letters, and for handles digits and underscores ("Anaab12"), never a bare number. */
const NAME_RE = String.raw`((?=[\p{N}]*[\p{L}_])[\p{L}\p{N}_][\p{L}\p{N}_'’-]*)`;

type RawRecord = {
  subject: string;
  opponent?: string;
  wins: number;
  games: number;
  verb: "won" | "beat";
  at: number;
  end: number;
  /** A score-style read: kept only when the subject is someone on the bet (never handed to the first side). */
  strict?: boolean;
  /** "we're 5 and 5": the same record for both sides. */
  even?: boolean;
};

/** Words that make "8 to 2" one game's score, not a record: "won 11 to 9 last night". */
const ONE_GAME = /\b(?:last night|last time|last game|last match|last week|last weekend|yesterday|earlier today|this morning|this afternoon|the other day|just now|right now|at half ?time|at the half|in overtime|in ot|in (?:a|the|that|our|one) (?:game|match|round|set)|on (?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;
/** After a score, these make it something else: "8 to 2 odds", "5 and 5 points". */
const NOT_SCORE = String.raw`(?!\s*(?:%|percent|points?\b|pts\b|goals?\b|of\b|out\b|a half\b|and a\b|years?\b|feet\b|foot\b|inch|minutes?\b|mins?\b|dollars?\b|bucks\b|cents?\b|times\b|odds\b|to\s+\d))`;
const SERIES = String.raw`(?:(?:the|our|this|their|that)\s+)?(?:(?:season|all[- ]time|lifetime|head[- ]to[- ]head)\s+)?(?:series|match ?up|rivalry|head[- ]to[- ]head)`;
const SCOPE = String.raw`(?:all[- ]time|lifetime|overall|in the series|on the season|this year|this season|head[- ]to[- ]head)`;
const VERSUS = String.raw`(?:against|vs\.?|versus)`;

/** The sentence a match sits in, for the one-game check. */
function sentenceAround(text: string, at: number, end: number): string {
  const from = Math.max(text.lastIndexOf(".", at), text.lastIndexOf(";", at), text.lastIndexOf("!", at), text.lastIndexOf("?", at)) + 1;
  const stop = text.slice(end).search(/[.;!?]/);
  return text.slice(from, stop < 0 ? text.length : end + stop);
}

/**
 * The stated head-to-head record, or null. Reads "8 of 10" forms first, then score-style forms,
 * which need record context (beat / leads / is up / series / record / against / "N for M against").
 * A single game's score ("won 11 to 9 last night", "first to 11", "game to 21") and a total ("over
 * under 8.5") are never records: scores need two small whole numbers, no "last night" next to them,
 * and must not end on the game's target. When it could be either, there is no record.
 */
function findRecord(text: string): RawRecord | null {
  const r1 = new RegExp(
    String.raw`\b${NAME_RE}(?:\s+has|\s+have|\s+had)?\s+(?:already\s+|only\s+|usually\s+)?(won|wins?|beat|beats|beaten|lost|loses?)\s+(?:(?:to|against)\s+)?(?:${NAME_RE}\s+)?${NUM}\s+(?:of|out of|outta)\s+(?:the\s+|their\s+|our\s+|my\s+|his\s+|her\s+)?(?:last\s+|past\s+)?${NUM}(?:\s+(?:games?|times?|matches|rounds?))?(?:\s+(?:against|vs\.?|versus|with)\s+${NAME_RE})?`,
    "iu",
  );
  const m1 = r1.exec(text);
  if (m1) {
    const k = toNum(m1[4]);
    const games = toNum(m1[5]);
    if (k != null && games != null && games > 0 && k <= games && games <= 1000) {
      const opponent = m1[3] && toNum(m1[3]) == null ? m1[3] : m1[6];
      const lost = /^los/i.test(m1[2]);
      return { subject: m1[1], opponent, wins: lost ? games - k : k, games, verb: /^beat/i.test(m1[2]) ? "beat" : "won", at: m1.index, end: m1.index + m1[0].length };
    }
  }
  const r2 = new RegExp(String.raw`\b${NAME_RE}(?:\s+is|\s+are|\s+went|\s+am|\s+was|\s+has gone|\s+is up|\s+are up|\s+leads)?\s+(\d{1,3})\s*(?:-|–|and)\s*(\d{1,3})\s+(?:against|vs\.?|versus|on|over)\s+${NAME_RE}`, "iu");
  const m2 = r2.exec(text);
  if (m2) {
    const w = Number(m2[2]);
    const l = Number(m2[3]);
    if (w + l > 0 && w + l <= 1000) return { subject: m2[1], opponent: m2[4], wins: w, games: w + l, verb: "won", at: m2.index, end: m2.index + m2[0].length };
  }

  const oneGame = (m: RegExpExecArray) => ONE_GAME.test(sentenceAround(text, m.index, m.index + m[0].length));
  const target = TO_N.exec(text);
  const targetN = target ? Number(target[2]) : null;
  const made = (m: RegExpExecArray, subject: string, opponent: string | undefined, wins: number, games: number, verb: "won" | "beat" = "won", even = false): RawRecord => ({
    subject,
    ...(opponent ? { opponent } : {}),
    wins,
    games,
    verb,
    at: m.index,
    end: m.index + m[0].length,
    strict: true,
    ...(even ? { even } : {}),
  });

  // "TJ is 2 for 10 against AJ"
  const r3 = new RegExp(String.raw`\b${NAME_RE}(?:\s+is|\s+am|\s+was|\s+went|\s+has gone)?\s+(?:only\s+|just\s+)?(\d{1,3})\s+for\s+(?:(?:his|her|my|the|our)\s+)?(?:last\s+)?(\d{1,3})\s+${VERSUS}\s+${NAME_RE}`, "iu");
  const m3 = r3.exec(text);
  if (m3) {
    const k = Number(m3[2]);
    const games = Number(m3[3]);
    if (games > 0 && k <= games && games <= 1000) return made(m3, m3[1], m3[4], k, games);
  }

  // "AJ beat TJ 8 to 2", "AJ has beaten TJ 8-2": the winner's number first, both ten or under.
  const r4 = new RegExp(String.raw`\b${NAME_RE}(?:\s+has|\s+have|\s+had)?\s+(beat|beats|beaten)\s+${NAME_RE}\s+(\d{1,2})\s*(?:-|–|to)\s*(\d{1,2})\b${NOT_SCORE}`, "iu");
  const m4 = r4.exec(text);
  if (m4) {
    const w = Number(m4[4]);
    const l = Number(m4[5]);
    if (w > l && w <= 10 && w !== targetN && !oneGame(m4)) return made(m4, m4[1], m4[3], w, w + l, "beat");
  }

  // "he leads the series 6-4", "AJ leads TJ 6-4", "I'm up 7 to 3 all time"
  const r5 = new RegExp(
    String.raw`\b${NAME_RE}(?:\s+is|\s+am|\s+are)?\s+(?:leads?|leading|ahead|up)\s+(?:in\s+)?(?:(${SERIES})\s+|(?!(?:by|the|in|at|a|an|to|on|with|now)\s)${NAME_RE}\s+)?(\d{1,3})\s*(?:-|–|to|and)\s*(\d{1,3})\b${NOT_SCORE}(?:\s+(?:${VERSUS}|on|over)\s+${NAME_RE})?(?:\s+(?:in\s+)?(${SERIES}|${SCOPE}))?`,
    "iu",
  );
  const m5 = r5.exec(text);
  if (m5) {
    const w = Number(m5[4]);
    const l = Number(m5[5]);
    const opponent = m5[3] ?? m5[6];
    const series = Boolean(m5[2] || m5[7]);
    if (w > l && w + l <= 1000 && (series || (opponent && w !== targetN && !oneGame(m5)))) return made(m5, m5[1], opponent, w, w + l);
  }

  // "my record against Rohan is 3-7", "AJ's record is 6 and 4 vs TJ"
  const r6 = new RegExp(
    String.raw`(?<![\p{L}\p{N}])(?:(my|his|her)|${NAME_RE}['’]s)\s+(?:(?:lifetime|all[- ]time|career|overall|head[- ]to[- ]head)\s+)?record\s+(?:${VERSUS}\s+${NAME_RE}\s+)?(?:is\s+|of\s+|stands at\s+)?(\d{1,3})\s*(?:-|–|and)\s*(\d{1,3})\b${NOT_SCORE}(?:\s+${VERSUS}\s+${NAME_RE})?`,
    "iu",
  );
  const m6 = r6.exec(text);
  if (m6) {
    const w = Number(m6[4]);
    const l = Number(m6[5]);
    const subject = m6[1] ? ({ my: "me", his: "he", her: "she" } as Record<string, string>)[m6[1].toLowerCase()] : m6[2];
    if (w + l > 0 && w + l <= 1000) return made(m6, subject, m6[3] ?? m6[6], w, w + l);
  }
  // "AJ has a 6-4 record against TJ", "I have a 7-3 lead over him"
  const r7 = new RegExp(
    String.raw`\b${NAME_RE}\s+(?:has|have|had|holds?|with)\s+an?\s+(\d{1,3})\s*(?:-|–|and)\s*(\d{1,3})\s+(?:(?:lifetime|all[- ]time|career|overall|series|head[- ]to[- ]head)\s+)?(?:record|lead|edge)\b(?:\s+(?:${VERSUS}|over|on)\s+${NAME_RE})?`,
    "iu",
  );
  const m7 = r7.exec(text);
  if (m7) {
    const w = Number(m7[2]);
    const l = Number(m7[3]);
    if (w + l > 0 && w + l <= 1000) return made(m7, m7[1], m7[4], w, w + l);
  }

  // "I'm 3 and 7", "he's 6 and 4": spoken with "and", so never a height or a score.
  const r8 = new RegExp(String.raw`(?<![\p{L}\p{N}])(i['’]?m|i am|he['’]?s|she['’]?s|${NAME_RE}\s+(?:is|went|has gone))\s+(\d{1,2})\s+and\s+(\d{1,2})\b${NOT_SCORE}`, "iu");
  const m8 = r8.exec(text);
  if (m8) {
    const w = Number(m8[3]);
    const l = Number(m8[4]);
    const subject = m8[2] ?? (/^i/i.test(m8[1]) ? "me" : /^s/i.test(m8[1]) ? "she" : "he");
    if (w + l > 0 && !oneGame(m8)) return made(m8, subject, undefined, w, w + l);
  }

  // "we're 5 and 5", "the series is tied 3-3": level, so it is the same record whoever holds it.
  const r9 = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:we['’]?re|we are|${SERIES}\s+is)\s+(?:tied\s+|even\s+|split\s+)?(?:at\s+)?(\d{1,2})\s*(?:-|–|and)\s*(\d{1,2})\b${NOT_SCORE}`, "iu");
  const m9 = r9.exec(text);
  if (m9) {
    const w = Number(m9[1]);
    const l = Number(m9[2]);
    if (w === l && w > 0 && !oneGame(m9)) return made(m9, "we", undefined, w, w + l, "won", true);
  }
  return null;
}

// ---------------- clubs ----------------

type RawClub = { owner: string; club: string; at: number; end: number };

function findClubs(text: string, n: Names): RawClub[] {
  const out: RawClub[] = [];
  const CLUB = String.raw`(\p{Lu}[\p{L}'’.-]*(?:\s+\p{Lu}[\p{L}'’.-]*){0,2})`;
  const re = new RegExp(
    String.raw`(?<![\p{L}\p{N}])(?:(I['’]m|I am|I['’]ll be|I will be|I play as|I['’]m playing as)|${NAME_RE}(?:['’]s|\s+is playing as|\s+is|\s+plays as|\s+playing as|\s+picks|\s+picked|\s+takes|\s+took|\s+as|\s+uses|\s+mains))\s+(?:the\s+)?${CLUB}`,
    "gu",
  );
  for (const m of text.matchAll(re)) {
    const owner = m[1] ? "I" : m[2];
    if (!m[1] && !(nameOf(owner, n) || PRONOUN.has(owner.toLowerCase()))) continue;
    const words = m[3].split(/\s+/);
    // A club phrase stops at a person, and before the owner of the next "X is Y".
    let keep = words.length;
    for (let i = 0; i < words.length; i++) {
      if (n.known.some((k) => eq(k, words[i])) || NOT_NAME.has(words[i].toLowerCase())) {
        keep = i;
        break;
      }
    }
    const after = text.slice(m.index! + m[0].length);
    if (keep === words.length && keep > 1 && /^(?:['’]s|\s+(?:is|plays|as|picks|takes))\b/.test(after)) keep--;
    const club = words.slice(0, keep).join(" ");
    if (!club) continue;
    const end = m.index! + m[0].length;
    out.push({ owner, club, at: end - m[3].length, end: end - m[3].length + club.length });
  }
  // Speech-to-text often drops capitals: "he is barcelona" still counts when the club is a known one.
  const low = new RegExp(String.raw`(?<![\p{L}\p{N}])(?:(i['\u2019]?m|i am)|${NAME_RE}(?:['\u2019]s|\s+is|\s+plays as|\s+as))\s+(?:the\s+)?([\p{Ll}][\p{L}'\u2019.-]*(?:\s+[\p{Ll}][\p{L}'\u2019.-]*){0,2})`, "giu");
  for (let m = low.exec(text); m; m = low.exec(text)) {
    const owner = m[1] ? "I" : m[2];
    const start = m.index + m[0].length - m[3].length;
    // Only the club is consumed, so the next "i'm arsenal" is still read.
    low.lastIndex = start;
    if (!m[1] && !(nameOf(owner, n, true) || PRONOUN.has(owner.toLowerCase()))) continue;
    const words = m[3].split(/\s+/);
    for (let k = words.length; k >= 1; k--) {
      const cand = words.slice(0, k).join(" ").toLowerCase();
      const team = TEAMS.find((t) => t.name.toLowerCase() === cand || t.id === cand);
      if (!team) continue;
      if (!out.some((c) => c.at === start)) out.push({ owner, club: words.slice(0, k).map(cap).join(" "), at: start, end: start + cand.length });
      low.lastIndex = start + cand.length;
      break;
    }
  }
  out.sort((a, b) => a.at - b.at);
  return out;
}

// ---------------- modifiers ----------------

const DISADVANTAGE =
  /\b((?:on|with|using) (?:only )?one (?:foot|leg|hand|arm|eye)|one[- ](?:handed|footed|legged)|blind ?folded|(?:with (?:his|her|my|their) )?eyes closed|(?:(?:with|using) )?(?:his|her|my|their|the) (?:off|weak|wrong|left|non-?dominant) (?:hand|foot)|(?:(?:with|using) )?(?:his|her|my|their|the) (?:other|opposite) hand|off[- ]?hand(?:ed)?|left[- ]?handed|(?:wrong|opposite|weak)[- ]handed|no (?:dribbling|dribbles?|jumping|jump shots?|threes|three[- ]pointers|layups|dunks|dunking|running|backhands?|power[- ]?ups|items)|without (?:dribbling|jumping|looking|shoes|(?:his|her|my|their) glasses)|can(?:'t|not|t) (?:dribble|jump|run|use (?:his|her|my|their) (?:right|left|dominant|strong|good) (?:hand|foot))|(?:on )?no sleep|sleep deprived|out of shape|injured|on crutches|hung ?over|drunk|exhausted|tired|sick|rusty|out of practice|jet ?lagged|barefoot|no shoes|sitting down|on (?:his|her|my|their) knees|with a (?:weak|weaker|bad|worse|terrible|worst) (?:club|team|squad|character|deck|controller)|(?:a )?(?:sprained|broken|hurt|bad|sore) (?:ankle|knee|wrist|back|arm|leg|shoulder|finger|foot))\b/i;
const ADVANTAGE =
  /\b((?:\d+(?:\.\d+)?|a|an|one|two|three|four|five|six) (?:inch(?:es)?|cm|feet|foot|ft|pounds?|lbs?|kg|years?) (?:taller|bigger|heavier|older|longer)|(?:a )?head start|home[- ](?:court|field|turf)(?: advantage)?|fresh legs|well[- ]rested|fully rested|warmed up|(?:has |have )?been practicing|practices every day|on a (?:hot|winning) streak|plays? in a league|played (?:in )?(?:college|varsity|d1)|semi-?pro|with a (?:better|stronger|stacked) (?:club|team|squad|deck))\b/i;
const VAGUE = /\b(how (tall|fast|quick|good|strong|big)|taller|faster|quicker|stronger|bigger|way better|much better|better than|more skilled|more athletic|height|speed|skill level)\b/i;

/** "I usually win", "he always beats me", "she never loses to him": an edge with no number. */
const HABIT =
  /\b(?:(?:usually|always|never|normally|typically|generally|mostly|rarely|almost always|nearly always|hardly ever|pretty much always)\s+(?:wins?|beats?|loses?|lost|destroys?|smokes?|crush(?:es)?|owns?|kills?|dominates?)|(?:wins?|beats?\s+\S+|loses?(?:\s+to\s+\S+)?)\s+(?:every time|every single time|most of the time|all the time|more often than not|most times))\b/i;

/** Plural nouns that name a side made of several people. */
const GROUP_NOUN = new Set(
  (
    "guys boys girls kids men women ladies gals dudes bros lads fellas gents parents dads moms adults teens seniors juniors freshmen sophomores rookies vets veterans newbies " +
    "shirts skins roommates housemates cousins brothers sisters siblings coworkers neighbors friends people players starters bench squad crew family elders youngsters " +
    "husbands wives boyfriends girlfriends couples staff interns managers engineers teachers students alumni locals visitors grownups olds youngs"
  ).split(" "),
);
const GROUP_DET = /^(the|team|our|their|those|these)$/;
const GROUP_ADJ = new Set("old older young younger big little tall short new married single other good bad fast slow east west north south upstairs downstairs".split(" "));

function skillWordOf(m: string): string {
  const l = m.toLowerCase();
  if (/tall|height/.test(l)) return "height";
  if (/fast|quick|speed/.test(l)) return "speed";
  if (/strong|big/.test(l)) return "size";
  return "skill";
}

/** Single-word tests for "this lowercase word is an activity, a chore or a handicap, not a name". */
let wordRes: RegExp[] | null = null;
const wordPatterns = (): RegExp[] => (wordRes ??= [...ACTIVITIES.map(([, re]) => re), CHORES, DISADVANTAGE, ADVANTAGE, VAGUE]);

type Clause = { text: string; at: number };
function clauses(text: string): Clause[] {
  const out: Clause[] = [];
  const re = /[^,.;!?]+/g;
  for (const m of text.matchAll(re)) {
    // "..., but now he is on one foot" inside one comma-free stretch still splits at "but".
    let at = m.index!;
    for (const part of m[0].split(/\s+(?=but\b)/i)) {
      if (part.trim()) out.push({ text: part, at });
      at += part.length + 1;
    }
  }
  return out;
}

// ---------------- stake ----------------

function findStake(text: string): VoiceStake | null {
  let m = /\b(\d{1,5})\s*cents?\b|\ba (quarter|penny|nickel|dime)\b/i.exec(text);
  if (m) return { type: "CENTS", amount: m[1] ? Number(m[1]) : ({ quarter: 25, penny: 1, nickel: 5, dime: 10 } as Record<string, number>)[m[2].toLowerCase()] };
  // The contract has no dollar stake: a dollar amount becomes the same IOU in cents.
  m = /\$\s?(\d{1,4})(?:\.(\d{2}))?|\b(\d{1,4})\s*(?:dollars?|bucks)\b/i.exec(text);
  if (m) {
    const cents = Math.round(Number(m[1] ?? m[3]) * 100 + Number(m[2] ?? 0));
    if (cents > 0) return { type: "CENTS", amount: Math.min(100000, cents) };
  }
  // "We bet 20 that the Cavs win", "bet you 50 on it", "loser pays 10": a bare number staked is dollars.
  m = /\b(?:bet|bets|betting|wager|put|puts)\s+(?:you\s+|him\s+|her\s+|them\s+)?\$?(\d{1,4})(?:\.(\d{2}))?\s+(?=(?:that|on|says|if|whether)\b)|\b(?:loser|losers|whoever loses)\s+(?:pays?|owes?|gives?)\s+(?:the winner\s+|me\s+|him\s+|her\s+)?\$?(\d{1,4})(?=\s*(?:$|[.,!;]|each\b|bucks\b|dollars\b))/i.exec(text);
  if (m) {
    const cents = Math.round(Number(m[1] ?? m[3]) * 100 + Number(m[2] ?? 0));
    if (cents > 0) return { type: "CENTS", amount: Math.min(100000, cents) };
  }
  m = new RegExp(String.raw`\b(?:loser|losers) (?:buys?|pays? for|owes?|gets?|covers?)\s+(?:the |a |${NUM}\s+)?(?:winner\s+)?(?:a |the )?(dinner|lunch|breakfast|brunch|meals?|drinks?|beers?|coffee|food|tacos|pizza|wings|burritos?)\b`, "i").exec(text);
  if (m) return { type: "MEALS", amount: Math.max(1, toNum(m[1]) ?? 1) };
  m = /\bfor (?:a |the )?(dinner|lunch|breakfast|a meal|drinks|a beer|coffee)\b/i.exec(text);
  if (m) return { type: "MEALS", amount: 1 };
  if (/\bbragging rights\b/i.test(text)) return { type: "BRAGGING" };
  m = /\b(?:for|stake(?:s)? (?:is|are|of)?|bet(?:ting)?)\s+(\d{1,5})\s*(?:points|pts)\b|\b(\d{1,5})\s*(?:points|pts) (?:on it|on this|each|a side)\b/i.exec(text);
  if (m) return { type: "POINTS", amount: Number(m[1] ?? m[2]) };
  return findCustomStake(text);
}

/**
 * Anything else at stake, in the speaker's words: "loser washes my car", "winner picks the movie",
 * "whoever loses has to post about it". Runs only after points, meals, cents and money found nothing,
 * so those readings never change. The label is the clause from "loser" / "winner" to the next
 * punctuation, at most 60 characters.
 */
const CUSTOM_STAKE_RE = new RegExp(
  String.raw`\b(?:(?:the\s+)?losers?|whoever\s+loses|(?:the\s+)?winners?|whoever\s+wins)\s+` +
    String.raw`(?:(?:has|have|gets?|got|needs?)\s+to|must|gotta|will|owes?|buys?|pays?|picks?|chooses?|decides?|gets?|washes|wash|cleans?|cooks?|does|do|posts?|wears?|shaves?|carries|carry|drives?|takes?|makes?|runs?|sings?|gives?|mows?|walks?|drinks?|eats?)\b[^.,;!?\n]*`,
  "i",
);
function findCustomStake(text: string): VoiceStake | null {
  const m = CUSTOM_STAKE_RE.exec(text);
  if (!m) return null;
  let clause = m[0].replace(/\s+/g, " ").trim().replace(/^the\s+/i, "");
  // A number of points said this way is a points stake the rules above did not read: not a favor.
  if (/\b\d+\s*(?:points|pts)\b|\bbragging\b/i.test(clause)) return null;
  if ([...clause].length > STAKE_LABEL_MAX) clause = [...clause].slice(0, STAKE_LABEL_MAX + 1).join("").replace(/\s+\S*$/, "");
  const label = cleanStakeLabel(clause.charAt(0).toUpperCase() + clause.slice(1));
  // "Loser pays" alone names no thing.
  return label && label.split(" ").length >= 3 ? { type: "CUSTOM", label } : null;
}

// ---------------- an agreed price ----------------

function findUserPrice(text: string, sides: VoiceSide[], n: Names): { on: string; chance: number } | null {
  if (sides.length !== 2) return null;
  const labelFor = (who: string | null) => (who ? sides.find((s) => peopleOn(s).some((p) => eq(p, who)))?.label ?? null : null);
  // "AJ is 70 percent to win", "I'm a 60% favorite", "call it 65% for TJ"
  let m = new RegExp(String.raw`\b${NAME_RE}(?:['’]m|['’]s|\s+is|\s+am|\s+at)\s+(?:a\s+|at\s+|about\s+)?(\d{1,2})\s?(?:%|percent)(?!\s+(?:from|on|of|shooter|shooting))`, "iu").exec(text);
  if (m) {
    const on = labelFor(nameOf(m[1], n));
    if (on) return { on, chance: Number(m[2]) / 100 };
  }
  m = new RegExp(String.raw`\b(\d{1,2})\s?(?:%|percent)\s+(?:chance\s+)?(?:for|on)\s+${NAME_RE}`, "iu").exec(text);
  if (m) {
    const on = labelFor(nameOf(m[2], n));
    if (on) return { on, chance: Number(m[1]) / 100 };
  }
  // "call it 60/40": the first side gets the first number.
  m = /\b(?:call it|make it|set it at|odds (?:are|of)|split)\s+(\d{1,2})\s?(?:\/|-|\s)\s?(\d{1,2})\b/i.exec(text);
  if (m && Number(m[1]) + Number(m[2]) === 100) return { on: sides[0].label, chance: Number(m[1]) / 100 };
  return null;
}

// ---------------- names speech-to-text left in lowercase ----------------

const STRONG_VS = /^(vs|v|versus|against)$/;
const WEAK_VS = /^(play|plays|playing|played|face|faces|facing)$/;
const BEAT_WORD = /^(beat|beats|beaten|beating|destroy|destroys|destroyed|smoke|smokes|smoked|crush|crushes|crushed|defeat|defeats|defeated)$/;
const SKIP_BACK = /^(are|is|am|be|will|were|was|can|could|would|gonna|has|have|had|always|usually|just|already|only|totally|easily|to|going|should|might|ever|never|finally)$/;
const AFTER_PAIR = /^(are|is|playing|play|1v1|2v2|to|in|at|first|game|race|racing|going|for|best)$/;
const DOES = /^(do|does|finish|eat|make|beat|win|show|get|go|be|score|hit|run|take|wash|clean|text|call|ask|say|cry|drink|chug|pass|fail|quit|last|survive|sleep|wake|arrive|come|bring|pay|lose|finally|ever|actually|really)$/;

/**
 * Lowercase words that are names because of where they sit: next to a "vs", on either side of
 * "beat", joined to "me" / "I", or holding a record. Returned in display form, to be matched like
 * friends for the rest of the parse. Capitalized and known names are already read; nothing here
 * touches them.
 */
function discoverNames(text: string, n: Names): string[] {
  const toks = tokenize(text);
  if (!toks.length) return [];
  const found = new Map<string, string>();
  const key = (t: Tok) => t.l.replace(/'s$/, "");
  const cand = (t: Tok | undefined) => (t ? found.get(key(t)) ?? candidateName(t.w, n) : null);
  const isPerson = (t: Tok | undefined) => Boolean(t && (nameOf(t.w, n) || found.has(key(t))));
  const personish = (t: Tok | undefined) => Boolean(t && (isPerson(t) || PRONOUN.has(t.l) || cand(t)));
  const take = (t: Tok | undefined) => {
    const c = t ? candidateName(t.w, n) : null;
    if (c && t) found.set(key(t), c);
  };
  const back = (i: number) => {
    let j = i - 1;
    while (j >= 0 && SKIP_BACK.test(toks[j].l)) j--;
    return j;
  };
  const chain = (i: number, dir: 1 | -1): Tok[] => {
    const got: Tok[] = [];
    let expectName = true;
    for (let j = i; j >= 0 && j < toks.length; j += dir) {
      const t = toks[j];
      if (JOIN.has(t.l)) {
        if (expectName) break;
        expectName = true;
        continue;
      }
      if (!expectName || !(isPerson(t) || cand(t))) break;
      got.push(t);
      expectName = false;
    }
    return got;
  };
  const rec = findRecord(text);
  for (let pass = 0; pass < 2; pass++) {
    toks.forEach((t, i) => {
      const L = toks[back(i)];
      const R = toks[i + 1];
      if (STRONG_VS.test(t.l)) {
        chain(back(i), -1).forEach(take);
        chain(i + 1, 1).forEach(take);
      } else if (WEAK_VS.test(t.l)) {
        const after = toks[i + 2];
        if (isPerson(L) && cand(R) && (!after || !/^[\p{Ll}]/u.test(after.w) || AFTER_PAIR.test(after.l) || NOT_NAME.has(after.l) || JOIN.has(after.l))) take(R);
        else if (cand(L) && isPerson(R)) take(L);
        else if (cand(L) && cand(R) && (!after || AFTER_PAIR.test(after.l))) [L, R].forEach(take);
      } else if (BEAT_WORD.test(t.l)) {
        if (cand(L) && personish(R)) take(L);
        if (cand(R) && personish(L)) take(R);
      } else if (t.l === "lost" && R?.l === "to") {
        if (cand(toks[i + 2]) && personish(L)) take(toks[i + 2]);
        if (cand(L) && personish(toks[i + 2])) take(L);
      } else if (JOIN.has(t.l)) {
        const A = toks[i - 1];
        const meA = Boolean(A && /^(me|i|myself)$/.test(A.l));
        const meR = Boolean(R && /^(me|i|myself)$/.test(R.l));
        if (meA && cand(R)) take(R);
        else if (meR && cand(A)) take(A);
        else if ((cand(A) || isPerson(A)) && (cand(R) || isPerson(R)) && !meA && !meR) {
          const after = toks[i + 2];
          if ((after && AFTER_PAIR.test(after.l)) || (i === 1 && !after)) [A, R].forEach(take);
        }
      } else if (t.l === "or") {
        // "who wins sam or alex", "sam or alex"
        const A = toks[i - 1];
        const asked = /^(wins?|winner|better|faster|first)$/.test(toks[i - 2]?.l ?? "") || (i === 1 && !toks[i + 2]);
        if (asked && (cand(A) || isPerson(A)) && (cand(R) || isPerson(R))) [A, R].forEach(take);
      }
    });
    if (rec) {
      for (const w of [rec.subject, rec.opponent]) {
        const c = w ? candidateName(w, n) : null;
        if (c && w) found.set(w.toLowerCase().replace(/\u2019/g, "'").replace(/'s$/, ""), c);
      }
    }
  }
  // "bet aj can't eat 10 wings", "will ben do the dishes by 8"
  const first = toks[0]?.l === "i" ? 1 : 0;
  if (toks[first]?.l === "bet") {
    const at = toks[first + 1]?.l === "that" ? first + 2 : first + 1;
    if (/^(can't|cant|cannot|can|will|won't|wont|doesn't|does|isn't|is|never|finally)$/.test(toks[at + 1]?.l ?? "")) take(toks[at]);
  } else if (/^(will|does|can|could|did|is)$/.test(toks[0]?.l ?? "") && DOES.test(toks[2]?.l ?? "")) take(toks[1]);
  return [...found.values()];
}

// ---------------- extraction ----------------

function extractFacts(raw: string, n: Names, opts: { lenient?: boolean; answered?: boolean; team?: TeamRead | null } = {}): Facts {
  // A team read (lib/voice/teams.ts) with both sides known fixes the sides; the rest is read around it.
  const team = opts.team && opts.team.sides.length >= 2 ? opts.team : null;
  const f = blank();
  const text = raw;
  const toks = tokenize(text);
  const meSaid = toks.some((t) => ME.has(t.l));

  // ---- activity ----
  for (const [id, re] of ACTIVITIES) {
    const m = re.exec(text);
    if (m) {
      f.activity = id;
      f.activitySaid = m[0];
      break;
    }
  }

  // "a game called Trashketball ... you throw a tennis ball": the game is its own, not tennis.
  if (/\b(?:made up|invented|came up with|our own)\s+(?:a\s+|this\s+)?game\b|\bgame\s+(?:called|named|we call)\s+\S/i.test(text)) {
    f.activity = "custom";
    f.activitySaid = null;
  }

  // ---- parlay ----
  const parlay = /\bparlay\b/i.test(text);
  if (parlay) {
    const body = text.replace(/^.*?\bparlay\b\s*(?:of|:|,|-)?\s*/i, "");
    const VERB = String.raw`(?:beat|beats|defeats?|over|wins? (?:against|over|vs\.?))`;
    const AUX = String.raw`(?:will |can |to |is going to |gonna )?`;
    const re = new RegExp(String.raw`${NAME_RE}\s+${AUX}${VERB}\s+${NAME_RE}(.*?)(?=\s+(?:and|then|plus)\s+[\p{L}'’]+\s+${AUX}${VERB}\s|\s*[,;+]|$)`, "giu");
    const legs: Leg[] = [];
    for (const m of body.matchAll(re)) {
      const a = nameOf(m[1], n);
      const b = nameOf(m[2], n);
      if (!a || !b || eq(a, b)) continue;
      const rest = m[3].replace(/[.!?\s]+$/, "").trim();
      const to = /\bto (\d{1,3})\b/i.exec(rest);
      legs.push({ a, b, n: to ? Number(to[1]) : null, rest });
    }
    if (legs.length >= 2) {
      f.legs = legs.slice(0, 6);
      f.activity = "custom";
      f.game = "parlay";
      f.sides = uniq(f.legs.flatMap((l) => [l.a, l.b])).map((p) => ({ label: p }));
      f.specs = f.legs.map((l) => ({
        t: "raw" as const,
        line: {
          market_type: "moneyline" as const,
          label: l.n != null ? `${l.a} beats ${l.b}, first to ${l.n}` : `${l.a} beats ${l.b}${l.rest ? ` ${l.rest}` : ""}`,
          line: l.n,
          sides: [{ label: l.a, chance: 0.5 }, { label: l.b, chance: 0.5 }],
          unit: l.n != null ? "points" : "winner",
        },
      }));
      f.stake = findStake(text);
      return f;
    }
  }

  // ---- clubs (found first so a club is never read as a person) ----
  const inSpan = (at: number) => Boolean(team?.spans.some(([a, b]) => at >= a && at < b));
  const onTeams = (p: string) => Boolean(team?.sides.some((s) => peopleOn(s).some((x) => eq(x, p))));
  // "Team RH is Roshan and Hitesh" is a roster, not Roshan as a club; a person on a team is never a club.
  const clubs = findClubs(text, n).filter((c) => !team || (!inSpan(c.at) && !onTeams(c.club.split(" ")[0])));
  const inClub = (t: Tok) => clubs.some((c) => t.at >= c.at && t.end <= c.end);
  const person = (t: Tok | undefined) => (t && !inClub(t) ? nameOf(t.w, n, opts.lenient) : null);
  /** The most recent person named before a pronoun, other than the user. */
  const antecedent = (at: number): string | null => {
    for (let i = toks.length - 1; i >= 0; i--) {
      if (toks[i].at >= at) continue;
      const p = person(toks[i]);
      if (p && !eq(p, n.me)) return p;
    }
    return null;
  };
  const who = (word: string, at: number): string | null => (/^(we|us)$/i.test(word) ? n.me : null) ?? nameOf(word, n, opts.lenient) ?? (PRONOUN.has(word.toLowerCase().replace(/’/g, "'")) ? antecedent(at) : null);

  // ---- record ----
  // "Rohan has won 120 of 200, Nihal 15 of 50": each player's own record is context for the estimate
  // (lib/voice/context.ts), not one head-to-head record.
  const rec = team && personalRecords(text, team.sides.flatMap(peopleOn)) >= 2 ? null : findRecord(text);

  // ---- sides ----
  let sides: VoiceSide[] = [];
  let explicit = false;
  const add = (p: string | null | undefined) => {
    if (p && !team && !hasPerson(sides, p)) sides.push({ label: p });
  };
  /** Walk names joined by "and" away from index i (dir -1 or +1). */
  const VS_WORD = /^(vs|v|versus|against|playing|play|plays|facing|face)$/;
  const AUX_WORD = /^(are|is|am|be|will|were|was)$/;
  const loosePerson = (t: Tok | undefined) => (t && !inClub(t) ? nameOf(t.w, n, true) : null);
  /** Where the left team of a "vs" ends: just before it, skipping "are" / "will be". */
  const leftOf = (i: number) => {
    let j = i - 1;
    while (j >= 0 && AUX_WORD.test(toks[j].l)) j--;
    return j;
  };
  const walk = (i: number, dir: 1 | -1, pick: (t: Tok | undefined) => string | null = person): string[] => {
    const names: string[] = [];
    let expectName = true;
    for (let j = i; j >= 0 && j < toks.length; j += dir) {
      const t = toks[j];
      if (JOIN.has(t.l)) {
        if (expectName) break;
        expectName = true;
        continue;
      }
      if (!expectName) break;
      const p = pick(t);
      if (!p) break;
      names.push(p);
      expectName = false;
    }
    return dir === -1 ? names.reverse() : names;
  };
  // Next to a "vs" a lowercase word is still a name ("me vs rohan").
  const pickFor = (i: number) => (/^(vs|v|versus|against)$/.test(toks[i].l) ? loosePerson : person);
  // ---- group sides: "the boys vs the girls", "team akhil vs team tj", "old guys against young guys" ----
  const given = (n.given ?? n.known).map((k) => k.toLowerCase());
  const plainWord = (t: Tok | undefined): t is Tok => Boolean(t && /^\p{L}[\p{L}'-]*$/u.test(t.w) && !ME.has(t.l) && !PRONOUN.has(t.l) && !(t.l in NUM_WORDS) && !inClub(t));
  const freeWord = (t: Tok) => t.l.length >= 3 && !NOT_NAME.has(t.l) && !LOW_STOP.has(t.l) && !wordPatterns().some((re) => re.test(t.l));
  const groupMod = (t: Tok | undefined, det: boolean): t is Tok => plainWord(t) && !GROUP_NOUN.has(t.l) && (GROUP_ADJ.has(t.l) || (det && freeWord(t) && !given.includes(t.l)));
  const groupLabel = (ws: Tok[]) => cap(ws.map((t) => t.w).join(" "));
  const teamSide = (t: Tok | undefined): VoiceSide | null => {
    if (!t || !/^[\p{L}\p{N}_][\p{L}\p{N}_'-]*$/u.test(t.w) || ME.has(t.l) || PRONOUN.has(t.l)) return null;
    const p = given.includes(t.l.replace(/'s$/, "")) || /^\p{Lu}/u.test(t.w) ? nameOf(t.w, n) : null;
    return p ? { label: `Team ${p}`, members: [p] } : { label: `Team ${t.w.length <= 2 ? t.w.toUpperCase() : cap(t.w)}` };
  };
  /** The group named right after token i ("the girls", "young guys", "team tj"), or null. */
  const groupAfter = (i: number): VoiceSide | null => {
    let j = i + 1;
    const det = toks[j] && GROUP_DET.test(toks[j].l) ? toks[j++] : null;
    if (det?.l === "team") return teamSide(toks[j]);
    const ws: Tok[] = [];
    while (ws.length < 3 && plainWord(toks[j])) {
      const t = toks[j];
      if (GROUP_NOUN.has(t.l)) {
        ws.push(t);
        return { label: groupLabel(det ? [det, ...ws] : ws) };
      }
      if (!groupMod(t, Boolean(det))) break;
      ws.push(t);
      j++;
    }
    // "the engineers", "the rock": a head that is not a listed group noun needs the article.
    while (ws.length && !freeWord(ws[ws.length - 1])) ws.pop();
    return det && ws.length ? { label: groupLabel([det, ...ws]) } : null;
  };
  /** The group named just before token i (the "vs"), or null. */
  const groupBefore = (i: number): VoiceSide | null => {
    let j = leftOf(i);
    const head = toks[j];
    if (!head) return null;
    if (toks[j - 1]?.l === "team") return teamSide(head);
    if (!plainWord(head)) return null;
    const listed = GROUP_NOUN.has(head.l);
    if (!listed && !freeWord(head)) return null;
    const ws: Tok[] = [head];
    j--;
    // Without an article only plain adjectives join ("old guys"); with one, any free word does.
    const span: Tok[] = [];
    while (span.length < 2 && groupMod(toks[j - span.length], true)) span.push(toks[j - span.length]);
    const det = toks[j - span.length] && GROUP_DET.test(toks[j - span.length].l) && toks[j - span.length].l !== "team" ? toks[j - span.length] : null;
    if (det) ws.unshift(...span.slice().reverse());
    else for (const t of span) {
      if (!GROUP_ADJ.has(t.l)) break;
      ws.unshift(t);
    }
    if (!listed && !det) return null;
    return { label: groupLabel(det ? [det, ...ws] : ws) };
  };
  let grouped = false;
  for (let i = 0; i < toks.length && !grouped && !team; i++) {
    if (!/^(vs|v|versus|against)$/.test(toks[i].l)) continue;
    const gL = groupBefore(i);
    const gR = groupAfter(i);
    if (!gL && !gR) continue;
    const pL = gL ? [] : walk(leftOf(i), -1, pickFor(i));
    const pR = gR ? [] : walk(i + 1, 1, pickFor(i));
    const L = gL ?? (pL.length ? sideOf(pL, n.me) : null);
    const R = gR ?? (pR.length ? sideOf(pR, n.me) : null);
    if (!L || !R || eq(L.label, R.label)) continue;
    sides = [L, R];
    grouped = true;
    explicit = true;
  }
  /** The group side a record's subject names: "the girls won 8 of 10", "young guys are up 6-4". */
  const groupSideAt = (word: string, end: number): VoiceSide | null => {
    if (!grouped) return null;
    const upto = text.slice(0, end).toLowerCase();
    const bare = (sd: VoiceSide) => sd.label.toLowerCase().replace(/^the /, "");
    const whole = sides.filter((sd) => !sd.members && upto.endsWith(bare(sd)));
    if (whole.length === 1) return whole[0];
    const w = word.toLowerCase().replace(/'s$/, "");
    const tail = sides.filter((sd) => !sd.members && bare(sd).split(" ").pop() === w);
    return tail.length === 1 ? tail[0] : null;
  };

  const vsIdx = grouped || team ? -1 : toks.findIndex((t, i) => VS_WORD.test(t.l) && walk(leftOf(i), -1, pickFor(i)).length > 0 && walk(i + 1, 1, pickFor(i)).length > 0);
  const teamCue = new RegExp(String.raw`${NAME_RE}\s+(?:and|&)\s+${NAME_RE}\s+(?:are|is|will be|['’]re)\s+(?:a |on a |on the same |one |the same )?team`, "iu").exec(text);
  if (team) {
    sides = team.sides.map((s) => ({ ...s }));
    explicit = true;
  } else if (grouped) {
    // sides are set
  } else if (vsIdx >= 0) {
    sides = [sideOf(walk(leftOf(vsIdx), -1, pickFor(vsIdx)), n.me), sideOf(walk(vsIdx + 1, 1, pickFor(vsIdx)), n.me)];
    explicit = true;
  } else if (teamCue && nameOf(teamCue[1], n, opts.lenient) && nameOf(teamCue[2], n, opts.lenient)) {
    sides = [sideOf([nameOf(teamCue[1], n, opts.lenient)!, nameOf(teamCue[2], n, opts.lenient)!], n.me)];
    const ag = toks.findIndex((t) => VS_WORD.test(t.l));
    const other = ag >= 0 ? walk(ag + 1, 1, pickFor(ag)).filter((p) => !hasPerson(sides, p)) : [];
    if (other.length) sides.push(sideOf(other, n.me));
    explicit = true;
  } else {
    // Runs of names: "me or AJ", "me, AJ, Rishi, and TJ", "me and TJ".
    let best: { names: string[]; seps: Set<string> } | null = null;
    for (let i = 0; i < toks.length; i++) {
      if (!person(toks[i])) continue;
      const names = [person(toks[i])!];
      const seps = new Set<string>();
      let j = i + 1;
      for (;;) {
        let k = j;
        const local: string[] = [];
        while (k < toks.length && (toks[k].l === "," || toks[k].l === "or" || JOIN.has(toks[k].l))) local.push(toks[k++].l);
        const p = local.length ? person(toks[k]) : null;
        if (!p) break;
        local.forEach((s) => seps.add(s));
        names.push(p);
        j = k + 1;
      }
      const un = uniq(names);
      if (un.length >= 2 && (!best || un.length > best.names.length)) best = { names: un, seps };
      i = j - 1;
    }
    const twoVtwo = /\b(2\s?v\s?2|two on two|doubles)\b/i.test(text);
    if (best) {
      const pairOnly = best.names.length === 2 && !best.seps.has("or") && !best.seps.has(",");
      if (pairOnly && twoVtwo) sides = [sideOf(best.names, n.me)];
      else sides = best.names.map((p) => ({ label: p }));
      explicit = true;
    }
  }
  const explicitSides = explicit;
  if (rec && !grouped && !rec.even) {
    const subj = who(rec.subject, rec.at);
    const opp = rec.opponent ? who(rec.opponent, rec.at + 1) : null;
    add(subj);
    add(opp);
  }
  // "we're 5 and 5": the user is one of the two.
  if (rec?.even && sides.length < 2) add(n.me);
  // "can he beat me", "I'll beat TJ"
  for (const m of text.matchAll(new RegExp(String.raw`${NAME_RE}\s+(?:can |could |will |would |gonna |is going to )?(?:beat|beats|beating|destroy|destroys|smoke|smokes|crush|crushes)\s+${NAME_RE}`, "giu"))) {
    if (sides.length >= 2 && explicitSides) break;
    const a = who(m[1], m.index!);
    const b = who(m[2], m.index! + m[0].length - m[2].length);
    if (a && b && !eq(a, b)) {
      add(a);
      add(b);
    }
  }
  for (const c of clubs) if (!PRONOUN.has(c.owner.toLowerCase().replace(/’/g, "'"))) add(nameOf(c.owner, n));
  for (const m of text.matchAll(new RegExp(String.raw`\b(?:against|versus|vs\.?|with)\s+${NAME_RE}`, "giu"))) {
    if (sides.length >= 2) break;
    add(person(toks.find((t) => t.at === m.index! + m[0].length - m[1].length)));
  }
  // The person a yes/no question is about: "Will Rishi do the dishes by 8".
  const question = /^(will|does|do|is|are|can|could|would|did|has|have)\b/i.test(text);
  if (question && sides.length === 0) add(person(toks[1]) ?? person(toks[2]));
  // "Bet AJ can't eat 10 wings in 5 minutes": a yes/no about one person.
  const claim = new RegExp(String.raw`^(?:i\s+)?bet(?:\s+that)?\s+(${NAME_RE}\s+(?:can't|cannot|can|will|won't|doesn't|does|isn't|is|never|finally)\s+.+?)[.?!]*$`, "iu").exec(text);
  if (claim && sides.length === 0) add(nameOf(claim[2], n));
  // Two people in the sentence and no clearer cue: they are the two sides ("AJ is taller than me, to 21").
  if (sides.length < 2) {
    const mentioned = uniq(toks.map((t) => person(t)).filter((p): p is string => Boolean(p)));
    const extra = mentioned.filter((p) => !hasPerson(sides, p));
    if (sides.length + extra.length === 2 && !sides.some((s) => s.members)) extra.forEach(add);
  }
  if (!explicitSides && sides.length >= 2 && hasPerson(sides, n.me)) {
    const mine = sides.find((s) => peopleOn(s).some((p) => eq(p, n.me)))!;
    sides = [mine, ...sides.filter((s) => s !== mine)];
  }
  f.sides = sides.slice(0, 8);
  if (meSaid && hasPerson(f.sides, n.me)) f.fromMe.add(n.me);

  // ---- record, on the sides ----
  if (rec) {
    const isPronoun = PRONOUN.has(rec.subject.toLowerCase().replace(/’/g, "'"));
    const groupSubj = groupSideAt(rec.subject, rec.at + rec.subject.length);
    let subj = groupSubj?.label ?? who(rec.subject, rec.at);
    let wins = rec.wins;
    let verb = rec.verb;
    const said = rec.opponent ? who(rec.opponent, rec.at + 1) : null;
    // A level record belongs to both sides: put it on the user's, or on the first.
    if (rec.even) subj = f.sides.length ? (f.sides.find((s) => peopleOn(s).some((p) => eq(p, n.me))) ?? f.sides[0]).label : null;
    // "he leads the series 6-4" before anyone is named: with the user on one side, "he" is the other.
    if (!subj && rec.strict && isPronoun && !said && f.sides.length === 2 && hasPerson(f.sides, n.me)) subj = f.sides.find((s) => !peopleOn(s).some((p) => eq(p, n.me)))?.label ?? null;
    // A group's record names the side ("the girls"), never one person on it.
    if (grouped && subj && !groupSubj && !rec.even && !hasPerson(f.sides, subj)) subj = null;
    // "he beat me 7 of 10" with nobody for "he" yet: the record is the other side's, or my losses.
    if (!subj && said && PRONOUN.has(rec.subject.toLowerCase().replace(/’/g, "'"))) {
      const other = f.sides.find((s) => !peopleOn(s).some((p) => eq(p, said)));
      if (other) subj = peopleOn(other)[0];
      else {
        subj = said;
        wins = rec.games - rec.wins;
        verb = "won";
      }
    }
    // A score-style record is only kept for someone on the bet; "8 of 10" forms fall back to the first side.
    if (!rec.strict && !(grouped && !groupSubj)) subj ??= f.sides[0]?.label ?? null;
    if (subj && rec.strict && !f.sides.some((s) => eq(s.label, subj!) || peopleOn(s).some((p) => eq(p, subj!)))) subj = null;
    if (!subj && rec.strict && isPronoun && f.sides.length < 2) f.pendingRecord = { wins: rec.wins, games: rec.games };
    if (subj) {
      const holder = subj;
      const groupOpp = grouped ? f.sides.find((s) => !eq(s.label, holder) && !peopleOn(s).some((p) => eq(p, holder)))?.label ?? null : null;
      const opp = groupOpp ?? said ?? (f.sides.length === 2 ? peopleOn(f.sides.find((s) => !peopleOn(s).some((p) => eq(p, holder))) ?? f.sides[1])[0] : null);
      f.record = { name: holder, wins, games: rec.games, ...(opp && !eq(opp, holder) ? { opponent: opp } : {}) };
      f.verb = verb;
    }
  }

  // ---- club labels ----
  const named = clubs.filter((c) => !PRONOUN.has(c.owner.toLowerCase().replace(/’/g, "'")));
  const teamOf = new Map<RawClub, string>();
  for (const c of named) {
    const p = nameOf(c.owner, n);
    if (p) teamOf.set(c, p);
  }
  for (const c of clubs) {
    if (teamOf.has(c)) continue;
    const taken = new Set([...teamOf.values()].map((v) => v.toLowerCase()));
    const open = f.sides.flatMap(peopleOn).filter((p) => !taken.has(p.toLowerCase()));
    const p = open.length === 1 ? open[0] : antecedent(c.at);
    if (p) teamOf.set(c, p);
  }
  f.teams = clubs.filter((c) => teamOf.has(c)).map((c) => ({ side: teamOf.get(c)!, label: c.club.replace(/[.,;:!?]+$/, "") })).filter((t, i, a) => a.findIndex((x) => eq(x.side, t.side)) === i);
  if (team) {
    // A club said of anyone on a team is the team's; the team reader's own club labels come first.
    const sideLabel = (who: string) => f.sides.find((s) => eq(s.label, who) || peopleOn(s).some((p) => eq(p, who)))?.label ?? null;
    const all = [...team.teams, ...f.teams.map((t) => ({ side: sideLabel(t.side) ?? "", label: t.label }))].filter((t) => t.side && !onTeams(t.label));
    f.teams = all.filter((t, i, a) => a.findIndex((x) => eq(x.side, t.side)) === i);
  }
  if (!f.activity && (f.teams.length || /\b(both teams (?:to )?score|btts)\b/i.test(text))) f.activity = "fifa";

  // ---- game ----
  const toN = TO_N.exec(text);
  const bestOf = new RegExp(String.raw`\bbest (?:of|out of) ${NUM}\b`, "i").exec(text);
  const holes = /\b(\d{1,2})\s*holes?\b/i.exec(text);
  const minutes = /\b(?:after|for)\s+(\d{1,3})\s*(?:minutes?|mins?)\b/i.exec(text);
  const race = /\b([a-z]+ race)\b/i.exec(text);
  const nvn = /\b(?:1\s?v\s?1|one on one|one-on-one|1 on 1)\b/i.test(text) ? "1v1" : /\b(?:2\s?v\s?2|two on two|2 on 2|doubles)\b/i.test(text) ? "2v2" : gameSize(text);
  f.holes = holes ? Number(holes[1]) : null;
  f.minutes = minutes ? Number(minutes[1]) : null;
  f.race = Boolean(race && !/^(the|a|this|that|to|foot) race$/i.test(race[1]));
  const toNumber = toN ? Number(toN[2]) : null;
  // "Game to 11" is hoops, and so is a 1v1 played for points; "1v1" alone is any game (chocolate vs vanilla, chess).
  if (!f.activity && ((toNumber != null && [7, 11, 15, 21].includes(toNumber)) || (nvn === "1v1" && /\b(?:points?|buckets?|threes?)\b/i.test(text)))) f.activity = "pickup basketball";
  const hoops = f.activity === "pickup basketball";
  if (toNumber != null) f.game = hoops ? `game to ${toNumber}` : `first to ${toNumber}`;
  else if (bestOf) f.game = `best of ${toNum(bestOf[1])}`;
  else if (f.holes) f.game = `${f.holes} holes`;
  else if (f.minutes) f.game = `${f.minutes} minutes`;
  else if (f.race) f.game = race![1].toLowerCase();
  else if (nvn) f.game = nvn;
  else if (f.sides.length === 2 && !grouped) {
    const sizes = f.sides.map((s) => s.members?.length ?? 1);
    f.game = f.sides.every((s) => !s.members) ? "1v1" : sizes[0] === sizes[1] && sizes[0] >= 2 ? `${sizes[0]}v${sizes[0]}` : team && sizes.every((k) => k >= 1) && f.sides.every((s) => s.members || !/^team /i.test(s.label)) ? `${sizes[0]}v${sizes[1]}` : null;
  }

  // ---- modifiers ----
  const cls = clauses(text);
  /** Who "he" / "she" is when it leads a handicap: after a record, the record holder ("AJ beat TJ 8 of 10, now he's on one foot" is AJ). */
  const pronounSubject = (at: number): string | null => {
    if (rec && f.record && rec.end <= at) {
      const between = toks.filter((t) => t.at >= rec.end && t.at < at).map((t) => person(t)).filter((p): p is string => Boolean(p) && !eq(p!, n.me));
      if (between.length) return between[between.length - 1];
      // "I beat Jordan 8 of 10, now he's ..." is Jordan. But someone naming themselves in the third
      // person ("Maya beat Jordan 8 of 10, now she's ...") means the record holder, like anyone else.
      const firstPerson = ME.has(rec.subject.toLowerCase().replace(/’/g, "'")) || /^(we|us)$/i.test(rec.subject);
      if (!eq(f.record.name, n.me) || !firstPerson) return f.record.name;
      if (f.record.opponent) return f.record.opponent;
    }
    return antecedent(at);
  };
  const subjectOf = (ci: number, before: number): string | null => {
    const inClause = toks.filter((t) => t.at >= cls[ci].at && t.at < before);
    // Nearest subject first: "I'm ...", "he's ...", "TJ is ...", so unpunctuated speech reads right.
    for (let k = inClause.length - 1; k >= 0; k--) {
      const t = inClause[k];
      if (SUBJECT_ME.has(t.l)) return n.me;
      if (SUBJECT_PRONOUN.has(t.l)) {
        const p = pronounSubject(t.at);
        if (p) return p;
        continue;
      }
      if (ME.has(t.l)) continue;
      const p = person(t);
      if (p && (/'s$/.test(t.l) || (inClause[k + 1] && AFTER_SUBJECT.test(inClause[k + 1].l)))) return p;
    }
    // A record said earlier in the same breath: the handicap is the record holder's.
    if (rec && f.record && rec.at >= cls[ci].at && rec.end <= before) return f.record.name;
    for (const t of inClause) {
      const p = who(t.w, t.at);
      if (p) return p;
    }
    for (let k = ci - 1; k >= 0; k--) {
      for (const t of toks.filter((x) => x.at >= cls[k].at && x.at < cls[k].at + cls[k].text.length)) {
        const p = person(t);
        if (p) return p;
      }
    }
    return f.record?.name ?? f.sides[0]?.label ?? null;
  };
  let vague: string | null = null;
  const every = (re: RegExp, s: string) => [...s.matchAll(new RegExp(re.source, "gi"))];
  cls.forEach((c, ci) => {
    // Speech has no commas: one stretch can hold several ("I'm left handed and he's hungover").
    const dis = every(DISADVANTAGE, c.text).map((m) => ({ m, kind: "disadvantage" as const }));
    const adv = every(ADVANTAGE, c.text).map((m) => ({ m, kind: "advantage" as const }));
    const hits = [...dis, ...adv].sort((x, y) => x.m.index - y.m.index);
    if (hits.length) {
      for (const { m, kind } of hits) {
        const on = subjectOf(ci, c.at + m.index);
        if (on) f.modifiers.push({ text: m[1].toLowerCase().replace(/\s+/g, " ").trim(), appliesTo: on, kind });
      }
      return;
    }
    const v = VAGUE.exec(c.text);
    if (!v) return;
    if (opts.answered) {
      // The reply to "what is the edge?": a bare "Rohan is taller" is the edge.
      const on = subjectOf(ci, c.at + v.index);
      if (on && !/^how /i.test(v[1])) f.modifiers.push({ text: v[1].toLowerCase().replace(/ than$/, ""), appliesTo: on, kind: "advantage" });
    } else vague ??= skillWordOf(v[1]);
  });
  // "I usually win", "he always beats me": an edge with no number is asked about, never guessed.
  if (!opts.answered && !vague && !rec && HABIT.test(text)) vague = "skill";
  f.modifiers = f.modifiers.filter((m, i, a) => a.findIndex((x) => x.text === m.text && eq(x.appliesTo, m.appliesTo)) === i).slice(0, 6);

  // ---- lines, in the order they were said ----
  const found: [number, Spec][] = [];
  const stated = extractStatedLines(text, { me: n.me });
  const totals = stated.filter((s) => s.type === "total");
  const propRe = new RegExp(
    String.raw`\b(?:(?:count|number) of |how many )?times\s+(?:that\s+|will\s+|does\s+|did\s+)?${NAME_RE}\s+(?:will\s+)?(?:says?|said|yells?|screams?|shouts?|mentions?)\s+(?:["“‘']\s*)?(.+?)(?:\s*["”’'])?(?=\s*(?:[,.;?!]|$|\bover\b|\bunder\b|\bo\/u\b))`,
    "iu",
  );
  const prop = propRe.exec(text);
  let propTotal: (typeof totals)[number] | null = null;
  if (prop) {
    const subject = who(prop[1], prop.index) ?? prop[1];
    propTotal = totals.find((t) => !t.unit || t.index > prop.index) ?? null;
    const phrase = prop[2].trim();
    found.push([prop.index, { t: "prop", label: `Times ${subject} says ${phrase}`.slice(0, 120), line: propTotal?.line ?? 2.5, unit: "mentions", stated: Boolean(propTotal), who: subject, phrase }]);
  }
  // "I'm spotting him 5 points": the line is the handicap, and giving points is the giver's disadvantage.
  for (const s of stated) {
    if (s.type !== "spread" || f.sides.length !== 2) continue;
    const lead = /^(?:([\p{L}\p{N}_'.-]+)\s+(?:(?:will|would|should|can|could|'ll|ll|gonna|wanna|am|is|are)\s+)?)?(give|gives|giving|spot|spots|spotting|lay|lays|laying)\b/iu.exec(text.slice(s.index));
    if (!lead) continue;
    const sideOfPerson = (p: string | null) => (p ? f.sides.findIndex((sd) => peopleOn(sd).some((x) => eq(x, p)) || eq(sd.label, p)) : -1);
    const giverSaid = lead[1] ? sideOfPerson(who(lead[1], s.index)) : -1;
    let subjectIdx = s.subject === OTHER ? -1 : sideOfPerson(s.subject);
    // "AJ is spotting him 5": "him" is whoever AJ is not.
    if (s.subject === OTHER && s.line > 0 && giverSaid >= 0) {
      subjectIdx = 1 - giverSaid;
      s.subject = f.sides[subjectIdx].label;
    } else if (s.subject === OTHER) subjectIdx = f.sides.findIndex((sd) => !peopleOn(sd).some((x) => eq(x, n.me)));
    if (subjectIdx < 0) continue;
    const giver = f.sides[s.line < 0 ? subjectIdx : 1 - subjectIdx].label;
    const modText = `spotting ${Math.abs(s.line)} ${f.activity === "fifa" ? "goals" : "points"}`;
    if (f.modifiers.length < 6 && !f.modifiers.some((x) => x.text === modText)) f.modifiers.push({ text: modText, appliesTo: giver, kind: "disadvantage" });
  }
  const soccer = f.activity === "fifa";
  for (const s of stated) {
    if (s.type === "total") {
      if (s === propTotal) continue;
      const unit = s.unit || (soccer ? "goals" : hoops ? "points" : "");
      found.push([s.index, { t: "total", label: unit ? `Total ${unit}` : "Total", line: s.line, unit: unit || "total" }]);
    } else if (Math.abs(s.line) <= 30) {
      found.push([s.index, { t: "spread", subject: s.subject, line: s.line, unit: soccer ? "goals" : "points" }]);
    }
  }
  const btts = /\b(both teams (?:to )?score|btts)\b/i.exec(text);
  if (btts) found.push([btts.index, { t: "btts" }]);
  if (toN && toNumber != null) {
    const unit = toN[3] && !NOT_UNIT.test(toN[3]) ? toN[3].toLowerCase() : "points";
    found.push([toN.index, { t: "first_to", label: `First to ${toNumber}${unit !== "points" ? ` ${unit}` : ""}`, n: toNumber, unit }]);
  } else if (bestOf) {
    const k = toNum(bestOf[1]) ?? 3;
    found.push([bestOf.index, { t: "first_to", label: `Best of ${k}`, n: Math.ceil((k + 1) / 2), unit: "wins" }]);
  }
  const firstScore = /\b(?:who (?:scores|will score) first|first (?:to|one to|team to|person to|player to) score|scores first|first (?:goal|basket|bucket|point))\b/i.exec(text);
  if (firstScore && !toN) found.push([firstScore.index, { t: "raw", line: { market_type: "moneyline", label: "First to score", line: null, sides: [], unit: "winner" } }]);
  const chore = CHORES.exec(text);
  const beatAsk = /\b(beat|beats|win|wins)\b/i.test(text) && f.sides.length >= 2;
  if (question && !found.length && !beatAsk) {
    const by = /\bby (\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i.exec(text);
    if (chore) f.chore = { name: chore[1].toLowerCase(), by: by ? `${by[1]}${by[2] ? `:${by[2]}` : ""}${(by[3] ?? "pm").toLowerCase()}` : null };
    const label = f.chore?.by ? `${cap(f.chore.name)} done by ${f.chore.by}` : cap(text.replace(/[?.!\s]+$/, "")).slice(0, 118) + "?";
    found.push([0, { t: "yesno", label }]);
  }
  if (claim && !found.length && !beatAsk && nameOf(claim[2], n)) found.push([0, { t: "yesno", label: cap(claim[1]).slice(0, 119) }]);
  found.sort((x, y) => x[0] - y[0]);
  f.specs = found.map(([, s]) => s);
  const hasSideMarket = f.specs.some((s) => s.t === "first_to");
  if (!hasSideMarket && (f.specs.length === 0 || f.record)) f.specs.push({ t: "winner" });

  f.stake = findStake(text);
  f.userPrice = findUserPrice(text, f.sides, n);
  f.skillWord = vague;
  if (!f.activity && (f.sides.length || f.specs.some((s) => s.t !== "winner"))) f.activity = "custom";
  if (parlay) f.game = "parlay";
  return f;
}

/** A parse on screen, read back as facts (answer mode with `prior`). */
function factsFromPrior(p: VoiceBetParse): Facts {
  const f = blank();
  f.fromPrior = true;
  f.activity = p.activity;
  f.game = p.game;
  f.sides = p.sides.map((s) => ({ ...s }));
  f.teams = [...(p.teams ?? [])];
  f.record = p.record ? { ...p.record } : null;
  f.modifiers = [...p.modifiers];
  f.specs = p.lines.map((line) => ({ t: "raw" as const, line }));
  f.stake = p.stake;
  f.asked = p.followUp;
  const onLine = p.chanceOn != null && p.lines.some((l) => l.sides.length === 2 && l.sides.some((s) => eq(s.label, p.chanceOn!)));
  if (p.chanceSource === "user_set" && onLine && p.chance != null) f.userPrice = { on: p.chanceOn!, chance: p.chance };
  return f;
}

/** Merge the reply to the follow-up into the facts. */
function mergeAnswer(f: Facts, answer: string, n: Names): void {
  const base: Names = { me: n.me, known: uniq([...n.known, ...f.sides.flatMap(peopleOn)]) };
  const heard: Names = { me: n.me, known: uniq([...base.known, ...discoverNames(answer, base)]) };
  const a = extractFacts(answer, heard, { lenient: true, answered: true });
  // Sides: fill what was missing; never drop a side that was already there.
  if (!sidesEnough({ sides: f.sides, lines: buildLines(f), game: f.game })) {
    const fresh = a.sides.filter((s) => !peopleOn(s).every((p) => hasPerson(f.sides, p)));
    if (f.sides.length === 0) f.sides = a.sides;
    else if (isTeamGame(f.game) && f.sides.length === 1) {
      const people = uniq(fresh.flatMap(peopleOn)).filter((p) => !hasPerson(f.sides, p));
      if (people.length) f.sides = [f.sides[0], sideOf(people, n.me)];
    } else f.sides = [...f.sides, ...fresh.flatMap(peopleOn).filter((p) => !hasPerson(f.sides, p)).map((p) => ({ label: p }))];
    // A lone name ("Rishi") that no pattern caught.
    if (!a.sides.length) {
      const lone = tokenize(answer).map((t) => nameOf(t.w, heard, true) ?? candidateName(t.w, heard)).filter((p): p is string => Boolean(p) && !hasPerson(f.sides, p!));
      if (isTeamGame(f.game) && f.sides.length === 1 && lone.length) f.sides = [f.sides[0], sideOf(lone, n.me)];
      else f.sides = [...f.sides, ...uniq(lone).map((p) => ({ label: p }))];
    }
    f.sides = f.sides.slice(0, 8);
    if (!f.game && f.sides.length === 2) f.game = f.sides.every((s) => !s.members) ? "1v1" : null;
  }
  // The record "he" holds, now that the reply says who he is: the side the user is not on.
  if (!f.record && !a.record && f.pendingRecord && f.sides.length === 2 && hasPerson(f.sides, n.me)) {
    const mine = f.sides.find((s) => peopleOn(s).some((p) => eq(p, n.me)))!;
    const other = f.sides.find((s) => s !== mine)!;
    f.record = { name: peopleOn(other)[0], wins: f.pendingRecord.wins, games: f.pendingRecord.games, opponent: peopleOn(mine)[0] };
    if (!f.specs.some((sp) => sp.t === "winner" || sp.t === "first_to")) f.specs.push({ t: "winner" });
  }
  f.pendingRecord = null;
  // "he won 7 of 10" as the reply: "he" is the side the user is not on.
  if (!a.record && f.sides.length === 2 && hasPerson(f.sides, n.me)) {
    const r = findRecord(answer);
    if (r && !r.even && PRONOUN.has(r.subject.toLowerCase()) && (!r.opponent || eq(nameOf(r.opponent, heard) ?? "", n.me))) {
      const mine = f.sides.find((s) => peopleOn(s).some((p) => eq(p, n.me)))!;
      const other = f.sides.find((s) => s !== mine)!;
      a.record = { name: peopleOn(other)[0], wins: r.wins, games: r.games, opponent: peopleOn(mine)[0] };
      a.verb = r.verb;
    }
  }
  if (a.record) {
    f.record = a.record.opponent || f.sides.length !== 2 ? a.record : { ...a.record, opponent: peopleOn(f.sides.find((s) => !peopleOn(s).some((p) => eq(p, a.record!.name))) ?? f.sides[1])[0] };
    f.verb = a.verb;
  }
  for (const m of a.modifiers) if (!f.modifiers.some((x) => x.text === m.text && eq(x.appliesTo, m.appliesTo))) f.modifiers.push(m);
  for (const t of a.teams) if (!f.teams.some((x) => eq(x.side, t.side))) f.teams.push(t);
  f.userPrice = findUserPrice(answer, f.sides, n) ?? f.userPrice;
  f.stake = a.stake ?? f.stake;
  f.skillWord = null;
}

/** Only one team is known so far ("Rohan and Nihal are team RN"): give its name to the side that has those people. */
function nameOneTeam(f: Facts, team: TeamRead): void {
  const [named] = team.sides;
  const people = peopleOn(named);
  const i = f.sides.findIndex((s) => peopleOn(s).length === people.length && peopleOn(s).every((p) => people.some((x) => eq(x, p))));
  if (i < 0 || !named.members || eq(f.sides[i].label, named.label)) return;
  const old = f.sides[i].label;
  f.sides[i] = { ...named };
  f.teams = f.teams.map((t) => (eq(t.side, old) ? { ...t, side: named.label } : t));
  if (f.record && eq(f.record.name, old)) f.record = { ...f.record, name: named.label };
}

// ---------------- lines ----------------

/** "2v2", "3v3", "5v5": a format with more than one person a side. */
const isTeamGame = (game: string | null): game is string => Boolean(game && /^\d+v\d+$/.test(game) && game !== "1v1");

const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

function winnerLabel(f: Facts): string {
  if (f.activity === "golf") return "Lowest net";
  if (f.activity === "poker") return "Biggest stack";
  if (f.race) return "Who finishes first";
  return "Winner";
}

function buildLines(f: Facts): VoiceLine[] {
  const labels = f.sides.map((s) => s.label);
  const sideChances = labels.length >= 2 ? labels.map((label) => ({ label, chance: 0 })) : [];
  const out: VoiceLine[] = [];
  for (const s of f.specs) {
    switch (s.t) {
      case "raw":
        // Lines read back from a parse on screen follow the current sides (not a parlay's legs).
        out.push(f.game !== "parlay" && isSideMarket(s.line) && sideChances.length ? { ...s.line, sides: sideChances } : s.line);
        break;
      case "total":
        out.push({ market_type: "over_under", label: s.label, line: s.line, sides: [{ label: `Over ${s.line}`, chance: 0 }, { label: `Under ${s.line}`, chance: 0 }], unit: s.unit });
        break;
      case "prop":
        out.push({ market_type: "over_under", label: s.label, line: s.line, sides: [{ label: `Over ${s.line}`, chance: 0 }, { label: `Under ${s.line}`, chance: 0 }], unit: s.unit });
        break;
      case "spread": {
        const idx = s.subject === OTHER ? f.sides.findIndex((sd) => !f.fromMe.has(sd.label) && !(sd.members ?? []).some((m) => f.fromMe.has(m))) : f.sides.findIndex((sd) => peopleOn(sd).some((p) => eq(p, s.subject)) || eq(sd.label, s.subject));
        const on = idx >= 0 ? f.sides[idx].label : s.subject === OTHER ? "" : cap(s.subject);
        const two = f.sides.length === 2 && idx >= 0;
        out.push({
          market_type: "spread",
          label: s.unit === "goals" ? "Goal handicap" : "Point handicap",
          line: s.line,
          sides: two ? f.sides.map((sd, i) => ({ label: `${sd.label} ${signed(i === idx ? s.line : -s.line)}`, chance: 0 })) : [],
          ...(on ? { line_on: on } : {}),
          unit: s.unit,
        });
        break;
      }
      case "btts":
        out.push({ market_type: "yes_no", label: "Both teams to score", line: null, sides: [{ label: "Yes", chance: 0 }, { label: "No", chance: 0 }], unit: "yes_no" });
        break;
      case "yesno":
        out.push({ market_type: "yes_no", label: s.label, line: null, sides: [{ label: "Yes", chance: 0 }, { label: "No", chance: 0 }], unit: "yes_no" });
        break;
      case "first_to":
        out.push({ market_type: "first_to", label: s.label, line: s.n, sides: sideChances, unit: s.unit });
        break;
      case "winner":
        if (sideChances.length) out.push({ market_type: sideChances.length > 2 ? "multi_way" : "moneyline", label: winnerLabel(f), line: null, sides: sideChances, unit: "winner" });
        break;
    }
  }
  return out.slice(0, 12);
}

// ---------------- follow-up + reasoning ----------------

const EVEN = "Nothing said so far gives either side an edge, so it starts at 50/50. Say who usually wins, or drag the line.";
const ORDINAL = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh"];

function followUpFor(f: Facts, lines: VoiceLine[], answered: boolean, n: Names): VoiceFollowUp | null {
  if (!sidesEnough({ sides: f.sides, lines, game: f.game })) {
    if (f.which) return { question: f.sides.length ? `What else could it be besides ${f.sides[0].label}? List the other options.` : "What are the options? List them, separated by commas.", slot: "sides" };
    if (f.asked?.slot === "sides") return f.asked;
    const first = f.specs[0];
    if (f.chore) return { question: `Who is responsible for the ${f.chore.name}?`, slot: "sides" };
    if (isTeamGame(f.game) && f.sides.length === 1) return { question: `Who is the other team in this ${f.game}?`, slot: "sides" };
    if (f.sides.length === 0 && first?.t === "first_to") return { question: f.game?.startsWith("game to") ? `Who is playing in the ${f.game}?` : "Who is playing?", slot: "sides" };
    if (f.sides.length === 1) return { question: `Who is ${f.sides[0].label} up against?`, slot: "sides" };
    return { question: "Who is on each side?", slot: "sides" };
  }
  if (!answered && f.skillWord && !f.record && !f.userPrice && !f.modifiers.length && f.sides.length >= 2) {
    const opp = f.sides.find((s) => !peopleOn(s).some((p) => eq(p, n.me))) ?? f.sides[1];
    const edge = f.skillWord === "skill" ? "skill edge" : `${f.skillWord} or skill edge`;
    return { question: `What is the ${edge}, or the recent record vs ${opp.label}?`, slot: "modifiers" };
  }
  return null;
}

function reasonFor(f: Facts, p: VoiceBetParse, calc: ChanceCalc | null, fallback: string): string {
  if (f.fromPrior) return fallback;
  const [A, B] = p.sides.map((s) => s.label);
  const fm = (x: string) => (f.fromMe.has(x) ? " (from me)" : "");
  const first = f.specs[0];
  const propText = (s: Extract<Spec, { t: "prop" }>) =>
    `Counted-phrase prop on ${s.who} saying “${s.phrase}”. No record was stated, so chance is even at the ${s.stated ? "stated" : "template default"} line ${s.line}.`;

  if (f.legs) {
    const legs = p.lines;
    const parts = [`${numWord(legs.length)}-leg parlay.`];
    f.legs.forEach((l, i) => {
      const c = legs[i]?.sides[0]?.chance ?? 0.5;
      parts.push(`Leg ${i + 1}: ${l.a} vs ${l.b}${l.n != null ? `, game to ${l.n}` : l.rest ? ` ${l.rest}` : ""}, ${c === 0.5 ? "even " : ""}${fmt6(c)}.`);
    });
    parts.push(`Combined chance is the product of independent legs: ${legs.map((l) => String(l.sides[0]?.chance ?? 0.5)).join(" * ")} = ${fmt6(p.chance ?? 0)}.`);
    parts.push(`chanceOn is parlay. Do not invent a ${ORDINAL[legs.length] ?? "further"} leg.`);
    return parts.join(" ");
  }

  if (p.followUp?.slot === "sides") {
    if (f.chore) return `Chores yes/no can be proposed at the catalog default (${f.chore.name}${f.chore.by ? ` by ${f.chore.by}` : ""}), but no side or responsible person was named. Follow-up is required on sides. Do not invent who is on the hook.`;
    if (first?.t === "prop" && f.game === "2v2" && p.sides.length === 1) return `${propText(first)} One side is filled (${A}); the opposing 2v2 pair is missing, so follow-up is required on sides. Do not invent opponents.`;
    if (first?.t === "first_to" && p.sides.length === 0) return `${f.game?.startsWith("game to") ? `Game-to-${first.n}` : `First-to-${first.n}`} is stated. Sides are missing. Follow-up is required on sides. Do not invent participants. chance is null until sides exist.`;
    const lead = first?.t === "prop" ? `${propText(first)} ` : "";
    const who = p.sides.length ? `Only ${A} is named, so the other side is missing.` : "Sides are missing.";
    return `${lead}${who} Follow-up is required on sides. Do not invent participants.${p.chance == null ? " chance is null until sides exist." : ""}`;
  }
  if (p.followUp?.slot === "modifiers" && f.skillWord) {
    const line = first?.t === "first_to" ? (f.game?.startsWith("game to") ? `game-to-${first.n}` : `first-to-${first.n}`) : (p.lines[0]?.label ?? "winner").toLowerCase();
    return `Sides and the ${line} line are present, but ${f.skillWord} was raised without a number or a W/N record. That is ambiguous skill info, so follow-up is required on modifiers (or a record if they would rather give recent results). Do not invent a ${f.skillWord} edge. Until that lands, chance stays even 0.500000.`;
  }
  if (p.chanceSource === "user_set" && f.userPrice) return fallback;
  if (calc) return `${explainRecord(calc, { verb: f.verb, clubs: Boolean(p.teams?.length) })}${f.specs.some((s) => s.t === "total" || s.t === "spread") ? " The stated line keeps its number with even sides." : ""}`;
  if (p.modifiers.length || !first) return fallback;

  switch (first.t) {
    case "spread": {
      const line = p.lines[0];
      if (!A || !B || !line?.line_on || line.sides.length !== 2) return fallback;
      const recv = first.line > 0 ? line.line_on : p.sides.find((s) => s.label !== line.line_on)!.label;
      const giver = p.sides.find((s) => s.label !== recv)!.label;
      const k = Math.abs(first.line);
      return `User-set handicap: ${recv} receives ${k} ${first.unit}, so ${recv} is +${k} and ${giver} (the side giving ${first.unit}) is -${k}. Market.line is ${signed(first.line)} on line_on ${line.line_on}. User-set line overrides Laplace. No record was stated, so each side of the handicap is even 0.500000.`;
    }
    case "total": {
      const lead = f.activitySaid ? `${f.game && /^\dv\d$/.test(f.game) ? `${f.game} ` : ""}${f.activitySaid}. ` : "";
      return `${lead}Stated total ${first.line} is a user-set line. No record was stated, so Over/Under are even 0.500000.${p.sides.length >= 2 ? " A match-winner moneyline may also be offered but is not required." : ""}`;
    }
    case "btts": {
      const clubs = p.teams && p.teams.length === 2 ? ` People are the sides; ${p.teams[0].label} and ${p.teams[1].label} are club labels.` : "";
      return `Both teams to score${f.activitySaid ? ` in ${f.activitySaid}` : ""}.${clubs} No record was stated, so Yes/No are even 0.500000.`;
    }
    case "prop":
      return propText(first);
    case "yesno":
      return `Yes/no on “${first.label}”. No record was stated, so Yes/No are even 0.500000.`;
    case "first_to":
      if (p.sides.length !== 2) return fallback;
      if (f.game?.startsWith("game to")) return `Sides are ${A}${fm(A)} and ${B}${fm(B)}. Game is to ${first.n}. ${EVEN}`;
      return `${cap(f.activity ?? "custom")} first-to-${first.n}, ${A} vs ${B}. ${EVEN}`;
    case "winner": {
      const k = p.sides.length;
      if (k > 2) {
        if (f.activity === "poker") return `${numWord(k)}-way poker stack race${f.minutes ? `, ${f.minutes}-minute session` : ""}. No record was stated, so each player is 1/${k} = ${fmt6(1 / k)}.`;
        return fallback;
      }
      if (k !== 2) return fallback;
      if (f.activity === "golf") return `${f.holes ? `${f.holes}-hole golf` : "Golf"} moneyline, ${A} vs ${B}. ${EVEN}${f.holes === 18 ? " Combined-strokes O/U 165.5 may be offered from the catalog default but is not required." : ""}`;
      const what = f.race && f.game ? f.game : [f.activity, f.game].filter(Boolean).join(" ");
      return `${cap(what || "winner")} moneyline, ${A} vs ${B}. ${EVEN}`;
    }
    default:
      return fallback;
  }
}

// ---------------- main ----------------

const clean = (s: string) => s.normalize("NFKC").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();

/** Nothing readable: the one sides question, no chance. */
const unreadable = (): VoiceBetParse =>
  priceParse({ activity: null, game: null, sides: [], teams: [], record: null, modifiers: [], lines: [], stake: null, followUp: { question: "Who is on each side?", slot: "sides" } });

/**
 * Parse one spoken bet with rules only. `ctx.me` is the signed-in user's name ("me" / "I"),
 * `ctx.friends` the names to match in any case. `ctx.answer` is the reply to the follow-up the last
 * parse asked; with `ctx.prior` (the parse on screen, possibly edited) the reply is merged into
 * that instead of the text.
 *
 * Never throws: any string (empty, emoji, noise) comes back as a schema-valid parse, and text with
 * nothing in it asks who is on each side.
 */
export function parseVoiceBet(text: string, ctx: VoiceCtx = {}): VoiceBetParse {
  try {
    const raw = typeof text === "string" ? text : String(text ?? "");
    const out = parseSpoken(raw, ctx ?? {});
    if (zVoiceBetParse.safeParse(out).success) {
      const read = withShootingMath(raw, asProposition(raw, ctx ?? {}, out) ?? asOpenProp(raw, ctx ?? {}, out) ?? out);
      // No record to price from: estimate from what was said about the players (experience, height, weight, age).
      return ctx?.plain ? read : applyContextEstimate(ctx?.answer ? `${raw} ${ctx.answer}` : raw, read, { me: ctx?.me });
    }
  } catch {
    // fall through to the question
  }
  return unreadable();
}

/**
 * "TJ does the dishes before 9pm", "Rishi finishes the half under two hours": one person, one claim,
 * no opponent. That is a yes/no bet about that person, not a missing-sides question. When the plain
 * read found no sides and the sentence opens with a person, read it again as "Will ...?".
 */
const SUBJECT_FIRST = /^\s*(?:i\b|[\p{L}_][\p{L}\p{N}_'’-]{1,19}\s+(?!vs\b|versus\b|and\b|or\b|v\b)\p{L})/iu;
function asProposition(raw: string, ctx: VoiceCtx, out: VoiceBetParse): VoiceBetParse | null {
  if (ctx.answer || out.behavior !== "clarify" || out.sides.length > 0 || out.followUp?.slot !== "sides") return null;
  const t = raw.trim().replace(/[.?!]+$/, "");
  if (!t || /^(will|does|do|is|are|can)\b/i.test(t) || !SUBJECT_FIRST.test(t)) return null;
  const first = t.split(/\s+/)[0].toLowerCase();
  // "We're playing one on one..." is the start of a setup, not a claim about one person.
  if (/^(?:we|we're|were|we've|they|they're|it|it's|its|this|that|there|the|a|an|so|ok|okay|hey|let's|lets|my|our|his|her|today|tonight|tomorrow)$/.test(first.replace(/’/g, "'"))) return null;
  const known = [ctx.me, ...(ctx.friends ?? [])].filter(Boolean).map((n) => n!.toLowerCase());
  // Lowercase speech only counts when the first word is someone we know (or "I"); typed capitals count as a name.
  if (first !== "i" && !known.includes(first) && !/^\p{Lu}/u.test(t)) return null;
  try {
    const again = parseSpoken(`Will ${t}`, ctx);
    if (again.behavior !== "create" || again.sides.length === 0) return null;
    // Keep the claim as the user said it ("TJ does the dishes before 9pm"), with the name spelled properly.
    const rest = t.split(/\s+/).slice(1).join(" ");
    const claim = `${first === "i" ? "I" : again.sides[0].label} ${rest}`;
    const fixed = {
      ...again,
      lines: again.lines.map((l) => (/^will\s/i.test(l.label) ? { ...l, label: claim } : l)),
      reasoning: `Yes or no on "${claim}". No record was stated, so it starts even at 0.500000.`,
    };
    return zVoiceBetParse.safeParse(fixed).success ? fixed : null;
  } catch {
    return null;
  }
}

/**
 * A counted over/under with a stated number ("how many times does Rohan say bro, over under 12.5")
 * is playable as it stands: friends take Over or Under. Only team games still need their sides.
 */
function asOpenProp(raw: string, ctx: VoiceCtx, out: VoiceBetParse): VoiceBetParse | null {
  if (ctx.answer || out.behavior !== "clarify" || out.sides.length > 0 || out.followUp?.slot !== "sides" || out.lines.length === 0) return null;
  if (/\b\d\s*v\s*\d\b|\b(?:one|two|three) on (?:one|two|three)\b|\bteams?\b|\bvs\b|\bversus\b/i.test(raw)) return null;
  const playable = out.lines.every((l) => (l.market_type === "over_under" || l.market_type === "prop") && l.line != null && l.sides.length === 2);
  if (!playable) return null;
  const first = out.lines[0].sides[0];
  const next: VoiceBetParse = { ...out, behavior: "create", followUp: null, chance: first.chance, chanceOn: first.label };
  return zVoiceBetParse.safeParse(next).success ? next : null;
}

/** P(at least k makes in n tries) for a stated make rate. */
function atLeast(k: number, n: number, p: number): number {
  let tail = 0;
  for (let i = k; i <= n; i++) {
    let c = 1;
    for (let j = 0; j < i; j++) c = (c * (n - j)) / (j + 1);
    tail += c * p ** i * (1 - p) ** (n - i);
  }
  return tail;
}

/**
 * A stated rate plus a count target ("shoots 40 percent, hits at least 4 of 10") is arithmetic, not a
 * coin flip: price the yes/no with the binomial tail and show the sum.
 */
function withShootingMath(raw: string, out: VoiceBetParse): VoiceBetParse {
  if (out.behavior !== "create" || out.chanceSource !== "even" || out.lines.length !== 1 || out.lines[0].sides.length !== 2) return out;
  const rate = /\b(\d{1,2})\s*(?:%|percent)/i.exec(raw);
  const goal = /\b(?:at least|or more than|hits?|makes?)\s+(\d{1,2})\s+(?:or more\s+)?(?:of|out of)\s+(\d{1,3})\b/i.exec(raw) ?? /\b(\d{1,2})\s+or more\s+(?:of|out of)\s+(\d{1,3})\b/i.exec(raw);
  if (!rate || !goal) return out;
  const p = Number(rate[1]) / 100;
  const k = Number(goal[1]);
  const n = Number(goal[2]);
  if (!(p > 0 && p < 1) || !(k >= 1 && k <= n && n <= 200)) return out;
  const yes = round6(clipChance(atLeast(k, n, p)));
  const [a, b] = out.lines[0].sides;
  const next: VoiceBetParse = {
    ...out,
    lines: [{ ...out.lines[0], sides: [{ ...a, chance: yes }, { ...b, chance: round6(1 - yes) }] }],
    chance: yes,
    chanceOn: a.label,
    chanceSource: "ai",
    reasoning: `At ${rate[1]} percent a try, the chance of at least ${k} of ${n} is ${yes.toFixed(6)} (binomial). The other side is ${(1 - yes).toFixed(6)}.`,
  };
  return zVoiceBetParse.safeParse(next).success ? next : out;
}

function parseSpoken(text: string, ctx: VoiceCtx): VoiceBetParse {
  const me = ctx.me?.trim() || "Me";
  const friends = (ctx.friends ?? []).map((x) => x.trim()).filter(Boolean);
  const names: Names = { me, known: uniq([me, ...friends]), given: uniq([me, ...friends]) };
  const t = clean(text.length > VOICE_TEXT_MAX ? text.slice(0, VOICE_TEXT_MAX) : text);
  const answer = ctx.answer ? clean(ctx.answer) : "";

  const refused = precheckRefusal(t, { me, friends }) ?? (answer ? precheckRefusal(answer, { me, friends }) : null);
  if (refused) return refusalParse(refused.category === "self_harm" ? `${refused.reason} ${CRISIS_HELP.detail}.` : refused.reason);

  // Speech-to-text: no capitals, no commas, spelled-out numbers. Read it as the same bet, typed.
  // "my brother Ben", "uncle rick": the relation is a title, the person is the name after it.
  const FAMILY = /(?<![\p{L}\p{N}_'])(?:brother|sister|dad|mom|mum|father|mother|uncle|aunt|auntie|cousin|grandpa|grandma|buddy|roommate|coach|neighbor|coworker)\s+([\p{L}][\p{L}'-]{1,19})(?![\p{L}\p{N}_])/giu;
  const spoken = normalizeSpeech(t, names.known).replace(FAMILY, (m, w: string) => {
    const lower = /^\p{Ll}/u.test(w);
    const named = lower ? !/(?:s|ed|ing)$/.test(w) && candidateName(w, names) : nameOf(w, names);
    return named ? w : m;
  });
  names.known = uniq([...names.known, ...discoverNames(spoken, names)]);

  const prior = answer && ctx.prior && ctx.prior.behavior !== "refuse" ? ctx.prior : null;
  // Teams first: rosters, spoken team names and the club each team plays as (lib/voice/teams.ts).
  const given = names.given!.map((g) => g.toLowerCase());
  // Typed text capitalizes its names, so there a lowercase word is not one; speech-to-text may not.
  const typed = /(?<![\p{L}\p{N}_'])\p{Lu}\p{Ll}{2,}/u.test(spoken);
  const pickName = (word: string): string | null => {
    if (/['\u2019](?:re|m|ll|ve|d|t)$/i.test(word)) return null;
    const p = nameOf(word, names) ?? (typed ? null : candidateName(word, names));
    return p && LOW_STOP.has(word.toLowerCase()) && !given.includes(word.toLowerCase()) ? null : p;
  };
  // In a video game "the Lakers" or "the Chiefs" after "we're" is what a team plays as, whatever the game.
  const videoGame = /\b(?:fifa|ea ?fc|fc ?\d\d|2k\d*|madden|nhl ?\d\d|mlb the show|rocket league|mario kart|smash|video ?game|xbox|playstation|ps5|switch)\b/i.test(spoken);
  const team = prior ? null : readTeams(spoken, me, pickName, (w) => given.includes(w.toLowerCase().replace(/'s$/, "")), { videoGame });
  if (team) names.known = uniq([...names.known, ...team.names]);
  const f = prior ? factsFromPrior(prior) : extractFacts(spoken, names, { team });
  if (team && team.sides.length === 1 && !prior) nameOneTeam(f, team);
  // Things to pick between ("which will he eat first": egg rolls, mozz sticks, wings) rather than
  // people on two sides: each thing is a side, said as it was typed, and the question is the line.
  // Names in it are written the way they are known ("hitesh" is Hitesh).
  const question = (inlineOptions(t)?.question ?? t).replace(/[?.!\s]+$/, "").replace(/[\p{L}][\p{L}'-]*/gu, (w) => names.known.find((k) => k.toLowerCase() === w.toLowerCase() && k !== me) ?? w);
  const asOptions = (options: string[]) => {
    const each = Math.round((1 / options.length) * 1e6) / 1e6;
    f.sides = options.map((label) => ({ label }));
    f.game = null;
    f.activity = null;
    f.record = null;
    f.specs = [{ t: "raw", line: { market_type: options.length > 2 ? "multi_way" : "moneyline", label: (question.charAt(0).toUpperCase() + question.slice(1)).slice(0, 120), line: null, sides: options.map((label) => ({ label, chance: each })), unit: "winner" } }];
  };
  const isPerson = (o: string) => /^(?:me|i|myself)$/i.test(o) || names.known.some((k) => k.toLowerCase() === o.toLowerCase());
  const noSides = f.sides.length === 0;
  // The last question asked for the options, so the reply is more of them, one at a time or several.
  const optionsAsked = Boolean(answer && prior?.followUp && /^What (?:are the options|else could it be)/.test(prior.followUp.question));
  f.which = (asksWhich(t) && noSides) || optionsAsked;
  const inline = !prior && noSides ? inlineOptions(t) : null;
  if (inline && !inline.options.every(isPerson)) asOptions(inline.options);
  // Read from the reply as it was typed: a new line between things is a separator too.
  const typedAnswer = String(ctx.answer ?? answer).slice(0, 400);
  const more = answer && f.which && !inline ? (optionList(typedAnswer) ?? oneOption(typedAnswer)) : null;
  if (more) {
    // Options given a piece at a time add up: what was there, then these.
    const all = [...f.sides.map((x) => x.label), ...more].filter((o, k, xs) => xs.findIndex((y) => y.toLowerCase() === o.toLowerCase()) === k).slice(0, 8);
    if (all.length >= 2) asOptions(all);
    else f.sides = all.map((label) => ({ label }));
    f.asked = null;
  } else if (answer) {
    if (!prior) f.asked = null;
    const listed = noSides && !inline ? optionList(typedAnswer) : null;
    mergeAnswer(f, normalizeSpeech(answer, names.known) || answer, names);
    // The reply read as people gave fewer sides than the list has, or other words: it was a list of things.
    const got = f.sides.map((x) => x.label.toLowerCase());
    if (listed && !listed.every(isPerson) && (f.which || listed.length !== got.length || !listed.every((o) => got.includes(/^(?:me|i|myself)$/i.test(o) ? me.toLowerCase() : o.toLowerCase())))) asOptions(listed);
    if (f.asked?.slot !== "sides") f.asked = null;
  }
  const lines = buildLines(f);
  const followUp = followUpFor(f, lines, Boolean(answer), names);
  const statedLine = f.specs.some((s) => s.t === "total" || s.t === "spread" || (s.t === "prop" && s.stated)) || (f.fromPrior && prior?.chanceSource === "user_set" && !f.userPrice);
  return priceParse(
    { activity: f.activity, game: f.game, sides: f.sides, teams: f.teams, record: f.record, modifiers: f.modifiers, lines, stake: f.stake, followUp },
    { userPrice: f.userPrice, statedLine, reasoning: (calc, fallback, priced) => reasonFor(f, priced, calc, fallback) },
  );
}
