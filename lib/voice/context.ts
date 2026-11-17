/**
 * A first estimate from what people say about the players when there is no head-to-head record:
 * how much each has played, height, weight, age. Pure and instant, so the line moves while the
 * user is still talking and still answers when the model is off or slow. The model's own estimate,
 * when it arrives, replaces this one (lib/voice/refine.ts).
 *
 * It is a rough prior, not a rating system: each factor nudges the log-odds and is capped, the
 * result is clipped to 8..92 percent, and the reasoning lists every factor so the user can see
 * what moved the line and drag the slider if they disagree.
 */
import { teamByName } from "../odds/teams";
import { round6 } from "./odds";
import type { VoiceBetParse, VoiceSide } from "./types";

type Facts = { plays?: number; years?: number; inches?: number; pounds?: number; age?: number; /** Usual time in seconds for the distance being raced (a mile pace, a 5K time). */ pace?: number; /** The player's own record: games played and games won. */ games?: number; wins?: number; /** Which stretch of the text the record came from (people named together share one). */ said?: number };

const WORD_NUM: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
  seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000, dozen: 12, couple: 2, few: 3,
};

/** "800", "1,200", "a hundred", "two hundred", "a couple", "a few thousand". */
function amount(raw: string): number | null {
  const t = raw.toLowerCase().replace(/,/g, "").replace(/\b(?:a|an|about|around|like|maybe|probably|roughly|over|almost|of)\b/g, " ").trim();
  if (/^\d+(\.\d+)?k$/.test(t)) return Number(t.slice(0, -1)) * 1000;
  if (/^\d+(\.\d+)?$/.test(t)) return Number(t);
  let total = 0;
  let seen = false;
  for (const w of t.split(/[\s-]+/).filter(Boolean)) {
    const v = /^\d+$/.test(w) ? Number(w) : WORD_NUM[w];
    if (v == null) return seen ? total : null;
    total = v >= 100 ? Math.max(1, total) * v : total + v;
    seen = true;
  }
  return seen ? total : null;
}

