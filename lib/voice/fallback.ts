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
 *   clubs      "he's Barcelona", "I'm Liverpool": `teams` labels, never sides
 *   sides      "X vs Y", "Maya and I vs Rishi and Jordan", "me or AJ", "me, AJ, Rishi, and TJ",
 *              "Rohan and I are a team", the people a record or "can he beat me" names
 *   record     "Akhil won 3 of 10 vs Rohan", "AJ beat TJ 8 of 10", "AJ is 7-3 against TJ"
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
 * no record (slot "modifiers"). A reply to it (`ctx.answer`) is merged in and never asks again
 * unless the sides are still missing.
 */
import { CRISIS_HELP, precheckRefusal } from "../ai/behavior";
import { OTHER, extractStatedLines } from "../nl/lines";
import { TEAMS } from "../odds/teams";
import { fmt6 } from "./odds";
import { explainRecord, isSideMarket, numWord, priceParse, sidesEnough, type ChanceCalc } from "./price";
import { normalizeSpeech } from "./normalize";
import { refusalParse, zVoiceBetParse, type VoiceBetParse, type VoiceCtx, type VoiceFollowUp, type VoiceLine, type VoiceModifier, type VoiceRecord, type VoiceSide, type VoiceStake, type VoiceTeamLabel } from "./types";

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

type Names = { me: string; known: string[] };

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
  if (/^\p{Lu}/u.test(base)) return base;
  if (lenient && base.length >= 3 && /^\p{L}+$/u.test(base) && !LOW_STOP.has(l)) return base[0].toUpperCase() + base.slice(1);
  return null;
}

/**
 * A lowercase word that can be a name when it sits in a name's slot ("aj vs tj", "ben beat me 7 of
 * 10"): 2 to 20 letters, digits or underscores, and not a common word, an activity or a handicap.
 * Two lowercase letters read as initials ("aj" -> "AJ"); anything else is capitalized ("ben" -> "Ben").
 */
