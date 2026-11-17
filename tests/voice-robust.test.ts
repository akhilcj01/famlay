import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { joinInitials, normalizeSpeech } from "@/lib/voice/normalize";
import { zVoiceBetParse, type VoiceCtx } from "@/lib/voice/types";

/**
 * What browser speech-to-text and real people actually produce: no capitals, no commas, spelled-out
 * numbers, "versus", filler. The 15 fixtures in tests/voice-evals.test.ts pin the typed form; this
 * file pins the spoken forms of the same bets.
 */
const CTX: VoiceCtx = { me: "Ana", friends: ["Ana", "Ben"] };
const HANDLES: VoiceCtx = { me: "Anaab12", friends: ["Anaab12", "Benab12"] };
const CREW: VoiceCtx = { me: "Akhil", friends: ["Akhil", "AJ", "TJ", "Rishi", "Rohan"] };

type Mod = [kind: "advantage" | "disadvantage", appliesTo: string, text?: string];
type Case = {
  /** Which class of input the row covers. */
  kind: string;
  text: string;
  ctx?: VoiceCtx;
  behavior?: "create" | "clarify";
  sides: string[];
  record?: [name: string, wins: number, games: number] | null;
  mods?: Mod[];
  chance: number | null;
  chanceOn?: string | null;
  source: string;
  /** First line: market type, and the number when it has one. */
  line?: [type: string, line?: number | null, label?: string];
  game?: string | null;
  followUpSlot?: string;
};

