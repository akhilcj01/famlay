/**
 * Deterministic voice-to-bet parser: what /api/voice-bet answers with when the model is off, slow
 * or wrong. Pure and framework-free. Reads:
 *   sides       "X vs/versus Y", "me and Rohan vs Sam and Dev", else the people a record/club/"against" names
 *   clubs       "X is Barcelona", "I'm Arsenal", "X plays as Real Madrid" (labels only, never a side)
 *   record      "X has won 3 of the last 10 games", "AJ has beat TJ eight out of ten times", "X is 7-3 against Y"
 *   format      1v1 / one on one, 2v2 / two on two, teams, yes/no ("will X ...")
 *   game        FC/FIFA, 2K, basketball, chess, ... (lib/voice/types GAME_TYPES ids)
 *   conditions  "but now AJ is playing on one foot" -> a signed adjustPct toward the other side
 *   lines       total goals, match result, both teams to score, winner, spread, total points,
 *               first to N, best of N, O/U N, "how many times will X say Y"
 *   stake       $20 / 20 bucks, loser buys dinner, 25 cents, 100 points
 */
import { extractStatedLines } from "../nl/lines";
import { findTeam } from "../odds/teams";
import { baseProbability, capAdjust } from "./odds";
import { GAME_TYPES, gameType, type VoiceCondition, type VoiceDraft, type VoiceFollowUp, type VoiceFormat, type VoiceLine, type VoiceRecord, type VoiceSide, type VoiceStake } from "./types";

export type FallbackCtx = {
  /** The signed-in user's name: "me"/"I" become this. */
  me?: string;
  /** Names already on the draft (append mode) or friends: matched case-insensitively. */
  known?: string[];
  /** Answers to follow-ups, by id. */
  answers?: Record<string, string>;
  /** Append mode: don't seed default lines or ask follow-ups. */
  append?: boolean;
  /** Append mode: the sides on screen (conditions and records are read against them). */
  sides?: [VoiceSide, VoiceSide];
  format?: VoiceFormat;
};

// ---------------- words ----------------

const NUM_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, a: 1, an: 1,
};
const NUM = String.raw`(\d{1,4}|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty)`;
export function toNum(s: string | undefined): number | null {
  if (!s) return null;
  const l = s.toLowerCase();
  if (/^\d+(\.\d+)?$/.test(l)) return Number(l);
  return l in NUM_WORDS ? NUM_WORDS[l] : null;
}

const ME = new Set(["me", "i", "myself", "i'm", "im", "i've", "ive", "my"]);
const OTHER_PRONOUNS = new Set(["he", "him", "she", "her", "they", "them", "he's", "she's"]);
const CONJ = new Set(["and", "&", "+", "plus", "with"]);

/** Words that never name a person. */
const NOT_NAME = new Set(
  (
    "a an the and or but so to of on in at for with by from vs v versus against is are was were be been am do does did will would should could can got get " +
    "has have had who what when where why how which that this these those it its it's there here now then just also too still again only even ever never " +
    "win wins won beat beats lose loses lost play plays playing played game games match matches time times last next first best round rounds set sets " +
    "lines line total totals goals goal points point score scores result results both teams team spread winner odds over under side sides record " +
    "one two three four five six seven eight nine ten eleven twelve twenty " +
    "fifa fc ea 2k nba basketball hoops pickup ball chess poker uno cards card board catan monopoly golf pool tennis pickleball bowling darts cornhole " +
    "ping pong trivia running run fitness eating drinking chores dares dare video tonight today tomorrow weekend later lol bet bets betting odds " +
    "yes no nope yeah ok okay hey so like um uh hmm well alright right foot hand leg arm blindfolded injured tired"
  ).split(" "),
);