const NUMBERISH = String.raw`((?:(?:a|an|about|around|like|maybe|probably|roughly|over|almost)\s+)*(?:\d[\d,]*(?:\.\d+)?k?|(?:(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen|couple|few)(?:\s+of)?[\s-]*)+))`;
const PLAYS = new RegExp(`${NUMBERISH}\\s*(?:times|games|matches|rounds|races|hands|sets|rounds)\\b`, "i");
const YEARS = new RegExp(`${NUMBERISH}\\s*(?:years|yrs|seasons)\\b(?!\\s+old)`, "i");
/** "has played about 200 games and won 120", "played 50, won 15". */
const PLAYED_WON = new RegExp(`\\bplay(?:ed|s)?\\s+(?:(?!won\\b|and\\b|but\\b)[\\p{L}\\p{N}']+\\s+){0,3}?${NUMBERISH}\\s*(?:games|times|matches|rounds|races|hands|sets)?\\s*(?:together\\s*)?(?:,|and|but|with)?\\s*(?:(?:has|have|he's|she's|i've|we've|they've|only|just|has only|have only)\\s+)*(?:won|wins|winning)\\s+${NUMBERISH}`, "iu");
/** "20 games and he won 5", "300 times, won 200". */
const GAMES_WON = new RegExp(`${NUMBERISH}\\s*(?:games|times|matches|rounds|races|hands|sets)\\s*(?:,|and|but)?\\s*(?:(?:he|she|i|we|they|he's|she's|i've|has|have|only|just|of those)\\s+)*(?:won|wins)\\s+${NUMBERISH}`, "i");
/** "won 120 of 200", "wins 15 out of 50". */
const WON_OF = new RegExp(`\\b(?:won|wins|winning|made|makes|making|hit|hits|scored)\\s+${NUMBERISH}\\s*(?:of|out of|outta)\\s+(?:(?:the|his|her|my|their|our)\\s+)?(?:(?:last|past)\\s+)?${NUMBERISH}`, "i");
/** "120 wins in 200", "200 games, 120 wins". */
const WINS_IN = new RegExp(`${NUMBERISH}\\s*wins?\\s+(?:in|out of|from|over|of)\\s+${NUMBERISH}`, "i");
const GAMES_WINS = new RegExp(`${NUMBERISH}\\s*(?:games|matches)\\s*(?:,|and|with)?\\s*${NUMBERISH}\\s*wins?\\b`, "i");
/** "wins about 60 percent", "a 60% win rate". */
const WIN_RATE = /\b(?:wins?|winning|win rate(?: of| is)?|win percentage(?: of| is)?)\s+(?:about\s+|around\s+|like\s+|roughly\s+)?(\d{1,3})\s?(?:%|percent)|\b(\d{1,3})\s?(?:%|percent)\s+(?:win rate|of (?:his|her|my|their|the) games|of the time)/i;
/** "he's 5 for 20". */
const WINS_FOR = /\b(\d{1,5})\s+for\s+(?:(?:his|her|my|the|their)\s+)?(?:(?:last|past)\s+)?(\d{1,5})\b(?!\s*(?:%|percent|points?|dollars?|bucks|cents?|minutes?))/i;
const PLAYED_BARE = new RegExp(`\\bplayed\\s+${NUMBERISH}(?!\\s*(?:years|yrs|seasons|minutes|mins|hours|%|percent))`, "i");
/** "runs a 7 minute mile", "8:30 pace", "a 24 minute 5k", "does it in 22:15": a usual time, in seconds. */
const PACE = /\b(\d{1,3})(?::(\d{2})|\s*-?\s*(?:minutes?|mins?))(?:\s+(?:and\s+)?(\d{1,2})\s*(?:seconds?|secs?))?\s*(?:-|\s)?(?:a |per |for (?:a |the )?|in (?:a |the )?)?(?:mile|miles|pace|5k|10k|km|kilometers?|half marathon|marathon|lap|laps)\b/i;
const PACE_CLOCK = /\b(?:runs?|running|ran|does|did|finish(?:es|ed)?|swims?|swam|bikes?|rows?|clocks?|clocked|is|was|in|at|around|about|under|closer to)\s+(?:(?:it|that|a|usually|normally|typically)\s+)*(?:(?:in|at|around|about|closer to|roughly|like|maybe)\s+)*(\d{1,3})(?::(\d{2})\b|\s+and a (half)|\s*-?\s*(?:minutes?|mins?)\b)/i;
const NEVER = /\b(?:never|has not|hasn't|have not|haven't)\s+(?:really\s+|ever\s+)?(?:played|done|tried|touched|picked up)\b(?!\s+(?:against|each other|him|her|me|them|together|as\b|with\b|these\b|this exact|before\b|like this))/i;
const HEIGHT_FT = /\b([4-7])\s?(?:'|’|ft\.?|foot|feet)\s?(\d{1,2})?(?:\s?(?:"|”|in\.?|inches))?/i;
const HEIGHT_CM = /\b(1[2-9]\d|2[0-2]\d)\s?cm\b/i;
const WEIGHT = /\b(\d{2,3})\s?(lbs?\.?|pounds|kgs?|kilos?)\b/i;
const AGE = /\b(\d{1,2})\s*(?:years?|yrs?)[\s-]old\b|\bis\s+(\d{1,2})\b(?!\s*(?:'|’|ft|foot|feet|and|for|of|to|-|\d))/i;

function factsIn(s: string): Facts {
  const f: Facts = {};
  if (NEVER.test(s)) f.plays = 0;
  for (const p of s.matchAll(new RegExp(PLAYS.source, "gi"))) {
    // "the last few times we hung out" is not a count of games played.
    if (/\b(?:last|past|next|first|those|these|couple of the|few of the)\s+(?:\w+\s+)?$/i.test(s.slice(0, p.index)) || /^(?:(?:a|the)\s+)?(?:last|past|next|first)\b/i.test(p[1].trim())) continue;
    const n = amount(p[1]);
    if (n != null && n <= 1_000_000) {
      f.plays = n;
      break;
    }
  }
  // The player's own record, whichever way round it was said.
  const rec = (games: number | null, wins: number | null) => {
    if (f.games != null || games == null || wins == null || games < 1 || games > 1_000_000 || wins < 0 || wins > games) return;
    f.games = Math.round(games);
    f.wins = Math.round(wins);
  };
  const pw = PLAYED_WON.exec(s);
  if (pw) rec(amount(pw[1]), amount(pw[2]));
  const gwon = GAMES_WON.exec(s);
  if (gwon) rec(amount(gwon[1]), amount(gwon[2]));
  const wo = WON_OF.exec(s);
  if (wo) rec(amount(wo[2]), amount(wo[1]));
  const wi = WINS_IN.exec(s);
  if (wi) rec(amount(wi[2]), amount(wi[1]));
  const gw = GAMES_WINS.exec(s);
  if (gw) rec(amount(gw[1]), amount(gw[2]));
  const wf = WINS_FOR.exec(s);
  if (wf) rec(Number(wf[2]), Number(wf[1]));
  const wr = WIN_RATE.exec(s);
  if (wr && f.games == null) {
    const pct = Number(wr[1] ?? wr[2]);
    // A bare win rate has no sample size: count it as twenty games' worth.
    if (pct >= 0 && pct <= 100) rec(f.plays && f.plays >= 1 ? f.plays : 20, ((f.plays && f.plays >= 1 ? f.plays : 20) * pct) / 100);
  }
  if (f.games != null && f.plays == null) f.plays = f.games;
  if (f.plays == null) {
    const pb = PLAYED_BARE.exec(s);
    const n = pb ? amount(pb[1]) : null;
    if (n != null && n <= 1_000_000) f.plays = n;
  }
  const y = YEARS.exec(s);
  if (y) {
    const n = amount(y[1]);
    if (n != null && n <= 80) f.years = n;
  }
  const pc = PACE.exec(s) ?? PACE_CLOCK.exec(s);
  if (pc) {
    const secs = Number(pc[1]) * 60 + Number(pc[2] ?? 0) + (pc[3] === "half" ? 30 : Number(pc[3] ?? 0));
    if (secs >= 20 && secs <= 6 * 3600) f.pace = secs;
  }
  // "has played twice", "plays every weekend", "plays all the time": experience said without a count.
  if (f.plays == null) {
    const few = /\b(?:played|done|tried)\s+(?:it\s+|this\s+|that\s+)?(?:only\s+|just\s+|maybe\s+|like\s+)?(once|twice|a couple of times|a few times)\b/i.exec(s);
    const habit = /\b(?:plays?|playing|played|practices|does|runs|trains)\b[^.;!?]{0,30}?\b(every (?:single )?day|daily|every night|all the time|constantly|nonstop|every week(?:end)?|weekly|a lot|a ton|for years)\b/i.exec(s);
    if (few) f.plays = /once/i.test(few[1]) ? 1 : /twice|couple/i.test(few[1]) ? 2 : 3;
    else if (habit) f.plays = /day|daily|night|constantly|nonstop|all the time/i.test(habit[1]) ? 300 : /years/i.test(habit[1]) ? 200 : 100;
  }
  const h = HEIGHT_FT.exec(s);
  if (h) f.inches = Number(h[1]) * 12 + Math.min(11, Number(h[2] ?? 0));
  else {
    const cm = HEIGHT_CM.exec(s);
    if (cm) f.inches = Number(cm[1]) / 2.54;
  }
  const w = WEIGHT.exec(s);
  if (w) f.pounds = /^k/i.test(w[2]) ? Number(w[1]) * 2.2046 : Number(w[1]);
  const a = AGE.exec(s);
  if (a) {
    const n = Number(a[1] ?? a[2]);
    if (n >= 5 && n <= 99) f.age = n;
  }
  return f;
}

const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const cap = (v: number, lim: number) => Math.max(-lim, Math.min(lim, v));
const bmi = (f: Facts) => (f.inches && f.pounds ? (f.pounds / (f.inches * f.inches)) * 703 : null);
const bodyCost = (b: number) => Math.max(0, b - 27) * 0.045 + Math.max(0, 18.5 - b) * 0.06;
const ageCost = (a: number) => Math.max(0, a - 35) * 0.03 + Math.max(0, 16 - a) * 0.08;
const feet = (inches: number) => `${Math.floor(Math.round(inches) / 12)}'${Math.round(inches) % 12}"`;

/**
 * Walk the text once and hand each stretch to whoever it is about: a name starts that person's
 * stretch, "I / my" is the user, "he / she / his / her" is the other player when the user is one of
 * two (otherwise the last person named). Names joined by "and" share what follows ("Rohan and Nihal
 * have played 20 together"). With `units` (team sides), "we" is the user's team, "they" the other
 * one, and a spoken team name is that team; their facts are filed under the unit's key. Without
 * units, "they / we" stretches are about the matchup and skipped.
 */
function factsByPerson(text: string, names: string[], me: string | null, units: { key: string; aliases: string[]; members: string[] }[] = []): Map<string, Facts> {
  const out = new Map<string, Facts>([...names, ...units.map((u) => u.key)].map((n) => [n, {}]));
  const mine = me && names.some((n) => n.toLowerCase() === me.toLowerCase()) ? names.find((n) => n.toLowerCase() === me.toLowerCase())! : null;
  const other = (n: string) => names.find((x) => x !== n) ?? n;
  const myUnit = mine ? units.find((u) => u.members.includes(mine)) ?? null : null;
  const otherUnit = myUnit && units.length === 2 ? units.find((u) => u !== myUnit)! : null;
  const alt = [...names].sort((x, y) => y.length - x.length).map(esc).join("|") || "(?!)";
  const unitAlt = units.flatMap((u) => u.aliases).sort((x, y) => y.length - x.length).map(esc).join("|") || "(?!)";
  const marker = new RegExp(`(?<![\\p{L}\\p{N}_'’])(?:(${unitAlt})|(${alt})|(i|i'm|im|i've|ive|i'll|me|my|myself)|(he|she|he's|she's|hes|shes|his|her|him)|(they|they've|they're|we|we've|we're|each other|both))(?![\\p{L}\\p{N}_])`, "giu");
  const marks: { at: number; end: number; who: string | null }[] = [];
  let last: string | null = null;
  for (const m of text.matchAll(marker)) {
    let who: string | null = null;
    if (m[1]) who = units.find((u) => u.aliases.some((a) => a.toLowerCase() === m[1].toLowerCase()))?.key ?? null;
    else if (m[2]) who = names.find((n) => n.toLowerCase() === m[2].toLowerCase()) ?? null;
    else if (m[3]) who = mine;
    else if (m[4]) who = mine && names.length === 2 ? other(mine) : last;
    else if (units.length) who = /^we/i.test(m[5]) ? (myUnit?.key ?? null) : /^they/i.test(m[5]) ? (otherUnit?.key ?? null) : null;
    else who = null; // the pair, not a player
    if (m[3] && !mine) continue;
    marks.push({ at: m.index ?? 0, end: (m.index ?? 0) + m[0].length, who });
    if (who && (m[2] || m[3])) last = who;
  }
  marks.forEach((mk, i) => {
    if (!mk.who) return;
    // "Rohan and Nihal have ...": everyone in the run of names gets the stretch after the last one.
    let k = i;
    while (marks[k + 1]?.who && /^\s*(?:,|and|&|,\s*and)\s*$/i.test(text.slice(marks[k].end, marks[k + 1].at))) k++;
    // "Hitesh has barely played, 20 games and he won 5": a pronoun for the same person continues the stretch.
    let end = k + 1;
    while (marks[end] && marks[end].who === mk.who && !/[.!?]\s/.test(text.slice(marks[end - 1].end, marks[end].at))) end++;
    const found = factsIn(text.slice(marks[k].at, marks[end]?.at ?? text.length));
    Object.assign(out.get(mk.who)!, found, found.games != null ? { said: k } : {});
  });
  return out;
}

/**
 * How many separate games-and-wins records the text gives for these people ("Rohan has played 200
 * and won 120. Nihal has played 50 and won 15." is two; "Rohan and Nihal won 7 of 10" is one).
 */
export function personalRecords(text: string, names: string[]): number {
  const facts = factsByPerson(text, names, null);
  return new Set(names.map((n) => facts.get(n)?.said).filter((k) => k != null)).size;
}

const logitOf = (p: number) => Math.log(p / (1 - p));
/** A player's strength from their own record, Laplace-smoothed so 2 of 2 is not a sure thing. */
const skillOf = (f: Facts) => (f.games != null && f.wins != null ? logitOf((f.wins + 1) / (f.games + 2)) : null);
const expOf = (f: Facts) => f.plays ?? (f.years != null ? f.years * 40 : null);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const recordText = (n: string, f: Facts) => `${n} ${f.wins} of ${f.games}`;

/** The in-game club or country of a side, with its rating when the table has it. */
function clubOf(parse: VoiceBetParse, side: VoiceSide): { label: string; ovr: number | null } | null {
  const t = parse.teams?.find((x) => x.side.toLowerCase() === side.label.toLowerCase() || (side.members ?? []).some((m) => m.toLowerCase() === x.side.toLowerCase()));
  return t ? { label: t.label, ovr: teamByName(t.label)?.ovr ?? null } : null;
}

/**
 * Team bets (any side with two or more people): each player's own record and experience are read
 * per person and averaged per team, a record said of the team as a whole counts for more, and the
 * in-game team's rating nudges the line. Same caps and clip as the two-person estimate.
 */
function teamEstimate(text: string, parse: VoiceBetParse, li: number, me: string | undefined): VoiceBetParse {
  const [A, B] = parse.sides;
  const people = (s: VoiceSide) => (s.members?.length ? s.members : [s.label]);
  const units = parse.sides.map((s, i) => ({ key: `@${i}`, members: people(s), aliases: s.members?.length && s.label !== s.members.join(" + ") ? [s.label, ...(/^team\s+\S/i.test(s.label) ? [s.label.replace(/^team\s+/i, "")] : [])] : [] }));
  const names = [...people(A), ...people(B)];
  const facts = factsByPerson(text, names, me ?? null, units);
  const why: string[] = [];
  let logit = 0;
  const lead = (v: number) => (v > 0 ? A.label : B.label);

  // Win rates: the team's own record if one was said, blended with its players' records.
  const strength = (s: VoiceSide, i: number) => {
    const own = skillOf(facts.get(`@${i}`)!);
    const known = people(s).map((n) => ({ n, f: facts.get(n)! })).filter((x) => x.f.games != null);
    const players = known.length ? known.reduce((a, x) => a + skillOf(x.f)!, 0) / people(s).length : null;
    const value = own != null && players != null ? 0.6 * own + 0.4 * players : (own ?? players);
    const said = [...(own != null ? [recordText(s.label, facts.get(`@${i}`)!)] : []), ...known.map((x) => recordText(x.n, x.f))];
    return { value, said };
  };
  const sa = strength(A, 0);
  const sb = strength(B, 1);
  const rated = sa.value != null || sb.value != null;
  if (rated) {
    const v = cap(0.9 * ((sa.value ?? 0) - (sb.value ?? 0)), 1.6);
    logit += v;
    const said = sa.said.length && sb.said.length ? `${sa.said.join(", ")} against ${sb.said.join(", ")}` : `${[...sa.said, ...sb.said].join(", ")}, nothing said about ${sa.said.length ? B.label : A.label}`;
    why.push(Math.abs(v) < 0.08 ? `Records (${said}) come out about level as teams.` : `Records favor ${lead(v)}: ${said}.`);
  }
  // Experience: how much each team has played, counted lightly when win rates already speak.
  const exp = (s: VoiceSide, i: number) => {
    const own = expOf(facts.get(`@${i}`)!);
    const xs = people(s).map((n) => expOf(facts.get(n)!)).filter((x): x is number => x != null);
    return own ?? (xs.length ? mean(xs) : null);
  };
  const ea = exp(A, 0);
  const eb = exp(B, 1);
  if (ea != null && eb != null && ea !== eb) {
    const v = cap((rated ? 0.15 : 0.45) * Math.log((ea + 25) / (eb + 25)), rated ? 0.4 : 1.2);
    if (Math.abs(v) >= 0.03) {
      logit += v;
      why.push(`${lead(v)} has played more (about ${Math.round(v > 0 ? ea : eb)} games a player against ${Math.round(v > 0 ? eb : ea)}).`);
    }
  }
  // A relay or a team race: the team's time is its runners' times added up.
  const teamPace = (s: VoiceSide, i: number) => {
    const own = facts.get(`@${i}`)!.pace;
    const xs = people(s).map((n) => facts.get(n)!.pace);
    return own ?? (xs.every((x) => x != null) ? (xs as number[]).reduce((a, b) => a + b, 0) : null);
  };
  logit += paceNudge(text, teamPace(A, 0), teamPace(B, 1), A, B, why);
  logit += clubNudge(parse, A, B, why);
  logit += modifierNudge(parse, A, B, why);
  return finish(parse, li, logit, why);
}

const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, "0")}`;
/** A race is decided by pace far more than a game is by record: ten percent faster is a heavy favorite. */
function paceNudge(text: string, pa: number | null, pb: number | null, A: VoiceSide, B: VoiceSide, why: string[]): number {
  if (pa == null || pb == null || pa === pb || !/\b(?:rac(?:e|es|ing)|runs?|running|ran|5k|10k|miles?|marathon|swim|laps?|sprint|relay|bik(?:e|ing)|row(?:ing)?|dash)\b/i.test(text)) return 0;
  const v = cap(14 * Math.log(pb / pa), 2.4);
  why.push(`Usual times favor ${v > 0 ? A.label : B.label}: ${A.label} ${clock(pa)}, ${B.label} ${clock(pb)}.`);
  return v;
}

/** A stronger in-game team (lib/odds/teams.ts ratings) is worth a few points when both were named. */
function clubNudge(parse: VoiceBetParse, A: VoiceSide, B: VoiceSide, why: string[]): number {
  // The ratings table is soccer clubs and countries: it says nothing about a 2K, Madden or Mario Kart pick.
  if (parse.activity && !/^(?:fifa|video game|custom)$/.test(parse.activity)) return 0;
  const ca = clubOf(parse, A);
  const cb = clubOf(parse, B);
  if (!ca || !cb || ca.ovr == null || cb.ovr == null || ca.ovr === cb.ovr) return 0;
  const v = cap(0.06 * (ca.ovr - cb.ovr), 0.9);
  const [hi, lo] = v > 0 ? [ca, cb] : [cb, ca];
  why.push(`${hi.label} (rated ${hi.ovr}) is a stronger team than ${lo.label} (${lo.ovr}), which helps ${v > 0 ? A.label : B.label}.`);
  return v;
}

/** Stated edges with no record to scale ("ran track in college", "just had knee surgery"): a fixed nudge each, so two against the same side compound. */
function modifierNudge(parse: VoiceBetParse, A: VoiceSide, B: VoiceSide, why: string[]): number {
  const on = (s: VoiceSide, who: string) => s.label.toLowerCase() === who.toLowerCase() || (s.members ?? []).some((m) => m.toLowerCase() === who.toLowerCase());
  let nudge = 0;
  for (const m of parse.modifiers) {
    const dir = (on(A, m.appliesTo) ? 1 : on(B, m.appliesTo) ? -1 : 0) * (m.kind === "advantage" ? 1 : -1);
    if (!dir) continue;
    nudge += dir * 0.45;
    why.push(`"${m.text}" ${m.kind === "advantage" ? "helps" : "hurts"} ${m.appliesTo}.`);
  }
  return cap(nudge, 1.6);
}

/** Turn the summed log-odds into the re-priced parse, or hand the parse back when nothing moved it. */
function finish(parse: VoiceBetParse, li: number, logit: number, why: string[]): VoiceBetParse {
  if (!why.length) return parse;
  const [a, b] = parse.sides.map((s) => s.label);
  const p = round6(Math.round(Math.max(0.08, Math.min(0.92, 1 / (1 + Math.exp(-logit)))) * 100) / 100);
  if (p === 0.5) return parse;
  const q = round6(1 - p);
  const lines = parse.lines.map((l, i) => (i === li ? { ...l, sides: l.sides.map((x) => ({ ...x, chance: x.label === a ? p : q })) } : l));
  const reasoning = `No head-to-head record, so this is an estimate from what you said. ${why.join(" ")} That puts ${a} at ${Math.round(p * 100)}% and ${b} at ${Math.round(q * 100)}%. Drag the line if you know better.`.slice(0, 1200);
  return { ...parse, behavior: "create", followUp: null, lines, chance: p, chanceOn: a, chanceSource: "ai", reasoning };
}

/**
 * When the parse is an even two-person line and the text says something about the players (a
 * measurable fact, or a stated advantage or handicap with no record to scale), return the parse re-priced with a context estimate (chanceSource "ai", reasoning lists
 * the factors). Otherwise the parse comes back untouched.
 */
/** How often something happens, as the user put it, turned into a starting chance for Yes. */
const HOW_OFTEN: [RegExp, number, string][] = [
  [/\b(?:never|not once|hasn't ever|has never)\b/i, 0.1, "never"],
  [/\b(?:hardly ever|almost never|rarely|barely ever|once in a blue moon|maybe once|only once|once (?:this|a|in|all)\b|not often|doubt it)/i, 0.18, "hardly ever"],
  [/\b(?:sometimes|half the time|about half|fifty fifty|50[ /-]50|now and then|on and off)\b/i, 0.5, "about half the time"],
  [/\b(?:usually|most of the time|most nights|most days|more often than not|pretty often|often|normally)\b/i, 0.72, "most of the time"],
  [/\b(?:always|every (?:time|night|day|week)|without fail|never misses|never fails)\b/i, 0.88, "nearly every time"],
];

/**
 * A yes/no claim about one person ("TJ does the dishes before 9pm"): what was said about how often
 * they come through sets where Yes starts. Claims phrased as a negative ("can't", "won't") are left
 * alone, since "never" could point either way there.
 */
function claimEstimate(text: string, parse: VoiceBetParse): VoiceBetParse {
  const lines = parse.lines.filter((l) => !l.suggested && l.sides.length >= 2);
  if (parse.sides.length !== 1 || lines.length !== 1 || lines[0].market_type !== "yes_no" || lines[0].sides.length !== 2) return parse;
  const claim = lines[0];
  if (/\b(?:can't|cannot|cant|won't|wont|doesn't|doesnt|isn't|isnt|not|never|no way)\b/i.test(claim.label)) return parse;
  // Read only what came after the claim itself (the reply, or the rest of the description).
  const rest = text.toLowerCase().includes(claim.label.toLowerCase()) ? text.slice(text.toLowerCase().indexOf(claim.label.toLowerCase()) + claim.label.length) : text;
  let p: number | null = null;
  let said = "";
  const frac = /\b(\d{1,3})\s+(?:of|out of)\s+(?:the\s+)?(?:last\s+)?(\d{1,3})\b/i.exec(rest);
  if (frac && Number(frac[2]) > 0 && Number(frac[1]) <= Number(frac[2])) {
    p = (Number(frac[1]) + 1) / (Number(frac[2]) + 2);
    said = `${frac[1]} of ${frac[2]}`;
  } else {
    // The strongest wording wins: "never misses" is checked before "never".
    for (const [re, v, label] of [HOW_OFTEN[4], HOW_OFTEN[0], HOW_OFTEN[1], HOW_OFTEN[2], HOW_OFTEN[3]]) {
      if (re.test(rest)) {
        p = v;
        said = label;
        break;
      }
    }
  }
  if (p == null) return parse;
  const yes = round6(Math.round(Math.max(0.08, Math.min(0.92, p)) * 100) / 100);
  if (yes === 0.5) return parse;
  const sides = claim.sides.map((x) => ({ ...x, chance: /^yes$/i.test(x.label) ? yes : round6(1 - yes) }));
  const reasoning = `No record to go on, so this starts from how often you said it happens (${said}): Yes at ${Math.round(yes * 100)}%. Drag the line if you know better.`;
  return { ...parse, behavior: "create", lines: parse.lines.map((l) => (l === claim ? { ...l, sides } : l)), chance: sides[0].chance, chanceOn: sides[0].label, chanceSource: "ai", reasoning };
}

export function applyContextEstimate(text: string, parse: VoiceBetParse, ctx: { me?: string } = {}): VoiceBetParse {
  if (parse.behavior === "create" && parse.chanceSource === "even" && parse.sides.length === 1 && !parse.record) return claimEstimate(text, parse);
  if (parse.behavior !== "create" || parse.chanceSource !== "even" || parse.sides.length !== 2 || parse.record) return parse;
  const [a, b] = parse.sides.map((s) => s.label);
  const li = parse.lines.findIndex((l) => l.sides.length === 2 && l.sides.every((x) => x.label === a || x.label === b));
  if (li < 0) return parse;
  if (parse.sides.some((s) => (s.members?.length ?? 0) > 1)) return teamEstimate(text, parse, li, ctx.me);
  const facts = factsByPerson(text, [a, b], ctx.me ?? null);
  const fa = facts.get(a)!;
  const fb = facts.get(b)!;

  const about = `${parse.activity ?? ""} ${text}`;
  const hoops = /basket|hoops|volley|dunk/i.test(about);
  const strength = /arm wrestl|wrestl|lifting|bench|deadlift|squat|tug of war|sumo|strongman|shot put/i.test(about);
  const still = /chess|poker|trivia|cards|darts|video game|fifa|fc ?2\d|mario|smash|board game|catan|spelling|quiz/i.test(about);
  let logit = 0;
  const why: string[] = [];
  const lead = (v: number) => (v > 0 ? a : b);

  const expA = fa.plays ?? (fa.years != null ? fa.years * 40 : null);
  const expB = fb.plays ?? (fb.years != null ? fb.years * 40 : null);
  // Each player's own record ("has played 200 and won 120"), when both gave one.
  const ska = skillOf(fa);
  const skb = skillOf(fb);
  const rated = ska != null && skb != null;
  if (rated && ska !== skb) {
    const v = cap(0.9 * (ska - skb), 1.6);
    logit += v;
    why.push(`Win rate favors ${lead(v)}: ${recordText(a, fa)}, ${recordText(b, fb)}.`);
  }
  if (expA != null && expB != null && expA !== expB) {
    const v = cap((rated ? 0.15 : 0.45) * Math.log((expA + 25) / (expB + 25)), rated ? 0.4 : 1.2);
    logit += v;
    const unit = (f: Facts, n: number) => (f.plays != null ? `about ${Math.round(n)} times played` : `about ${f.years} years`);
    why.push(`Experience favors ${lead(v)}: ${a} ${unit(fa, expA)}, ${b} ${unit(fb, expB)}.`);
  }
  if (!still && fa.inches && fb.inches && Math.abs(fa.inches - fb.inches) >= 1) {
    const v = cap((fa.inches - fb.inches) * (hoops ? 0.06 : 0.015), hoops ? 0.9 : 0.25);
    logit += v;
    why.push(`Height favors ${lead(v)}: ${a} ${feet(fa.inches)}, ${b} ${feet(fb.inches)}${hoops ? "" : " (a small factor here)"}.`);
  }
  const ba = bmi(fa);
  const bb = bmi(fb);
  if (strength && fa.pounds && fb.pounds && Math.abs(fa.pounds - fb.pounds) >= 5) {
    const v = cap((fa.pounds - fb.pounds) * 0.012, 1.0);
    logit += v;
    why.push(`Size favors ${lead(v)}: ${a} ${Math.round(fa.pounds)} lb, ${b} ${Math.round(fb.pounds)} lb.`);
  } else if (!still && ba != null && bb != null) {
    const v = cap(bodyCost(bb) - bodyCost(ba), 0.9);
    if (Math.abs(v) >= 0.05) {
      logit += v;
      const heavy = v > 0 ? { n: b, f: fb } : { n: a, f: fa };
      why.push(`Mobility favors ${lead(v)}: ${heavy.n} carries ${Math.round(heavy.f.pounds!)} lb at ${feet(heavy.f.inches!)}.`);
    }
  }
  if (fa.age != null && fb.age != null) {
    const v = cap(ageCost(fb.age) - ageCost(fa.age), 0.8);
    if (Math.abs(v) >= 0.05) {
      logit += v;
      why.push(`Age favors ${lead(v)}: ${a} is ${fa.age}, ${b} is ${fb.age}.`);
    }
  }
  logit += paceNudge(text, fa.pace ?? null, fb.pace ?? null, parse.sides[0], parse.sides[1], why);
  logit += clubNudge(parse, parse.sides[0], parse.sides[1], why);
  logit += modifierNudge(parse, parse.sides[0], parse.sides[1], why);
  return finish(parse, li, logit, why);
}

/**
 * The instant estimate for a parse whatever its current price: what the countable facts alone say.
 * Used to steady a model's estimate (lib/voice/refine.ts blendWithHeuristic). Null when the text
 * gives the heuristic nothing to count, or the bet is not a two-sided contest with a winner line.
 */
export function contextChance(text: string, parse: VoiceBetParse, ctx: { me?: string } = {}): { on: string; chance: number } | null {
  if (parse.behavior === "refuse" || parse.sides.length !== 2 || parse.record) return null;
  const [a, b] = parse.sides.map((s) => s.label);
  const even: VoiceBetParse = {
    ...parse,
    behavior: "create",
    followUp: null,
    chanceSource: "even",
    lines: parse.lines.map((l) => (l.sides.length === 2 && l.sides.every((x) => x.label === a || x.label === b) ? { ...l, sides: l.sides.map((x) => ({ ...x, chance: 0.5 })) } : l)),
  };
  const est = applyContextEstimate(text, even, ctx);
  return est !== even && est.chanceSource === "ai" && est.chance != null && est.chanceOn ? { on: est.chanceOn, chance: est.chance } : null;
}