const CASES: Case[] = [
  // ---- the two failures from the report, verbatim ----
  {
    kind: "report 1: lowercase, no punctuation, number words, pronoun",
    text: "aj versus tj one on one basketball aj beat tj eight of ten now he's on one foot",
    sides: ["AJ", "TJ"],
    record: ["AJ", 8, 10],
    mods: [["disadvantage", "AJ", "on one foot"]],
    chance: 0.65,
    chanceOn: "AJ",
    source: "laplace+modifier",
    line: ["moneyline"],
    game: "1v1",
  },
  {
    kind: "report 2: usernames with digits",
    text: "Anaab12 vs Benab12 1v1 basketball, Anaab12 beat Benab12 8 of 10, now playing on one foot",
    ctx: HANDLES,
    sides: ["Anaab12", "Benab12"],
    record: ["Anaab12", 8, 10],
    mods: [["disadvantage", "Anaab12", "on one foot"]],
    chance: 0.65,
    chanceOn: "Anaab12",
    source: "laplace+modifier",
    line: ["moneyline"],
  },

  // ---- case and punctuation ----
  {
    kind: "all caps",
    text: "AJ VERSUS TJ ONE ON ONE BASKETBALL AJ BEAT TJ EIGHT OF TEN NOW HE'S ON ONE FOOT",
    sides: ["AJ", "TJ"],
    record: ["AJ", 8, 10],
    mods: [["disadvantage", "AJ"]],
    chance: 0.65,
    source: "laplace+modifier",
  },
  { kind: "all caps, short", text: "ME VS BEN", sides: ["Ana", "Ben"], chance: 0.5, source: "even", line: ["moneyline"] },
  {
    kind: "handles in lowercase, no punctuation",
    text: "anaab12 vs benab12 1v1 basketball anaab12 beat benab12 8 of 10 now playing on one foot",
    ctx: HANDLES,
    sides: ["Anaab12", "Benab12"],
    record: ["Anaab12", 8, 10],
    mods: [["disadvantage", "Anaab12"]],
    chance: 0.65,
    source: "laplace+modifier",
  },
  { kind: "handles not in friends, lowercase", text: "mike99 vs sam_2 to 21", sides: ["Mike99", "Sam_2"], chance: 0.5, source: "even", line: ["first_to", 21] },
  { kind: "friends list spelling wins over what was said", text: "ana vs BEN to 11", sides: ["Ana", "Ben"], chance: 0.5, source: "even", line: ["first_to", 11] },
  {
    kind: "no punctuation, record holder said second",
    text: "tj vs aj aj beat tj 8 of 10 now he's on one foot",
    sides: ["TJ", "AJ"],
    record: ["AJ", 8, 10],
    mods: [["disadvantage", "AJ"]],
    chance: 0.65,
    chanceOn: "AJ",
    source: "laplace+modifier",
  },

  // ---- versus and pairing words ----
  { kind: "versus", text: "me versus ben", sides: ["Ana", "Ben"], chance: 0.5, source: "even", game: "1v1" },
  { kind: "v", text: "aj v tj", sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "v.", text: "me v. ben", sides: ["Ana", "Ben"], chance: 0.5, source: "even" },
  { kind: "vs.", text: "me vs. ben", sides: ["Ana", "Ben"], chance: 0.5, source: "even" },
  { kind: "against", text: "me against ben", sides: ["Ana", "Ben"], chance: 0.5, source: "even" },
  { kind: "playing", text: "aj is playing tj in ping pong", sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "plays", text: "ben plays me in chess", sides: ["Ben", "Ana"], chance: 0.5, source: "even" },
  { kind: "takes on", text: "aj takes on tj at chess", sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "and I", text: "ben and i are playing to 11", sides: ["Ben", "Ana"], chance: 0.5, source: "even", line: ["first_to", 11], game: "game to 11" },
  { kind: "me and X", text: "me and ben one v one", sides: ["Ana", "Ben"], chance: 0.5, source: "even", game: "1v1" },
  { kind: "one on one / 1 V 1 / to eleven", text: "me v ben 1 V 1 to eleven", sides: ["Ana", "Ben"], chance: 0.5, source: "even", line: ["first_to", 11], game: "game to 11" },
  { kind: "two on two, one pair named", text: "two on two me and ben", behavior: "clarify", sides: ["Ana + Ben"], chance: null, source: "even", game: "2v2", followUpSlot: "sides" },
  { kind: "names in an unambiguous slot", text: "dad vs mom at scrabble", sides: ["Dad", "Mom"], chance: 0.5, source: "even" },
  { kind: "my brother / my dad", text: "my brother vs my dad at golf", sides: ["Brother", "Dad"], chance: 0.5, source: "even" },
  { kind: "X or Y, lowercase strangers", text: "sam or alex who wins", sides: ["Sam", "Alex"], chance: 0.5, source: "even" },
  { kind: "food is not people", text: "pizza or tacos", behavior: "clarify", sides: [], chance: null, source: "even", followUpSlot: "sides" },
  { kind: "activities are not people", text: "basketball vs soccer", behavior: "clarify", sides: [], chance: null, source: "even", followUpSlot: "sides" },
  { kind: "bare target", text: "me vs ben to 11", sides: ["Ana", "Ben"], chance: 0.5, source: "even", line: ["first_to", 11] },
  { kind: "number word target", text: "me vs ben first to five", sides: ["Ana", "Ben"], chance: 0.5, source: "even", line: ["first_to", 5] },

  // ---- records ----
  { kind: "8 out of 10", text: "i beat ben 8 out of 10", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], chance: 0.75, chanceOn: "Ana", source: "laplace" },
  { kind: "eight out of the last ten", text: "aj beat tj eight out of the last ten", sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "won 8 of our last 10", text: "aj won 8 of our last 10 against tj", sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "8 times out of 10", text: "me vs ben i beat him 8 times out of 10", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "is 8 and 2 against", text: "aj is 8 and 2 against tj", sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "eight and two against", text: "aj is eight and two against tj", sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "8-2 vs", text: "aj is 8-2 vs tj", sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "I've won 3 of 10", text: "i've won 3 of 10 against ben", sides: ["Ana", "Ben"], record: ["Ana", 3, 10], chance: 0.333333, chanceOn: "Ana", source: "laplace" },
  { kind: "he beat me 7 of 10", text: "me vs ben he beat me 7 of 10", sides: ["Ana", "Ben"], record: ["Ben", 7, 10], chance: 0.666667, chanceOn: "Ben", source: "laplace" },
  { kind: "he beat me, number words and a comma", text: "me vs ben, he beat me seven of ten", sides: ["Ana", "Ben"], record: ["Ben", 7, 10], chance: 0.666667, chanceOn: "Ben", source: "laplace" },
  { kind: "has beaten me", text: "ben has beaten me 7 out of the last 10 times", sides: ["Ana", "Ben"], record: ["Ben", 7, 10], chance: 0.666667, chanceOn: "Ben", source: "laplace" },
  { kind: "lost to", text: "i lost to ben 7 of 10", sides: ["Ana", "Ben"], record: ["Ana", 3, 10], chance: 0.333333, source: "laplace" },
  { kind: "filler inside a record", text: "me vs ben like i won like 8 of 10", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], chance: 0.75, source: "laplace" },

  { kind: "present tense record", text: "me vs ben i win 8 out of 10 times", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "he beats me", text: "me vs ben he beats me 7 of 10", sides: ["Ana", "Ben"], record: ["Ben", 7, 10], chance: 0.666667, chanceOn: "Ben", source: "laplace" },

  // ---- handicaps and edges, on the right side ----
  {
    kind: "I'm playing left handed",
    text: "me vs ben i beat him 8 of 10 but i'm playing left handed",
    sides: ["Ana", "Ben"],
    record: ["Ana", 8, 10],
    mods: [["disadvantage", "Ana", "left handed"]],
    chance: 0.65,
    source: "laplace+modifier",
  },
  {
    kind: "he has to shoot with his off hand",
    text: "me vs ben i beat him 8 of 10 he has to shoot with his off hand",
    sides: ["Ana", "Ben"],
    record: ["Ana", 8, 10],
    mods: [["disadvantage", "Ben", "with his off hand"]],
    chance: 0.916667,
    chanceOn: "Ana",
    source: "laplace+modifier",
  },
  { kind: "with one hand", text: "me vs ben i won 8 of 10 i'm playing with one hand", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], mods: [["disadvantage", "Ana", "with one hand"]], chance: 0.65, source: "laplace+modifier" },
  { kind: "blindfolded, named side", text: "aj vs tj aj beat tj 8 of 10 tj is blindfolded", sides: ["AJ", "TJ"], record: ["AJ", 8, 10], mods: [["disadvantage", "TJ", "blindfolded"]], chance: 0.916667, source: "laplace+modifier" },
  { kind: "no dribbling, implied side", text: "aj vs tj aj beat tj 8 of 10 no dribbling", sides: ["AJ", "TJ"], record: ["AJ", 8, 10], mods: [["disadvantage", "AJ", "no dribbling"]], chance: 0.65, source: "laplace+modifier" },
  {
    kind: "spotting him 5 points",
    text: "me vs ben i beat ben 8 of 10 i'm spotting him 5 points",
    sides: ["Ana", "Ben"],
    record: ["Ana", 8, 10],
    mods: [["disadvantage", "Ana", "spotting 5 points"]],
    chance: 0.65,
    source: "laplace+modifier",
    line: ["spread", 5],
  },
  { kind: "home court", text: "me vs ben i won 8 of 10 he has home court", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], mods: [["advantage", "Ben", "home court"]], chance: 0.65, chanceOn: "Ana", source: "laplace+modifier" },
  { kind: "well rested", text: "me vs ben i won 8 of 10 and he's well rested", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], mods: [["advantage", "Ben", "well rested"]], chance: 0.65, source: "laplace+modifier" },
  { kind: "fresh legs", text: "me vs ben i won 8 of 10 he's got fresh legs", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], mods: [["advantage", "Ben", "fresh legs"]], chance: 0.65, source: "laplace+modifier" },
  { kind: "hes without the apostrophe", text: "me vs ben 1v1 i won 6 of 8 hes hungover", sides: ["Ana", "Ben"], record: ["Ana", 6, 8], mods: [["disadvantage", "Ben", "hungover"]], chance: 0.833333, source: "laplace+modifier" },
  {
    kind: "two handicaps in one breath",
    text: "me vs ben i'm left handed and he's hungover",
    sides: ["Ana", "Ben"],
    mods: [["disadvantage", "Ana", "left handed"], ["disadvantage", "Ben", "hungover"]],
    chance: 0.5,
    source: "even",
  },
  { kind: "named side after but", text: "aj beat tj 8 of 10 but tj has home court", sides: ["AJ", "TJ"], record: ["AJ", 8, 10], mods: [["advantage", "TJ", "home court"]], chance: 0.65, chanceOn: "AJ", source: "laplace+modifier" },
  { kind: "vague height still asks once", text: "me vs ben he's taller", behavior: "clarify", sides: ["Ana", "Ben"], mods: [], chance: 0.5, source: "even", followUpSlot: "modifiers" },
  { kind: "vague skill still asks once", text: "me vs ben he's way better than me", behavior: "clarify", sides: ["Ana", "Ben"], mods: [], chance: 0.5, source: "even", followUpSlot: "modifiers" },

  // ---- first person ----
  { kind: "me vs ben", text: "me vs ben", sides: ["Ana", "Ben"], chance: 0.5, chanceOn: "Ana", source: "even" },
  { kind: "lowercase i with a record", text: "i beat ben 8 of 10", sides: ["Ana", "Ben"], record: ["Ana", 8, 10], chance: 0.75, chanceOn: "Ana", source: "laplace" },
  { kind: "i'm playing X", text: "i'm playing ben tonight", sides: ["Ana", "Ben"], chance: 0.5, source: "even" },
  { kind: "me or X", text: "who wins me or ben", sides: ["Ana", "Ben"], chance: 0.5, source: "even" },

  // ---- lines ----
  { kind: "over under 2 and a half", text: "me vs ben fifa over under 2 and a half goals", sides: ["Ana", "Ben"], chance: 0.5, chanceOn: "Over 2.5", source: "user_set", line: ["over_under", 2.5, "Total goals"] },
  { kind: "over under two point five", text: "me vs ben fifa over under two point five", sides: ["Ana", "Ben"], chance: 0.5, source: "user_set", line: ["over_under", 2.5] },
  { kind: "the over under is", text: "me vs ben fifa the over under is 2 and a half", sides: ["Ana", "Ben"], chance: 0.5, source: "user_set", line: ["over_under", 2.5] },
  { kind: "o u 2.5", text: "me vs ben fifa o u 2.5", sides: ["Ana", "Ben"], chance: 0.5, source: "user_set", line: ["over_under", 2.5] },
  { kind: "both teams to score", text: "me vs ben fifa both teams to score", sides: ["Ana", "Ben"], chance: 0.5, chanceOn: "Yes", source: "even", line: ["yes_no", null, "Both teams to score"] },
  { kind: "both teams will score", text: "me vs ben fifa both teams will score", sides: ["Ana", "Ben"], chance: 0.5, source: "even", line: ["yes_no", null, "Both teams to score"] },
  { kind: "first to score", text: "me vs ben fifa first to score", sides: ["Ana", "Ben"], chance: 0.5, chanceOn: "Ana", source: "even", line: ["moneyline", null, "First to score"] },
  { kind: "spoken handicap", text: "me vs ben in ping pong spot me three points", sides: ["Ana", "Ben"], mods: [["disadvantage", "Ben", "spotting 3 points"]], chance: 0.5, source: "user_set", line: ["spread", 3] },

  // ---- filler ----
  { kind: "um okay so ... you know", text: "um okay so me vs ben to 11 you know", sides: ["Ana", "Ben"], chance: 0.5, source: "even", line: ["first_to", 11] },
  { kind: "hey callit, I bet, who wins", text: "hey callit i bet aj beats tj one on one who wins", sides: ["AJ", "TJ"], chance: 0.5, source: "even", game: "1v1" },
  { kind: "bet that", text: "bet that aj beats tj", sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "filler around a record", text: "okay so um aj against tj in pool and aj has won seven of the last ten", sides: ["AJ", "TJ"], record: ["AJ", 7, 10], chance: 0.666667, source: "laplace" },
  { kind: "a spoken yes/no claim", text: "bet aj can't eat 10 wings in 5 minutes", sides: ["AJ"], chance: 0.5, chanceOn: "Yes", source: "even", line: ["yes_no"] },
  { kind: "a spoken yes/no question", text: "will ben do the dishes by 8", sides: ["Ben"], chance: 0.5, source: "even", line: ["yes_no"] },

  // ---- spelled-out initials ----
  { kind: "initials spelled out, known friends", text: "a j versus t j one on one a j beat t j 8 of 10", ctx: CREW, sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, chanceOn: "AJ", source: "laplace", game: "1v1" },
  { kind: "dotted initials", text: "A.J. vs T.J.", ctx: CREW, sides: ["AJ", "TJ"], chance: 0.5, source: "even", line: ["moneyline"] },
  { kind: "dotted initials, lowercase, with a record", text: "a.j. beat t.j. eight of ten", ctx: CREW, sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "capital letters apart", text: "A J vs T J", ctx: CREW, sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "initials after vs", text: "me vs a j", ctx: CREW, sides: ["Akhil", "AJ"], chance: 0.5, source: "even" },
  { kind: "initials of strangers in a name slot", text: "d k versus m r", ctx: CREW, sides: ["DK", "MR"], chance: 0.5, source: "even" },
  { kind: "stranger initials, heard once then reused", text: "a k vs m r one on one a k beat m r eight of ten", ctx: CREW, sides: ["AK", "MR"], record: ["AK", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "initials on a team", text: "me and d k vs rishi and t j", ctx: CREW, sides: ["Akhil + DK", "Rishi + TJ"], chance: 0.5, source: "even", game: "2v2" },
  { kind: "the article a is not an initial", text: "a game to 11 me vs rohan", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "even", line: ["first_to", 11] },
  { kind: "the pronoun i is not an initial", text: "i beat t j 8 of 10", ctx: CREW, sides: ["Akhil", "TJ"], record: ["Akhil", 8, 10], chance: 0.75, chanceOn: "Akhil", source: "laplace" },
  { kind: "i v tj is me versus TJ", text: "i v tj", ctx: CREW, sides: ["Akhil", "TJ"], chance: 0.5, source: "even" },
  { kind: "a and i in an ordinary sentence", text: "plan a i guess me vs rohan", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "even" },

  // ---- score-style records ----
  { kind: "beat 8 to 2", text: "AJ beat TJ 8 to 2", ctx: CREW, sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, chanceOn: "AJ", source: "laplace" },
  { kind: "beat eight to two", text: "aj beat tj eight to two", ctx: CREW, sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "is up 8-2 on", text: "aj is up 8-2 on tj", ctx: CREW, sides: ["AJ", "TJ"], record: ["AJ", 8, 10], chance: 0.75, source: "laplace" },
  { kind: "we're 5 and 5, nobody else named", text: "we're 5 and 5", ctx: CREW, behavior: "clarify", sides: ["Akhil"], record: ["Akhil", 5, 10], chance: null, source: "even", followUpSlot: "sides" },
  { kind: "we're five and five", text: "me vs rohan we're five and five", ctx: CREW, sides: ["Akhil", "Rohan"], record: ["Akhil", 5, 10], chance: 0.5, source: "laplace" },
  { kind: "i'm 3 and 7 against", text: "i'm 3 and 7 against rohan", ctx: CREW, sides: ["Akhil", "Rohan"], record: ["Akhil", 3, 10], chance: 0.333333, chanceOn: "Akhil", source: "laplace" },
  { kind: "i'm 3 and 7, opponent from the sides", text: "me vs rohan i'm 3 and 7", ctx: CREW, sides: ["Akhil", "Rohan"], record: ["Akhil", 3, 10], chance: 0.333333, source: "laplace" },
  { kind: "he leads the series 6-4", text: "me vs rohan he leads the series 6-4", ctx: CREW, sides: ["Akhil", "Rohan"], record: ["Rohan", 6, 10], chance: 0.583333, chanceOn: "Rohan", source: "laplace" },
  { kind: "leads a named opponent", text: "rohan leads me 6-4", ctx: CREW, sides: ["Akhil", "Rohan"], record: ["Rohan", 6, 10], chance: 0.583333, source: "laplace" },
  { kind: "2 for 10 against", text: "tj is 2 for 10 against aj", ctx: CREW, sides: ["TJ", "AJ"], record: ["TJ", 2, 10], chance: 0.25, chanceOn: "TJ", source: "laplace" },
  { kind: "my record against him", text: "me vs rohan my record against him is 3-7", ctx: CREW, sides: ["Akhil", "Rohan"], record: ["Akhil", 3, 10], chance: 0.333333, source: "laplace" },
  { kind: "has a 6-4 record against", text: "aj has a 6-4 record against tj", ctx: CREW, sides: ["AJ", "TJ"], record: ["AJ", 6, 10], chance: 0.583333, source: "laplace" },
  { kind: "one game's score is not a record", text: "me vs rohan i won 11 to 9 last night", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "even" },
  { kind: "a score over ten is not a record", text: "aj beat tj 11 to 9", ctx: CREW, sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "yesterday's score is not a record", text: "aj beat tj 5 to 3 yesterday", ctx: CREW, sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "a score that ends on the game target", text: "aj vs tj game to 7 aj beat tj 7 to 5", ctx: CREW, sides: ["AJ", "TJ"], chance: 0.5, source: "even", line: ["first_to", 7] },
  { kind: "first to 11 is not a record", text: "me vs rohan first to 11", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "even", line: ["first_to", 11] },
  { kind: "game to 21 is not a record", text: "aj vs tj game to 21", ctx: CREW, sides: ["AJ", "TJ"], chance: 0.5, source: "even", line: ["first_to", 21] },
  { kind: "over under is not a record", text: "me vs rohan fifa over under 8.5", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "user_set", line: ["over_under", 8.5] },
  { kind: "we're 6 and 4 does not say who leads", text: "me vs rohan we're 6 and 4", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "even" },
  { kind: "heights are not records", text: "me vs rohan i'm 6-2 and he's 5-10", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "even" },
  { kind: "a live score is not a record", text: "me vs rohan i'm up 6 to 4 right now", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "even" },
  { kind: "a score nobody on the bet holds", text: "the score is 3 and 2 me vs rohan", ctx: CREW, sides: ["Akhil", "Rohan"], chance: 0.5, source: "even" },

  // ---- group sides ----
  { kind: "the boys vs the girls", text: "the boys vs the girls", ctx: CREW, sides: ["The boys", "The girls"], chance: 0.5, chanceOn: "The boys", source: "even", line: ["moneyline"], game: null },
  { kind: "shirts vs skins", text: "shirts vs skins", ctx: CREW, sides: ["Shirts", "Skins"], chance: 0.5, source: "even", game: null },
  { kind: "team X vs team Y", text: "team akhil vs team tj", ctx: CREW, sides: ["Team Akhil", "Team TJ"], chance: 0.5, source: "even" },
  { kind: "teams that are not people", text: "team rocket vs team magma", ctx: CREW, sides: ["Team Rocket", "Team Magma"], chance: 0.5, source: "even" },
  { kind: "two named pairs", text: "me and rishi vs aj and tj", ctx: CREW, sides: ["Akhil + Rishi", "AJ + TJ"], chance: 0.5, source: "even", game: "2v2" },
  { kind: "adjective groups with a target", text: "old guys against young guys in pickup to 21", ctx: CREW, sides: ["Old guys", "Young guys"], chance: 0.5, source: "even", line: ["first_to", 21], game: "game to 21" },
  { kind: "a pair against a group", text: "me and rishi vs the girls", ctx: CREW, sides: ["Akhil + Rishi", "The girls"], chance: 0.5, source: "even" },
  { kind: "a group with a record", text: "the boys vs the girls the girls won 8 of 10", ctx: CREW, sides: ["The boys", "The girls"], record: ["The girls", 8, 10], chance: 0.75, chanceOn: "The girls", source: "laplace" },
  { kind: "a group record by adjective", text: "old guys vs young guys young guys are up 6-4 on old guys", ctx: CREW, sides: ["Old guys", "Young guys"], record: ["Young guys", 6, 10], chance: 0.583333, source: "laplace" },
  { kind: "the world is not a side", text: "me against the world", ctx: CREW, behavior: "clarify", sides: [], chance: null, source: "even", followUpSlot: "sides" },
  { kind: "activities are still not groups", text: "the basketball vs the soccer", ctx: CREW, behavior: "clarify", sides: [], chance: null, source: "even", followUpSlot: "sides" },

  // ---- an edge with no number asks once ----
  { kind: "I usually win", text: "me vs rohan i usually win", ctx: CREW, behavior: "clarify", sides: ["Akhil", "Rohan"], chance: 0.5, source: "even", followUpSlot: "modifiers" },
  { kind: "he always beats me", text: "me vs rohan he always beats me", ctx: CREW, behavior: "clarify", sides: ["Akhil", "Rohan"], chance: 0.5, source: "even", followUpSlot: "modifiers" },
  { kind: "she never loses to him", text: "aj vs tj she never loses to him", ctx: CREW, behavior: "clarify", sides: ["AJ", "TJ"], chance: 0.5, source: "even", followUpSlot: "modifiers" },
  { kind: "beats me every time", text: "me vs rohan he beats me every time", ctx: CREW, behavior: "clarify", sides: ["Akhil", "Rohan"], chance: 0.5, source: "even", followUpSlot: "modifiers" },
  { kind: "usually, with the number", text: "me vs rohan i usually win 8 of 10", ctx: CREW, sides: ["Akhil", "Rohan"], record: ["Akhil", 8, 10], chance: 0.75, source: "laplace" },

  // ---- two-letter Title Case ----
  { kind: "Aj / Tj from speech-to-text, not friends", text: "Aj versus Tj", sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "Aj / Tj, friends", text: "Aj versus Tj", ctx: CREW, sides: ["AJ", "TJ"], chance: 0.5, source: "even" },
  { kind: "unknown two-letter pair", text: "Zk vs Qp", sides: ["ZK", "QP"], chance: 0.5, source: "even" },
  { kind: "Al and Ed are names", text: "Al vs Ed", sides: ["Al", "Ed"], chance: 0.5, source: "even" },
  { kind: "Jo and Bo are names", text: "Jo versus Bo", sides: ["Jo", "Bo"], chance: 0.5, source: "even" },
  { kind: "Ty and Mo are names", text: "Ty vs Mo at chess", sides: ["Ty", "Mo"], chance: 0.5, source: "even" },
  { kind: "Vi is a name", text: "Vi vs me", sides: ["Vi", "Ana"], chance: 0.5, source: "even" },
  { kind: "lowercase al and ed are names", text: "al vs ed to 11", sides: ["Al", "Ed"], chance: 0.5, source: "even", line: ["first_to", 11] },
  { kind: "lowercase cj and dj are initials", text: "cj vs dj", sides: ["CJ", "DJ"], chance: 0.5, source: "even" },
];