const isNameWord = (w: string) => /^[\p{L}][\p{L}'’-]*$/u.test(w) && !NOT_NAME.has(w.toLowerCase()) && !/^\d/.test(w);

/** Canonical display for a name token ("aj" -> "AJ", "rohan" -> "Rohan", "me" -> ctx.me). */
function displayName(w: string, ctx: FallbackCtx): string {
  const clean = w.replace(/['’]s$/i, "");
  const l = clean.toLowerCase();
  if (ME.has(l)) return ctx.me || "Me";
  const known = ctx.known?.find((k) => k.toLowerCase() === l);
  if (known) return known;
  if (clean !== l) return clean; // already has capitals
  return clean.length <= 2 ? clean.toUpperCase() : clean[0].toUpperCase() + clean.slice(1);
}

function asName(w: string, ctx: FallbackCtx, requireCap: boolean): string | null {
  const clean = w.replace(/['’]s$/i, "");
  const l = clean.toLowerCase();
  if (ME.has(l)) return ctx.me || "Me";
  if (ctx.known?.some((k) => k.toLowerCase() === l)) return displayName(clean, ctx);
  if (!isNameWord(clean)) return null;
  if (requireCap && !/^\p{Lu}/u.test(clean)) return null;
  return displayName(clean, ctx);
}

const tokens = (s: string) => s.match(/[\p{L}\p{N}'’&+-]+|[,.;:!?()]/gu) ?? [];

/** Names next to a "vs": walk away from it while it reads "Name (and Name)*". */
function walkNames(toks: string[], ctx: FallbackCtx): string[] {
  const names: string[] = [];
  let expectName = true;
  for (const t of toks) {
    if (/^[,.;:!?()]$/.test(t)) break;
    const l = t.toLowerCase();
    if (CONJ.has(l) && l !== "with") {
      if (!names.length) break;
      expectName = true;
      continue;
    }
    if (!expectName) break;
    const n = asName(t, ctx, false);
    if (!n) break;
    names.push(n);
    expectName = false;
  }
  return names;
}

// ---------------- sides ----------------

const VS = /\s+(?:vs\.?|v\.?|versus)\s+/i;
const AGAINST = /\s+against\s+/i;

function sidesFromVs(text: string, ctx: FallbackCtx): [string[], string[]] | null {
  for (const re of [VS, AGAINST]) {
    const m = re.exec(text);
    if (!m) continue;
    const left = walkNames(tokens(text.slice(0, m.index)).reverse(), ctx).reverse();
    const right = walkNames(tokens(text.slice(m.index + m[0].length)), ctx);
    if (left.length && right.length) return [dedupe(left), dedupe(right)];
  }
  return null;
}

const dedupe = (xs: string[]) => xs.filter((x, i) => xs.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);

// ---------------- record ----------------

const NAME_RE = String.raw`([\p{L}][\p{L}'’-]*)`;

type RawRecord = { subject: string; opponent?: string; wins: number; games: number; text: string; lost: boolean };

function findRecord(text: string): RawRecord | null {
  // "Akhil has won 3 of the last 10 games against Rohan", "AJ has beat TJ eight out of ten times", "I've lost 2 of 5"
  const r1 = new RegExp(
    String.raw`\b${NAME_RE}(?:['’]ve|\s+has|\s+have|\s+had)?\s+(?:already\s+)?(won|beat|beaten|beats|wins|lost|loses|lose)\s+(?:(?:to|against)\s+)?(?:${NAME_RE}\s+)?${NUM}\s+(?:of|out of|outta|in)\s+(?:the\s+|their\s+|our\s+)?(?:last\s+|past\s+)?${NUM}(?:\s+(?:games?|times?|matches|rounds?|tries))?(?:\s+(?:against|vs\.?|versus|with)\s+${NAME_RE})?`,
    "iu",
  );
  const m1 = r1.exec(text);
  if (m1) {
    const wins = toNum(m1[4]);
    const games = toNum(m1[5]);
    if (wins != null && games != null && games > 0 && wins <= games) {
      const opp = m1[3] && toNum(m1[3]) == null ? m1[3] : m1[6];
      return { subject: m1[1], opponent: opp, wins, games, text: m1[0].trim(), lost: /^los/i.test(m1[2]) };
    }
  }
  // "AJ is 7-3 against TJ", "I'm 6 and 4 vs Sam"
  const r2 = new RegExp(String.raw`\b${NAME_RE}(?:['’]m|\s+is|\s+are|\s+went|\s+am)\s+${NUM}\s*(?:-|–|and|to)\s*${NUM}\s+(?:against|vs\.?|versus|on|over)\s+${NAME_RE}`, "iu");
  const m2 = r2.exec(text);
  if (m2) {
    const w = toNum(m2[2]);
    const l = toNum(m2[3]);
    if (w != null && l != null && w + l > 0) return { subject: m2[1], opponent: m2[4], wins: w, games: w + l, text: m2[0].trim(), lost: false };
  }
  return null;
}

// ---------------- clubs ----------------

const CLUB_STOP = /^(and|but|lines?|then|so|while|with|vs|versus|in|on|at|for|the|is|are|playing|plays|now|who|tonight|today)$/i;

function findClubs(text: string, ctx: FallbackCtx): { who: string; club: string }[] {
  const out: { who: string; club: string }[] = [];
  const re = new RegExp(String.raw`\b(?:${NAME_RE}\s+(?:is|plays as|playing as|picks|picked|takes|took|has|gets|got|as|with|on)|(I['’]m|I am|I['’]ll be|I will be|I play as|I'm playing as))\s+(?:the\s+)?([\p{L}][\p{L}'’-]*(?:\s+[\p{L}][\p{L}'’-]*){0,3})`, "giu");
  for (const m of text.matchAll(re)) {
    const who = m[1] ?? "I";
    if (!m[1] && !m[2]) continue;
    const words = m[3].split(/\s+/);
    const keep: string[] = [];
    for (const w of words) {
      if (CLUB_STOP.test(w)) break;
      keep.push(w);
    }
    if (!keep.length) continue;
    // Longest prefix that is a known team, else a capitalized phrase.
    let club: string | null = null;
    for (let n = keep.length; n >= 1 && !club; n--) {
      const cand = keep.slice(0, n).join(" ");
      const t = findTeam(cand);
      if (t && t.name.toLowerCase().startsWith(cand.toLowerCase().slice(0, 4))) club = cand.split(/\s+/).map((w) => (/^\p{Ll}/u.test(w) ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
    }
    if (!club) {
      const caps: string[] = [];
      for (const w of keep) {
        if (!/^\p{Lu}/u.test(w)) break;
        caps.push(w);
      }
      if (caps.length) club = caps.join(" ");
    }
    if (!club || /^(playing|on|up|better|way|much|taller|faster|good|bad|injured|tired)$/i.test(club)) continue;
    const name = asName(who.replace(/['’](m|ll).*$/i, "").replace(/\s+.*$/, ""), ctx, true) ?? (/^i/i.test(who) ? ctx.me || "Me" : null);
    if (!name || name.toLowerCase() === club.toLowerCase()) continue;
    if (!out.some((o) => o.who === name)) out.push({ who: name, club });
  }
  return out;
}

// ---------------- game + format ----------------

const GAME_RES: [string, RegExp][] = [
  ["2k", /\b(nba ?2k\d*|2k\d*)\b/i],
  ["fc", /\b(fifa|ea ?fc|ea sports fc|fc ?2\d|fc26|fc|ultimate team|pro clubs)\b/i],
  ["chess", /\bchess\b/i],
  ["poker", /\b(poker|hold ?'?em|texas holdem)\b/i],
  ["cards", /\b(uno|card game|cards|blackjack|spades|hearts|rummy|gin|crazy eights|go fish|euchre)\b/i],
  ["board", /\b(catan|monopoly|scrabble|board ?game|risk|ticket to ride|codenames|checkers|backgammon|settlers|wingspan)\b/i],
  ["pingpong", /\b(ping ?pong|table tennis)\b/i],
  ["pickleball", /\bpickle ?ball\b/i],
  ["tennis", /\btennis\b/i],
  ["basketball", /\b(basketball|hoops|bball|b-ball|pickup|threes|free throws|to 21|to 11|hoop)\b/i],
  ["golf", /\b(golf|mini ?golf|putt|putting|holes)\b/i],
  ["pool", /\b(pool|billiards|8[- ]ball|9[- ]ball|eight ball|nine ball)\b/i],
  ["bowling", /\b(bowling|bowl|strikes)\b/i],
  ["darts", /\bdarts?\b/i],
  ["cornhole", /\b(cornhole|bags)\b/i],
  ["trivia", /\b(trivia|quiz|jeopardy|kahoot)\b/i],
  ["eating", /\b(eat|eats|eating|burrito|hot ?dogs?|wings?|pizza|taco|burger|ramen|spicy)\b/i],
  ["drinking", /\b(drink|drinks|chug|chugs|beer|pint|liter|litre)\b/i],
  ["chores", /\b(dishes|laundry|vacuum|trash|chores?|clean)\b/i],
  ["running", /\b(run|runs|running|mile|5k|10k|marathon|sprint|race)\b/i],
  ["fitness", /\b(push ?ups?|pull ?ups?|sit ?ups?|plank|bench|squat|deadlift|burpees?|gym|workout)\b/i],
  ["travel", /\b(flight|plane|airport|uber|train|land|lands|arrive|arrives|road trip)\b/i],
  ["work", /\b(exam|midterm|final|grade|class|homework|boss|promotion|meeting|interview)\b/i],
  ["dares", /\b(dare|dares|ice bath|cold plunge|prank)\b/i],
  ["watch", /\b(nfl|nba|mlb|nhl|premier league|champions league|super bowl|world cup|lakers|celtics|warriors|knicks|chiefs|eagles|cowboys|yankees|dodgers)\b/i],
  ["life", /\b(show up|on time|late|text back|wake up|wedding|date|move out)\b/i],
];

export function detectGame(text: string, hasClubs = false): string | null {
  for (const [id, re] of GAME_RES) if (re.test(text)) return id;
  if (hasClubs || /\b(total goals|both teams to score|btts|match result|clean sheet)\b/i.test(text)) return "fc";
  return null;
}

function detectFormat(text: string): VoiceFormat | null {
  if (/\b(1\s?v\s?1|1 on 1|one on one|one-on-one|one v one|heads[- ]up)\b/i.test(text)) return "1v1";
  if (/\b(2\s?v\s?2|2 on 2|two on two|two v two|doubles)\b/i.test(text)) return "2v2";
  if (/\b([3-9])\s?v\s?\1\b|\b(three on three|four on four|five on five|teams of)\b/i.test(text)) return "teams";
  return null;
}

const ACTIVITY: Record<string, string> = { fc: "FC", "2k": "2K", basketball: "Basketball", "1v1": "1v1", "2v2": "2v2", watch: "Watch party", custom: "Bet" };
export const activityFor = (id: string) => ACTIVITY[id] ?? gameType(id).label;

// ---------------- conditions ----------------

const PENALTIES: [RegExp, number, string][] = [
  [/\b(one (foot|leg|hand|arm)|single (leg|hand)|blind ?fold(ed)?|eyes closed|injured|sprained|broken (arm|leg|wrist|ankle|finger)|on crutches|hurt (his|her|their|my) (ankle|knee|back|wrist|hand|foot))\b/i, -25, "a major physical handicap"],
  [/\b(off ?hand|weak hand|left hand(ed)?|wrong hand|non-?dominant|barefoot|no shoes|upside down|handicapped|sitting down|one eye)\b/i, -15, "a real handicap on technique"],
  [/\b(tired|hungover|hung over|drunk|buzzed|sick|rusty|jet ?lagged|sleepy|hasn'?t played|out of practice|cramping|sore)\b/i, -10, "a small edge lost to form"],
];
const BOOSTS: [RegExp, number, string][] = [
  [/\b(way better|much better|pro|semi-?pro|plays (in a|on a) league|varsity)\b/i, 20, "a big skill gap"],
  [/\b(better|head start|home court|home field|has been practicing|practiced|warmed up|on fire|hot streak|in form)\b/i, 10, "a small edge"],
  [/\b(taller|faster|stronger|bigger)\b/i, 5, "a physical edge"],
];
const HANDICAP_HINT = /\b(playing (with|on|without)|has to|must|can only|can'?t use|cannot use|without (his|her|their|my))\b/i;

function clauses(text: string): string[] {
  return text
    .split(/[.;!?,]+(?=\s|$)|\s(?=but\s)/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

function conditionText(clause: string, subjectWord: string | null): string {
  let t = clause.replace(/^(but|and|so|also|plus|now|but now|and now|except|though|however)[\s,]+/i, "").replace(/^now\s+/i, "");
  if (subjectWord) t = t.replace(new RegExp(String.raw`^${subjectWord.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:['’]s)?\s+`, "i"), "");
  t = t.replace(/^(is|are|will be|['’]s|['’]m|am|has to be|has to|gets to|gets)\s+/i, "");
  return t.replace(/\s+/g, " ").trim().slice(0, 120);
}

function findConditions(text: string, sides: [VoiceSide, VoiceSide], ctx: FallbackCtx, recordText?: string): VoiceCondition[] {
  const out: VoiceCondition[] = [];
  const sideOf = (name: string) => sides.findIndex((s) => s.people.some((p) => p.toLowerCase() === name.toLowerCase()) || s.label.toLowerCase() === name.toLowerCase());
  for (const c of clauses(text)) {
    if (recordText && c.includes(recordText)) continue;
    let delta = 0;
    let why = "";
    for (const [re, d, w] of PENALTIES)
      if (re.test(c)) {
        delta = d;
        why = w;
        break;
      }
    if (!delta && !/\b(won|beat|lost)\b/i.test(c))
      for (const [re, d, w] of BOOSTS)
        if (re.test(c)) {
          delta = d;
          why = w;
          break;
        }
    if (!delta && HANDICAP_HINT.test(c) && /\b(but|now)\b/i.test(c)) {
      delta = -10;
      why = "a handicap";
    }
    if (!delta) continue;
    // Who it's about: the first side person named in the clause, else I/me.
    let subject: number = -1;
    let subjectWord: string | null = null;
    for (const t of tokens(c)) {
      const n = ME.has(t.toLowerCase()) ? ctx.me || "Me" : t;
      const i = sideOf(n);
      if (i >= 0) {
        subject = i;
        subjectWord = t;
        break;
      }
    }
    if (subject < 0) continue;
    const favors = (delta < 0 ? 1 - subject : subject) as 0 | 1;
    const mag = Math.abs(delta);
    const adjustPct = favors === 0 ? mag : -mag;
    const who = sides[subject].label;
    const text1 = conditionText(c, subjectWord);
    out.push({
      text: text1 || c.slice(0, 120),
      favors,
      adjustPct,
      reason: `${who} ${delta < 0 ? "playing with" : "has"} ${why}: ${mag} points ${delta < 0 ? "toward" : "for"} ${delta < 0 ? sides[favors].label : who}.`,
    });
  }
  return out;
}

// ---------------- lines ----------------

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function findLines(text: string, sides: [VoiceSide, VoiceSide], game: string, ctx: FallbackCtx): VoiceLine[] {
  const t = text.toLowerCase();
  const lines: VoiceLine[] = [];
  const add = (l: VoiceLine) => {
    if (!lines.some((x) => x.kind === l.kind && x.label.toLowerCase() === l.label.toLowerCase())) lines.push(l);
  };
  const soccer = gameType(game).model === "soccer";
  const stated = extractStatedLines(text, { me: ctx.me });

  // Keyword lines, in the order they were said.
  const found: [number, VoiceLine][] = [];
  const at = (re: RegExp) => {
    const m = re.exec(t);
    return m ? m.index : -1;
  };
  const push = (re: RegExp, l: VoiceLine) => {
    const i = at(re);
    if (i >= 0) found.push([i, l]);
  };
  push(/\b(total goals|goals total|combined goals|how many goals)\b/, { kind: "total", label: "Total goals", unit: "goals" });
  push(/\b(match result|full[- ]time result|1x2|win draw win|three[- ]way)\b/, { kind: "match_result", label: "Match result" });
  push(/\b(both teams (to )?score|btts|both score)\b/, { kind: "btts", label: "Both teams to score" });
  push(/\b(winner|who wins|to win|moneyline|money line)\b/, { kind: "winner", label: "Winner" });
  push(/\b(total points|points total|combined points|total score)\b/, { kind: "total", label: "Total points", unit: "points", line: undefined });
  for (const m of t.matchAll(/\btotal (pins|strokes|kills|makes|threes|buckets|runs|laps|reps|pushups|wings)\b/g)) found.push([m.index!, { kind: "total", label: `Total ${m[1]}`, unit: m[1] }]);
  {
    const m = new RegExp(String.raw`\bfirst to ${NUM}\b`, "i").exec(text);
    const n = toNum(m?.[1]);
    if (m && n) found.push([m.index, { kind: "first_to", label: `First to ${n}`, line: n }]);
  }
  {
    const m = new RegExp(String.raw`\bbest (?:of|out of) ${NUM}\b`, "i").exec(text);
    const n = toNum(m?.[1]);
    if (m && n && n > 1) found.push([m.index, { kind: "first_to", label: `Best of ${n}`, line: Math.ceil(n / 2) }]);
  }
  // "how many times will Rohan say shoot", "how many threes will AJ make"
  for (const m of text.matchAll(new RegExp(String.raw`\bhow many (times|[\p{L}]+) (?:will|does|is|can) ${NAME_RE} (say|said|yell|scream|do|make|hit|score|eat|drink|get|use|text|call)\s*([^,.;?!]*)`, "giu"))) {
    const who = displayName(m[2], ctx);
    const unit = m[1].toLowerCase();
    const what = m[4].trim().replace(/^["“']|["”']$/g, "").replace(/\s+(in|during|tonight|today|this)\b.*$/i, "");
    const label = unit === "times" ? (/^say|yell|scream/i.test(m[3]) ? `Times ${who} says "${what || "it"}"`.slice(0, 80) : `Times ${who} ${m[3]}s ${what}`.trim().slice(0, 80)) : `${cap(unit)} ${who} ${m[3]}s`;
    found.push([m.index!, { kind: "prop_count", label, subject: who, line: 2.5, unit }]);
  }
  // Spread said as a word, with or without a number.
  if (/\b(spread|handicap|point spread)\b/.test(t) && !stated.some((s) => s.type === "spread")) push(/\b(spread|handicap|point spread)\b/, { kind: "spread", label: "Spread", unit: soccer ? "goals" : "points" });

  found.sort((a, b) => a[0] - b[0]);
  for (const [, l] of found) add(l);

  // Stated numbers: O/U lines and signed spreads.
  for (const s of stated) {
    if (s.type === "total") {
      const unit = s.unit || (soccer ? "goals" : "points");
      const same = lines.find((l) => l.kind === "total" && (l.unit === unit || (!s.unit && l.line == null)));
      if (same && same.line == null) same.line = s.line;
      else if (!lines.some((l) => l.kind === "total" && l.line === s.line)) add({ kind: "total", label: `Total ${unit}`, unit, line: s.line });
    } else {
      const idx = sides.findIndex((sd) => sd.people.concat(sd.label).some((p) => p.toLowerCase() === s.subject.toLowerCase()) || (ctx.me && s.subject === ctx.me && sd.people.includes(ctx.me)));
      const i = idx >= 0 ? idx : 0;
      const line0 = i === 0 ? s.line : -s.line;
      const existing = lines.find((l) => l.kind === "spread" && l.line == null);
      if (existing) existing.line = line0;
      else add({ kind: "spread", label: "Spread", line: line0, unit: soccer ? "goals" : "points" });
    }
  }
  // "AJ wins by 5+": a spread from the subject's side.
  {
    const m = new RegExp(String.raw`\b${NAME_RE} (?:wins|win|winning) by ${NUM}\+?`, "iu").exec(text);
    const n = toNum(m?.[2]);
    if (m && n) {
      const who = displayName(m[1], ctx);
      const i = sides.findIndex((sd) => sd.people.some((p) => p.toLowerCase() === who.toLowerCase()));
      const line = -(n - 0.5);
      if (!lines.some((l) => l.kind === "spread")) add({ kind: "spread", label: `${who} wins by ${n}+`, line: i === 1 ? -line : line, unit: soccer ? "goals" : "points" });
    }
  }
  return lines;
}

// ---------------- stake ----------------

function findStake(text: string): VoiceStake | undefined {
  let m = /\$\s?(\d+(?:\.\d{1,2})?)|\b(\d+(?:\.\d{1,2})?)\s*(?:dollars|bucks)\b/i.exec(text);
  if (m) return { type: "MONEY", amount: Number(m[1] ?? m[2]), text: m[0].trim() };
  m = /\b(\d+)\s*cents?\b|\ba (quarter|penny|nickel|dime)\b/i.exec(text);
  if (m) return { type: "CENTS", amount: m[1] ? Number(m[1]) : ({ quarter: 25, penny: 1, nickel: 5, dime: 10 } as Record<string, number>)[m[2].toLowerCase()], text: m[0].trim() };
  m = new RegExp(String.raw`\b(?:loser buys|loser pays for|buys?|for)\s+(?:a |the |${NUM}\s+)?(dinner|lunch|breakfast|meals?|drinks?|food|tacos|pizza|wings)\b`, "i").exec(text);
  if (m) return { type: "MEALS", amount: Math.max(1, toNum(m[1]) ?? 1), text: m[0].trim() };
  m = /\b(\d+)\s*(?:points|pts)\b|\bbragging rights\b/i.exec(text);
  if (m && !/\btotal points|points total|combined points\b/i.test(m[0])) return { type: "POINTS", amount: m[1] ? Number(m[1]) : 100, text: m[0].trim() };
  return undefined;
}

// ---------------- follow-ups ----------------

export const FOLLOW_UP_EDGE = "edge";
export const FOLLOW_UP_HEIGHT = "height";

function followUpsFor(d: Pick<VoiceDraft, "sides" | "record" | "conditions" | "format" | "gameType">, answers: Record<string, string>): VoiceFollowUp[] {
  if (d.format === "yesno" || d.format === "solo") return [];
  const [A, B] = d.sides;
  const out: VoiceFollowUp[] = [];
  if (!d.record && !d.conditions.length && !answers[FOLLOW_UP_EDGE]) out.push({ id: FOLLOW_UP_EDGE, question: "Who usually wins?", options: [A.label, B.label, "Even"] });
  if (d.gameType === "basketball" && !answers[FOLLOW_UP_HEIGHT]) out.push({ id: FOLLOW_UP_HEIGHT, question: "Who's taller?", options: [A.label, B.label, "Same"] });
  return out.slice(0, 3);
}

/** Known follow-up answers become conditions (so tapping a chip re-prices). */
export function answerConditions(sides: [VoiceSide, VoiceSide], answers: Record<string, string> = {}): VoiceCondition[] {
  const out: VoiceCondition[] = [];
  const pick = (a: string | undefined) => {
    if (!a) return -1;
    const l = a.trim().toLowerCase();
    return sides.findIndex((s) => s.label.toLowerCase() === l || s.people.some((p) => p.toLowerCase() === l));
  };
  const e = pick(answers[FOLLOW_UP_EDGE]);
  if (e >= 0) out.push({ text: `${sides[e].label} usually wins`, favors: e as 0 | 1, adjustPct: e === 0 ? 15 : -15, reason: "You said they usually win: 15 points their way." });
  const h = pick(answers[FOLLOW_UP_HEIGHT]);
  if (h >= 0) out.push({ text: `${sides[h].label} is taller`, favors: h as 0 | 1, adjustPct: h === 0 ? 5 : -5, reason: "Height matters on the court: 5 points." });
  return out;
}

// ---------------- main ----------------

const sideLabel = (people: string[]) => people.join(" + ").slice(0, 60);

export function parseVoiceFallback(raw: string, ctx: FallbackCtx = {}): VoiceDraft {
  const text = raw.normalize("NFKC").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim();
  const answers = ctx.answers ?? {};
  const rec = findRecord(text);
  const clubs = findClubs(text, ctx);

  // ---- people ----
  let pair = sidesFromVs(text, ctx);
  if (!pair) {
    const people: string[] = [];
    const addP = (w?: string, cap = true) => {
      if (!w) return;
      const n = asName(w, ctx, cap);
      if (n && !people.some((p) => p.toLowerCase() === n.toLowerCase())) people.push(n);
    };
    if (rec) {
      addP(rec.subject, false);
      addP(rec.opponent, false);
    }
    for (const c of clubs) addP(c.who, false);
    for (const m of text.matchAll(new RegExp(String.raw`\b(?:against|with|vs\.?|versus|and)\s+${NAME_RE}`, "giu"))) addP(m[1]);
    for (const k of ctx.known ?? []) if (new RegExp(String.raw`\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\b`, "i").test(text)) addP(k, false);
    if (people.length >= 2) pair = [[people[0]], [people[1]]];
    else if (people.length === 1) pair = [[people[0]], []];
  }

  const formatSaid = detectFormat(text);
  const yesNoAsk = /^(will|does|do|is|can|could|would|has|have|did)\b/i.test(text) || /\b(will|won't|can|can't)\s+[\p{L}]+\s+(actually|really|ever)\b/iu.test(text);
  let format: VoiceFormat;
  let sides: [VoiceSide, VoiceSide];
  if (pair && pair[1].length) {
    sides = [
      { label: sideLabel(pair[0]), people: pair[0] },
      { label: sideLabel(pair[1]), people: pair[1] },
    ];
    format = formatSaid ?? (pair[0].length === 1 && pair[1].length === 1 ? "1v1" : pair[0].length === 2 && pair[1].length === 2 ? "2v2" : "teams");
  } else if (yesNoAsk || !pair) {
    format = "yesno";
    sides = [
      { label: "Yes", people: pair?.[0] ?? [] },
      { label: "No", people: [] },
    ];
  } else {
    format = "solo";
    sides = [
      { label: pair[0][0], people: pair[0] },
      { label: "The field", people: [] },
    ];
  }
  if (ctx.sides) {
    sides = [{ ...ctx.sides[0], people: [...ctx.sides[0].people] }, { ...ctx.sides[1], people: [...ctx.sides[1].people] }];
    format = ctx.format ?? format;
  }
  for (const c of clubs) {
    const s = sides.find((sd) => sd.people.some((p) => p.toLowerCase() === c.who.toLowerCase()));
    if (s && !s.club) s.club = c.club;
  }

  // ---- record ----
  let record: VoiceRecord | undefined;
  if (rec) {
    const subj = ME.has(rec.subject.toLowerCase()) ? ctx.me || "Me" : displayName(rec.subject, ctx);
    let idx = sides.findIndex((s) => s.people.some((p) => p.toLowerCase() === subj.toLowerCase()));
    if (idx < 0 && OTHER_PRONOUNS.has(rec.subject.toLowerCase())) idx = sides.findIndex((s) => !s.people.includes(ctx.me || "Me"));
    if (idx < 0) idx = 0;
    // The record belongs to the side that won: "X lost 2 of 5" is the other side's 2 of 5.
    const owner = (rec.lost ? 1 - idx : idx) as 0 | 1;
    record = { sideIndex: owner, wins: rec.wins, games: rec.games, text: rec.text.slice(0, 120) };
  }

  // ---- game ----
  const detected = detectGame(text, clubs.length > 0);
  const game = detected ?? (format === "1v1" ? "1v1" : format === "2v2" ? "2v2" : "custom");

  // ---- conditions (heuristic points, capped so p stays in 3..97) ----
  const raw0 = [...findConditions(text, sides, ctx, rec?.text), ...answerConditions(sides, answers)];
  const base = baseProbability(record);
  const conditions: VoiceCondition[] = [];
  let sum = 0;
  for (const c of raw0) {
    const adj = capAdjust(base, sum, c.adjustPct);
    sum += adj;
    conditions.push({ ...c, adjustPct: adj });
  }

  // ---- lines ----
  let lines = findLines(text, sides, game, ctx);
  const g = gameType(game);
  if (!ctx.append) {
    if (format === "yesno") {
      if (!lines.some((l) => l.kind === "yesno")) lines.unshift({ kind: "yesno", label: "Happens" });
    } else if (!lines.length) lines = g.lines.map((l) => ({ ...l }));
    else if (!lines.some((l) => l.kind === "winner" || l.kind === "match_result" || l.kind === "first_to")) lines.unshift(g.model === "soccer" ? { kind: "match_result", label: "Match result" } : { kind: "winner", label: "Winner" });
  }

  const activity = activityFor(game) + (formatSaid && formatSaid !== "teams" && game !== formatSaid && format === formatSaid ? ` ${formatSaid}` : "");
  const stake = findStake(text);
  const ask = (stake ? text.replace(stake.text, "") : text).replace(/\s+(for|,)?\s*$/i, "").split(/[.?!]/)[0].trim();
  const title =
    format === "yesno"
      ? `${cap(ask).replace(/\s+for$/i, "").slice(0, 119)}?`
      : `${sides[0].label} vs ${sides[1].label} · ${activity}`.slice(0, 120);

  const draft: VoiceDraft = {
    title,
    activity: activity.slice(0, 60),
    gameType: game,
    format,
    sides,
    ...(record ? { record } : {}),
    conditions,
    ...(stake ? { stake } : {}),
    lines: lines.slice(0, 12),
    followUps: [],
    source: "rules",
  };
  draft.followUps = ctx.append ? [] : followUpsFor(draft, answers);
  return draft;
}

// ---------------- append mode ----------------

const sameLine = (a: VoiceLine, b: VoiceLine) => a.kind === b.kind && (a.label.toLowerCase() === b.label.toLowerCase() || (a.kind !== "total" && a.kind !== "prop_count" && a.kind !== "first_to"));

/**
 * Merge an addition ("add a line, over 3.5 goals", "and Rohan is playing with his off hand") into
 * the draft on screen: sides and game stay, new lines/conditions are appended, a new record or
 * stake replaces the old one, a stated number fills a line that had none.
 */
export function mergeDrafts(base: VoiceDraft, add: VoiceDraft): VoiceDraft {
  const lines = base.lines.map((l) => ({ ...l }));
  for (const l of add.lines) {
    const same = lines.find((x) => sameLine(x, l));
    if (same) {
      if (l.line != null) same.line = l.line;
    } else lines.push(l);
  }
  const conditions = [...base.conditions];
  for (const c of add.conditions) if (!conditions.some((x) => x.text.toLowerCase() === c.text.toLowerCase())) conditions.push(c);
  const sides = base.sides.map((s, i) => ({ ...s, club: s.club ?? add.sides[i]?.club })) as [VoiceSide, VoiceSide];
  const gameTypeId = base.gameType === "custom" || base.gameType === "1v1" || base.gameType === "2v2" ? (add.gameType !== "custom" && GAME_TYPES.some((g) => g.id === add.gameType) && !["1v1", "2v2"].includes(add.gameType) ? add.gameType : base.gameType) : base.gameType;
  return {
    ...base,
    gameType: gameTypeId,
    sides,
    record: add.record ?? base.record,
    conditions: conditions.slice(0, 6),
    stake: add.stake ?? base.stake,
    lines: lines.slice(0, 12),
    followUps: base.followUps,
  };
}