function candidateName(word: string, n: Names): string | null {
  if (nameOf(word, n)) return null;
  const w = word.replace(/^[^\p{L}\p{N}_]+|[^\p{L}\p{N}_]+$/gu, "").replace(/’/g, "'").replace(/'s$/, "");
  if (!/^[\p{Ll}_][\p{Ll}\p{N}_]{1,19}$/u.test(w) || !/\p{Ll}/u.test(w)) return null;
  if (ME.has(w) || PRONOUN.has(w) || NOT_NAME.has(w) || LOW_STOP.has(w) || w in NUM_WORDS) return null;
  if (wordPatterns().some((re) => re.test(w))) return null;
  return /^\p{Ll}{2}$/u.test(w) ? w.toUpperCase() : cap(w);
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
  ["pickup basketball", /\b(basketball|hoops|b-?ball|pickup|free throws|three pointers?|threes)\b/i],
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
  ["running", /\b(mile|5k|10k|marathon|sprint|foot race)\b/i],
  ["fitness", /\b(push ?ups?|pull ?ups?|sit ?ups?|plank|bench press|squats?|deadlift|burpees?)\b/i],
];

const CHORES = /\b(dishes|dishwasher|laundry|vacuuming|trash|recycling|bathroom|kitchen|lawn)\b/i;
const TO_N = /\b(first to|game to|games to|race to|play to|playing to|(?:1v1|2v2|one on one|hoops|basketball|pong) to)\s+(\d{1,3})\b(?:\s+([a-z]+s)\b)?/i;
const NOT_UNIT = /^(points|wins|is|was|its|this|vs|versus|us|plus|games)$/i;

// ---------------- record ----------------

/** A name as said: letters, and for handles digits and underscores ("Anaab12"), never a bare number. */
const NAME_RE = String.raw`((?=[\p{N}]*[\p{L}_])[\p{L}\p{N}_][\p{L}\p{N}_'’-]*)`;

type RawRecord = { subject: string; opponent?: string; wins: number; games: number; verb: "won" | "beat"; at: number; end: number };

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
  const r2 = new RegExp(String.raw`\b${NAME_RE}(?:\s+is|\s+are|\s+went|\s+am|\s+was|\s+has gone|\s+is up|\s+leads)?\s+(\d{1,3})\s*(?:-|–|and)\s*(\d{1,3})\s+(?:against|vs\.?|versus|on|over)\s+${NAME_RE}`, "iu");
  const m2 = r2.exec(text);
  if (m2) {
    const w = Number(m2[2]);
    const l = Number(m2[3]);
    if (w + l > 0 && w + l <= 1000) return { subject: m2[1], opponent: m2[4], wins: w, games: w + l, verb: "won", at: m2.index, end: m2.index + m2[0].length };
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
  m = new RegExp(String.raw`\b(?:loser|losers) (?:buys?|pays? for|owes?|gets?|covers?)\s+(?:the |a |${NUM}\s+)?(?:winner\s+)?(?:a |the )?(dinner|lunch|breakfast|brunch|meals?|drinks?|beers?|coffee|food|tacos|pizza|wings|burritos?)\b`, "i").exec(text);
  if (m) return { type: "MEALS", amount: Math.max(1, toNum(m[1]) ?? 1) };
  m = /\bfor (?:a |the )?(dinner|lunch|breakfast|a meal|drinks|a beer|coffee)\b/i.exec(text);
  if (m) return { type: "MEALS", amount: 1 };
  if (/\bbragging rights\b/i.test(text)) return { type: "BRAGGING" };
  m = /\b(?:for|stake(?:s)? (?:is|are|of)?|bet(?:ting)?)\s+(\d{1,5})\s*(?:points|pts)\b|\b(\d{1,5})\s*(?:points|pts) (?:on it|on this|each|a side)\b/i.exec(text);
  if (m) return { type: "POINTS", amount: Number(m[1] ?? m[2]) };
  return null;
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

function extractFacts(raw: string, n: Names, opts: { lenient?: boolean; answered?: boolean } = {}): Facts {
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
  const clubs = findClubs(text, n);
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
  const rec = findRecord(text);

  // ---- sides ----
  let sides: VoiceSide[] = [];
  let explicit = false;
  const add = (p: string | null | undefined) => {
    if (p && !hasPerson(sides, p)) sides.push({ label: p });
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
  const vsIdx = toks.findIndex((t, i) => VS_WORD.test(t.l) && walk(leftOf(i), -1, pickFor(i)).length > 0 && walk(i + 1, 1, pickFor(i)).length > 0);
  const teamCue = new RegExp(String.raw`${NAME_RE}\s+(?:and|&)\s+${NAME_RE}\s+(?:are|is|will be|['’]re)\s+(?:a |on a |on the same |one |the same )?team`, "iu").exec(text);
  if (vsIdx >= 0) {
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
  if (rec) {
    const subj = who(rec.subject, rec.at);
    const opp = rec.opponent ? who(rec.opponent, rec.at + 1) : null;
    add(subj);
    add(opp);
  }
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
    let subj = who(rec.subject, rec.at);
    let wins = rec.wins;
    let verb = rec.verb;
    const said = rec.opponent ? who(rec.opponent, rec.at + 1) : null;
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
    subj ??= f.sides[0]?.label ?? null;
    if (subj) {
      const holder = subj;
      const opp = said ?? (f.sides.length === 2 ? peopleOn(f.sides.find((s) => !peopleOn(s).some((p) => eq(p, holder))) ?? f.sides[1])[0] : null);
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
  f.teams = clubs.filter((c) => teamOf.has(c)).map((c) => ({ side: teamOf.get(c)!, label: c.club })).filter((t, i, a) => a.findIndex((x) => eq(x.side, t.side)) === i);
  if (!f.activity && (f.teams.length || /\b(both teams (?:to )?score|btts)\b/i.test(text))) f.activity = "fifa";

  // ---- game ----
  const toN = TO_N.exec(text);
  const bestOf = new RegExp(String.raw`\bbest (?:of|out of) ${NUM}\b`, "i").exec(text);
  const holes = /\b(\d{1,2})\s*holes?\b/i.exec(text);
  const minutes = /\b(?:after|for)\s+(\d{1,3})\s*(?:minutes?|mins?)\b/i.exec(text);
  const race = /\b([a-z]+ race)\b/i.exec(text);
  const nvn = /\b(?:1\s?v\s?1|one on one|one-on-one|1 on 1)\b/i.test(text) ? "1v1" : /\b(?:2\s?v\s?2|two on two|2 on 2|doubles)\b/i.test(text) ? "2v2" : null;
  f.holes = holes ? Number(holes[1]) : null;
  f.minutes = minutes ? Number(minutes[1]) : null;
  f.race = Boolean(race && !/^(the|a|this|that|to|foot) race$/i.test(race[1]));
  const toNumber = toN ? Number(toN[2]) : null;
  if (!f.activity && ((toNumber != null && [7, 11, 15, 21].includes(toNumber)) || nvn === "1v1")) f.activity = "pickup basketball";
  const hoops = f.activity === "pickup basketball";
  if (toNumber != null) f.game = hoops ? `game to ${toNumber}` : `first to ${toNumber}`;
  else if (bestOf) f.game = `best of ${toNum(bestOf[1])}`;
  else if (f.holes) f.game = `${f.holes} holes`;
  else if (f.minutes) f.game = `${f.minutes} minutes`;
  else if (f.race) f.game = race![1].toLowerCase();
  else if (nvn) f.game = nvn;
  else if (f.sides.length === 2) f.game = f.sides.every((s) => !s.members) ? "1v1" : f.sides.every((s) => s.members?.length === 2) ? "2v2" : null;

  // ---- modifiers ----
  const cls = clauses(text);
  /** Who "he" / "she" is when it leads a handicap: after a record, the record holder ("AJ beat TJ 8 of 10, now he's on one foot" is AJ). */
  const pronounSubject = (at: number): string | null => {
    if (rec && f.record && rec.end <= at) {
      const between = toks.filter((t) => t.at >= rec.end && t.at < at).map((t) => person(t)).filter((p): p is string => Boolean(p) && !eq(p!, n.me));
      if (between.length) return between[between.length - 1];
      if (!eq(f.record.name, n.me)) return f.record.name;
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
    else if (f.game === "2v2" && f.sides.length === 1) {
      const people = uniq(fresh.flatMap(peopleOn)).filter((p) => !hasPerson(f.sides, p));
      if (people.length) f.sides = [f.sides[0], sideOf(people, n.me)];
    } else f.sides = [...f.sides, ...fresh.flatMap(peopleOn).filter((p) => !hasPerson(f.sides, p)).map((p) => ({ label: p }))];
    // A lone name ("Rishi") that no pattern caught.
    if (!a.sides.length) {
      const lone = tokenize(answer).map((t) => nameOf(t.w, heard, true) ?? candidateName(t.w, heard)).filter((p): p is string => Boolean(p) && !hasPerson(f.sides, p!));
      if (f.game === "2v2" && f.sides.length === 1 && lone.length) f.sides = [f.sides[0], sideOf(lone, n.me)];
      else f.sides = [...f.sides, ...uniq(lone).map((p) => ({ label: p }))];
    }
    f.sides = f.sides.slice(0, 8);
    if (!f.game && f.sides.length === 2) f.game = f.sides.every((s) => !s.members) ? "1v1" : null;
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

// ---------------- lines ----------------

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

const EVEN = "No record or modifier was stated, so chance is even 0.500000.";
const ORDINAL = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh"];

function followUpFor(f: Facts, lines: VoiceLine[], answered: boolean, n: Names): VoiceFollowUp | null {
  if (!sidesEnough({ sides: f.sides, lines, game: f.game })) {
    if (f.asked?.slot === "sides") return f.asked;
    const first = f.specs[0];
    if (f.chore) return { question: `Who is responsible for the ${f.chore.name}?`, slot: "sides" };
    if (f.game === "2v2" && f.sides.length === 1) return { question: "Who is the other team in this 2v2?", slot: "sides" };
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
    if (zVoiceBetParse.safeParse(out).success) return asProposition(raw, ctx ?? {}, out) ?? out;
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
  const known = [ctx.me, ...(ctx.friends ?? [])].filter(Boolean).map((n) => n!.toLowerCase());
  // Lowercase speech only counts when the first word is someone we know (or "I"); typed capitals count as a name.
  if (first !== "i" && !known.includes(first) && !/^\p{Lu}/u.test(t)) return null;
  try {
    const again = parseSpoken(`Will ${t}`, ctx);
    if (again.behavior !== "create" || again.sides.length === 0) return null;
    // Keep the claim as the user said it ("TJ does the dishes before 9pm"), with the name spelled properly.
    const rest = t.split(/\s+/).slice(1).join(" ");
    const claim = `${first === "i" ? "I" : again.sides[0].label} ${rest}`;
    const fixed = { ...again, lines: again.lines.map((l) => (/^will\s/i.test(l.label) ? { ...l, label: claim } : l)) };
    return zVoiceBetParse.safeParse(fixed).success ? fixed : null;
  } catch {
    return null;
  }
}

function parseSpoken(text: string, ctx: VoiceCtx): VoiceBetParse {
  const me = ctx.me?.trim() || "Me";
  const friends = (ctx.friends ?? []).map((x) => x.trim()).filter(Boolean);
  const names: Names = { me, known: uniq([me, ...friends]) };
  const t = clean(text.length > 2000 ? text.slice(0, 2000) : text);
  const answer = ctx.answer ? clean(ctx.answer) : "";

  const refused = precheckRefusal(t, { me, friends }) ?? (answer ? precheckRefusal(answer, { me, friends }) : null);
  if (refused) return refusalParse(refused.category === "self_harm" ? `${refused.reason} ${CRISIS_HELP.detail}.` : refused.reason);

  // Speech-to-text: no capitals, no commas, spelled-out numbers. Read it as the same bet, typed.
  const spoken = normalizeSpeech(t);
  names.known = uniq([...names.known, ...discoverNames(spoken, names)]);

  const prior = answer && ctx.prior && ctx.prior.behavior !== "refuse" ? ctx.prior : null;
  const f = prior ? factsFromPrior(prior) : extractFacts(spoken, names);
  if (answer) {
    if (!prior) f.asked = null;
    mergeAnswer(f, normalizeSpeech(answer) || answer, names);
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