describe("spoken forms the rules parser must read", () => {
  it("covers at least 100 phrasings", () => {
    expect(CASES.length).toBeGreaterThanOrEqual(100);
  });

  for (const c of CASES) {
    it(`${c.kind}: ${c.text.slice(0, 70)}`, () => {
      const p = parseVoiceBet(c.text, c.ctx ?? CTX);
      expect(zVoiceBetParse.safeParse(p).success).toBe(true);
      expect(p.behavior).toBe(c.behavior ?? "create");
      expect(p.sides.map((s) => s.label)).toEqual(c.sides);
      if (c.record === undefined || c.record === null) expect(p.record).toBeNull();
      else expect([p.record?.name, p.record?.wins, p.record?.games]).toEqual(c.record);
      if (c.mods) {
        expect(p.modifiers.map((m) => [m.kind, m.appliesTo])).toEqual(c.mods.map(([kind, on]) => [kind, on]));
        c.mods.forEach(([, , text], i) => {
          if (text) expect(p.modifiers[i].text).toBe(text);
        });
      } else expect(p.modifiers).toEqual([]);
      expect(p.chance == null ? null : Number(p.chance.toFixed(6))).toBe(c.chance);
      if (c.chanceOn !== undefined) expect(p.chanceOn).toBe(c.chanceOn);
      expect(p.chanceSource).toBe(c.source);
      if (c.line) {
        expect(p.lines[0]?.market_type).toBe(c.line[0]);
        if (c.line.length > 1) expect(p.lines[0]?.line).toBe(c.line[1]);
        if (c.line[2]) expect(p.lines[0]?.label).toBe(c.line[2]);
      }
      if (c.game !== undefined) expect(p.game).toBe(c.game);
      // Sides and a line are there: nothing left to ask (the ambiguity rule is the one exception).
      if (c.followUpSlot) expect(p.followUp?.slot).toBe(c.followUpSlot);
      else {
        expect(p.followUp).toBeNull();
        expect(p.lines.length).toBeGreaterThan(0);
      }
      // Every two-way line sums to 1.
      for (const l of p.lines) if (l.sides.length === 2) expect(l.sides[0].chance + l.sides[1].chance).toBeCloseTo(1, 6);
    });
  }

  it("the record math is shown for the spoken form exactly as for the typed one", () => {
    const spoken = parseVoiceBet("aj versus tj one on one basketball aj beat tj eight of ten now he's on one foot", CTX);
    expect(spoken.lines[0].sides).toEqual([{ label: "AJ", chance: 0.65 }, { label: "TJ", chance: 0.35 }]);
    expect(spoken.reasoning).toContain("9/12 = 0.750000");
    expect(spoken.reasoning).toContain("0.5 + 0.25 * 0.6 = 0.650000");
    expect(spoken.record).toEqual({ name: "AJ", wins: 8, games: 10, opponent: "TJ" });
    expect(spoken.activity).toBe("pickup basketball");
  });

  it("a known name is a whole token: Ben is not benny, and a handle keeps its digits", () => {
    const p = parseVoiceBet("Anaab12 vs Benab12, game to 11", HANDLES);
    expect(p.sides.map((s) => s.label)).toEqual(["Anaab12", "Benab12"]);
    const q = parseVoiceBet("me vs benab12 to 11", HANDLES);
    expect(q.sides.map((s) => s.label)).toEqual(["Anaab12", "Benab12"]);
    const r = parseVoiceBet("ben12 vs ana", CTX);
    expect(r.sides.map((s) => s.label)).toEqual(["Ben12", "Ana"]);
  });

  it("group sides carry members only when people were named", () => {
    expect(parseVoiceBet("me and rishi vs aj and tj", CREW).sides).toEqual([
      { label: "Akhil + Rishi", members: ["Akhil", "Rishi"] },
      { label: "AJ + TJ", members: ["AJ", "TJ"] },
    ]);
    expect(parseVoiceBet("team akhil vs team tj", CREW).sides).toEqual([
      { label: "Team Akhil", members: ["Akhil"] },
      { label: "Team TJ", members: ["TJ"] },
    ]);
    expect(parseVoiceBet("the boys vs the girls", CREW).sides).toEqual([{ label: "The boys" }, { label: "The girls" }]);
    const mixed = parseVoiceBet("me and rishi vs the girls", CREW).sides;
    expect(mixed).toEqual([{ label: "Akhil + Rishi", members: ["Akhil", "Rishi"] }, { label: "The girls" }]);
  });

  it("a record held by 'he' waits for the reply that says who he is", () => {
    const asked = parseVoiceBet("he leads the series 6-4", CREW);
    expect(asked.behavior).toBe("clarify");
    expect(asked.followUp?.slot).toBe("sides");
    expect(asked.record).toBeNull();
    const p = parseVoiceBet("he leads the series 6-4", { ...CREW, answer: "me and rohan" });
    expect(p.sides.map((s) => s.label)).toEqual(["Akhil", "Rohan"]);
    expect(p.record).toEqual({ name: "Rohan", wins: 6, games: 10, opponent: "Akhil" });
    expect(p.chanceSource).toBe("laplace");
    expect(p.chanceOn).toBe("Rohan");
    expect(Number(p.chance?.toFixed(6))).toBe(0.583333);
  });

  it("an edge with no number is asked about once, then never again", () => {
    const first = parseVoiceBet("me vs rohan he always beats me", CREW);
    expect(first.followUp?.slot).toBe("modifiers");
    expect(first.reasoning).toContain("skill");
    const p = parseVoiceBet("me vs rohan he always beats me", { ...CREW, answer: "he won 7 of 10" });
    expect(p.followUp).toBeNull();
    expect(p.record).toEqual({ name: "Rohan", wins: 7, games: 10, opponent: "Akhil" });
    expect(parseVoiceBet("me vs rohan he always beats me", { ...CREW, answer: "no idea" }).followUp).toBeNull();
  });

  it("stakes survive the spoken form", () => {
    expect(parseVoiceBet("me versus ben one on one to eleven loser buys lunch", CTX).stake).toEqual({ type: "MEALS", amount: 1 });
    expect(parseVoiceBet("me vs ben 1v1 for 50 points", CTX).stake).toEqual({ type: "POINTS", amount: 50 });
  });

  it("a spoken reply to the sides question is read the same way", () => {
    const p = parseVoiceBet("first to eleven tonight", { ...CTX, answer: "me and tj" });
    expect(p.sides.map((s) => s.label)).toEqual(["Ana", "TJ"]);
    expect(p.followUp).toBeNull();
    expect(p.behavior).toBe("create");
  });
});

describe("normalizeSpeech", () => {
  const md = readFileSync(join(__dirname, "../team/research/voice-evals.md"), "utf8");
  const FIXTURES = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(md)![1]) as { id: string; prompt: string }[];

  it("leaves every typed fixture prompt exactly as it is", () => {
    expect(FIXTURES).toHaveLength(15);
    for (const f of FIXTURES) expect(normalizeSpeech(f.prompt), f.id).toBe(f.prompt);
  });

  const REWRITES: [string, string][] = [
    ["aj versus tj one on one", "aj vs tj 1v1"],
    ["me v. ben 1 V 1", "me vs ben 1v1"],
    ["two on two fifa", "2v2 fifa"],
    ["aj beat tj eight of ten", "aj beat tj 8 of 10"],
    ["i beat him 8 times out of 10", "i beat him 8 out of 10"],
    ["aj is eight and two against tj", "aj is 8 and 2 against tj"],
    ["first to eleven", "first to 11"],
    ["game to twenty one", "game to 21"],
    ["over under 2 and a half goals", "over under 2.5 goals"],
    ["over under two point five", "over under 2.5"],
    ["o u 2.5", "o/u 2.5"],
    ["both teams will score", "both teams to score"],
    ["um okay so me vs ben you know", "me vs ben"],
    ["hey callit me vs ben who wins", "me vs ben"],
    ["aj takes on tj", "aj vs tj"],
  ];
  for (const [said, read] of REWRITES) it(`"${said}" reads as "${read}"`, () => expect(normalizeSpeech(said)).toBe(read));

  const KNOWN = ["Akhil", "AJ", "TJ", "Rishi", "Rohan"];
  const INITIALS: [string, string][] = [
    ["a j versus t j", "AJ versus TJ"],
    ["A.J. vs T.J.", "AJ vs TJ"],
    ["a.j. beat t.j. eight of ten", "AJ beat TJ eight of ten"],
    ["A. J. vs me", "AJ vs me"],
    ["me vs d k", "me vs DK"],
    ["d k beat m r", "DK beat MR"],
    ["a game to 11", "a game to 11"],
    ["i a game", "i a game"],
    ["i v tj", "i v tj"],
    ["plan a b c", "plan a b c"],
    ["o u 2.5", "o u 2.5"],
    ["e.g. me vs ben", "e.g. me vs ben"],
    ["tip off at 7 p.m. sharp", "tip off at 7 p.m. sharp"],
    ["me vs ben 1 v 1", "me vs ben 1 v 1"],
  ];
  for (const [said, read] of INITIALS) it(`initials: "${said}" reads as "${read}"`, () => expect(joinInitials(said, KNOWN)).toBe(read));

  it("score words become digits, and the typed fixtures still come back unchanged with friends known", () => {
    expect(normalizeSpeech("aj beat tj eight to two")).toBe("aj beat tj 8 to 2");
    expect(normalizeSpeech("we're five and five")).toBe("we're 5 and 5");
    expect(normalizeSpeech("tj is two for ten against aj")).toBe("tj is 2 for 10 against aj");
    expect(normalizeSpeech("over under 2 and a half goals")).toBe("over under 2.5 goals");
    for (const f of FIXTURES) expect(normalizeSpeech(f.prompt, [...KNOWN, "Maya", "Jordan", "Ben"]), f.id).toBe(f.prompt);
  });

  it("keeps the words that only look like filler or numbers", () => {
    expect(normalizeSpeech("I like over 220.5")).toBe("I like over 220.5");
    expect(normalizeSpeech("on one foot")).toBe("on one foot");
    expect(normalizeSpeech("three pointers, me vs TJ")).toBe("three pointers, me vs TJ");
    expect(normalizeSpeech("AJ beat TJ 8 of 10, call it 60/40")).toBe("AJ beat TJ 8 of 10, call it 60/40");
    expect(normalizeSpeech("Bet AJ can't eat 10 wings in 5 minutes")).toBe("Bet AJ can't eat 10 wings in 5 minutes");
  });
});

describe("never throws", () => {
  const valid = (text: string, ctx: VoiceCtx = CTX) => {
    const p = parseVoiceBet(text, ctx);
    const ok = zVoiceBetParse.safeParse(p);
    expect(ok.success, JSON.stringify(String(text).slice(0, 80))).toBe(true);
    expect(["create", "clarify", "refuse"]).toContain(p.behavior);
    if (p.behavior === "create") expect(p.followUp).toBeNull();
    if (p.behavior === "clarify") expect(p.followUp).not.toBeNull();
    return p;
  };

  it("nothing readable asks the one sides question", () => {
    const noise = ["", "   ", "\n\t", "...", "?!", "\u{1F525}\u{1F525}\u{1F525}", "\u{1F3C0} \u{1F3C0}", "asdf qwer zxcv", "x".repeat(1200), "12345 67890", "um", "uh okay so like"];
    for (const text of noise) {
      const p = valid(text);
      expect(p.behavior, JSON.stringify(text.slice(0, 40))).toBe("clarify");
      expect(p.sides).toEqual([]);
      expect(p.followUp).toEqual({ question: "Who is on each side?", slot: "sides" });
      expect(p.chance).toBeNull();
    }
  });

  it("odd arguments are still a parse", () => {
    valid(undefined as unknown as string);
    valid(null as unknown as string);
    valid(42 as unknown as string);
    valid("me vs ben", null as unknown as VoiceCtx);
    valid("me vs ben", { me: 7 as unknown as string, friends: "ben" as unknown as string[] });
    valid("me vs ben", { me: "", friends: [] });
    valid("me vs ben", { ...CTX, answer: "\u{1F525}", prior: { nope: true } as never });
    valid("a".repeat(60) + " vs " + "b".repeat(60));
    valid(Array.from({ length: 30 }, (_, i) => `Name${i}`).join(" and ") + " vs Zed");
    valid(Array.from({ length: 200 }, () => "vs").join(" "));
    valid(Array.from({ length: 150 }, () => "aj beat tj 8 of 10").join(" "));
  });

  it("200 generated strings: no throw, schema-valid, and fast", () => {
    // A small seeded generator, so a failure is reproducible.
    let seed = 20261113;
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
    const WORDS = [
      "me", "i", "i'm", "he", "he's", "him", "she", "ben", "Ben", "ana", "aj", "tj", "AJ", "Anaab12", "mike_99", "vs", "versus", "v", "v.", "against", "and", "or", "&", "+",
      "beat", "beats", "won", "lost", "to", "of", "out", "the", "last", "times", "is", "are", "playing", "plays", "takes", "on", "one", "two", "eight", "ten", "eleven",
      "1v1", "2v2", "1", "V", "8", "10", "2.5", "-3.5", "+2", "11", "0", "999999", "8-2", "60/40", "70%", "percent", "over", "under", "o", "u", "o/u", "half", "a", "point", "five",
      "first", "game", "best", "foot", "hand", "left", "handed", "blindfolded", "hungover", "taller", "better", "home", "court", "fresh", "legs", "rested", "well", "no", "dribbling",
      "spotting", "spot", "give", "points", "goals", "both", "teams", "score", "basketball", "fifa", "chess", "poker", "golf", "dishes", "race", "parlay", "team", "bet", "that",
      "um", "uh", "like", "you", "know", "okay", "so", "hey", "callit", "who", "wins", "will", "can", "can't", "now", "but", "loser", "buys", "dinner", "for", "50", "cents", "$5",
      ",", ".", "?", "!", ";", ":", "\u{1F525}", "\u{1F3C0}", "é", "中文", "'", "\"", "(", ")", "_", "__", "'s", "’s", "—", "\u0000", "\n",
    ];
    const started = Date.now();
    for (let i = 0; i < 200; i++) {
      const n = 1 + Math.floor(rnd() * 40);
      let text = Array.from({ length: n }, () => pick(WORDS)).join(rnd() < 0.15 ? "" : " ");
      if (rnd() < 0.15) text = text.toUpperCase();
      if (rnd() < 0.1) text = text.repeat(1 + Math.floor(rnd() * 6)).slice(0, 1200);
      const ctx: VoiceCtx = rnd() < 0.5 ? CTX : rnd() < 0.5 ? HANDLES : {};
      valid(text, ctx);
      if (rnd() < 0.2) valid(text, { ...ctx, answer: Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => pick(WORDS)).join(" ") });
    }
    expect(Date.now() - started).toBeLessThan(10000);
  });
});
