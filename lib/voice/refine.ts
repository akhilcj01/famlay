/**
 * Merging a model's reading of a spoken bet into the rules parse. Pure (zod only), so it is tested
 * without a network and could run anywhere.
 *
 * The model reads everything that was said: who is on each side (teams of any size, spoken team
 * names), the in-game club or country each side plays as, a win chance for the main line that
 * weighs every stated factor, and a few extra lines worth offering. Its reading is used where it is
 * better than the rules read, inside these guarantees:
 *   - a price or line the user set is never overridden, and a stated line is never dropped
 *   - a stated head-to-head record still prices by the contract's math (Laplace, then modifiers)
 *   - names are never invented: with the text at hand, every name the model gives must be in it
 *   - the model's estimate needs a reason, is clipped to 5..95 percent and is tagged chanceSource "ai"
 *   - its suggested lines are tagged `suggested`, validated and normalized; they never replace a stated line
 *   - a refusal still refuses; at most one follow-up, and only when the sides are missing or the
 *     model had no estimate to give either
 */
import { z } from "zod";
import { cleanStakeLabel } from "../stakes";
import { round6 } from "./odds";
import { isSideMarket, labelIsPerson, priceParse, sidesEnough } from "./price";
import { MAX_QUESTIONS, VOICE_MARKET_TYPES, VOICE_STAKE_TYPES, refusalParse, type VoiceBetParse, type VoiceFollowUp, type VoiceLine, type VoiceModifier, type VoiceSide, type VoiceTeamLabel } from "./types";

/** Too long is trimmed, never a reason to throw the whole answer away (a small model overruns now and then). */
const s = (max: number) => z.string().transform((x) => x.trim().slice(0, max));

/** What the model returns (strict JSON schema in lib/voice/ai.ts; nullable instead of optional). */
export const zAiSlots = z.object({
  behavior: z.enum(["create", "clarify", "refuse"]),
  refuse_reason: s(160).nullable(),
  activity: s(60).nullable(),
  game: s(60).nullable(),
  sides: z.array(z.object({ label: s(80), members: z.array(s(40)).transform((a) => a.slice(0, 12)) })).transform((a) => a.slice(0, 12)),
  teams: z.array(z.object({ side: s(80), label: s(60) })).transform((a) => a.slice(0, 12)),
  record: z.object({ name: s(80), wins: z.number(), games: z.number(), opponent: s(80).nullable() }).nullable(),
  modifiers: z.array(z.object({ text: s(120), appliesTo: s(80), kind: z.enum(["advantage", "disadvantage"]) })).transform((a) => a.slice(0, 8)),
  lines: z.array(z.object({ market_type: z.enum(VOICE_MARKET_TYPES), label: s(120), line: z.number().nullable(), line_on: s(80).nullable(), unit: s(30).nullable(), side_labels: z.array(s(80)).transform((a) => a.slice(0, 12)) })).transform((a) => a.slice(0, 12)),
  stake: z.object({ type: z.enum(VOICE_STAKE_TYPES), amount: z.number().nullable(), label: z.string().nullable().optional() }).nullable(),
  /** The model's estimate of the main line: who, their chance, and why in plain words. */
  residual: z.object({ on: s(80), chance: z.number(), why: s(700) }).nullable(),
  /** Extra lines the model proposes, each side with its probability. */
  suggestions: z
    .array(z.object({ kind: z.enum(["yes_no", "over_under", "side"]), label: s(120), line: z.number().nullable(), unit: s(30).nullable(), chance: z.number() }))
    .transform((a) => a.slice(0, 10))
    .nullable()
    .optional(),
  /** Three or more sides: the model's chance for each (normalized on merge). */
  field: z.array(z.object({ side: s(80), chance: z.number() })).transform((a) => a.slice(0, 12)).nullable().optional(),
  /** One short line on how the model understood the game or the claim. */
  understood: s(200).nullable().optional(),
  /** False when the model does not recognise the game and needs it explained. */
  knows_game: z.boolean().nullable().optional(),
  /** The single most useful next question for pricing this bet, or null. */
  next_question: s(240).nullable().optional(),
  follow_up: z.object({ question: s(200), slot: z.enum(["sides", "modifiers"]) }).nullable(),
});
export type AiSlots = z.infer<typeof zAiSlots>;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The estimate's band: the model may be confident, never certain. */
const EST_MIN = 0.05;
const EST_MAX = 0.95;

/**
 * Is a model pass worth its latency? Yes whenever the user gave real context to weigh (ten words or
 * more), the activity is unknown, or the rules read is missing something. No for a refusal, for a
 * short clean bet ("Me vs TJ, game to 11"), for a clarify the model cannot answer either ("First to
 * 11 tonight"), and for a short sentence whose price a stated record already settles.
 */
export function shouldRefine(rules: VoiceBetParse, text: string): boolean {
  if (rules.behavior === "refuse") return false;
  const words = text.trim().split(/\s+/).length;
  if (rules.lines.every((l) => l.sides.length < 2)) return words >= 6;
  if (rules.activity == null || (rules.activity === "custom" && rules.game !== "parlay")) return true;
  if (rules.behavior === "clarify" && rules.followUp?.slot === "sides") return words >= 8;
  if (rules.record && rules.sides.length >= 2 && words < 24) return false;
  // More said than who is playing: there is context the model can weigh.
  return words >= 10 || /\b\d{1,2}\s?(?:%|percent)\s+(?:from|on|of|shooter|shooting)\b/i.test(text);
}

export type MergeCtx = {
  /** A reply to the follow-up was given: never ask again unless the sides are still missing. */
  answered?: boolean;
  /** Everything the user said. With it, the model's sides and teams are checked against the words and may replace the rules read. */
  text?: string;
  me?: string;
  /** Questions already asked about this bet (answered or skipped). No repeats, and no more than MAX_QUESTIONS. */
  asked?: string[];
  /** The description already compares the sides in detail: do not open with a question. */
  quiet?: boolean;
};

/** Words that all mean "who comes out ahead", so two phrasings of that question read as one. */
const AHEAD = /^(?:wins?|won|winning|winner|beats?|finish(?:es|ed)?|better|best|highest|faster|fastest|stronger|tends?|ahead|edge|top)$/;
const QUESTION_STOP = new Set("usually typically normally generally most often the a an is are was were do does did have has had how what who which when where why of to in on at for and or they them their he she his her you your it this that each other usually often ever before any".split(" "));
const keyWords = (q: string) => new Set(norm(q).split(" ").filter((w) => w.length > 2 && !QUESTION_STOP.has(w)).map((w) => (AHEAD.test(w) ? "ahead" : w.replace(/s$/, ""))));
/** Is this the same question again, in the same or nearly the same words? */
export function sameQuestion(a: string, b: string): boolean {
  if (norm(a) === norm(b)) return true;
  const x = keyWords(a);
  const y = keyWords(b);
  if (!x.size || !y.size) return false;
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared / Math.min(x.size, y.size) >= 0.6;
}

/** The model's next question, if it may ask one: a real question, not a repeat, under the cap, and never about the stake. */
function nextQuestion(ai: AiSlots, asked: string[]): string | null {
  const q = (ai.next_question ?? "").replace(/\s+/g, " ").trim();
  if (q.length < 8 || asked.length >= MAX_QUESTIONS) return null;
  if (/\b(?:stake|wager|how much (?:money|are you)|dollars?|bet amount)\b/i.test(q)) return null;
  // A question is for a fact about the players or the game. Offers to change the bet, the format or the number are not.
  if (/^(?:do you want|would you like|should i|shall i|want me to|can i|may i)\b/i.test(q) || /\b(?:probabilit|odds|the line\b|adjust|assign|moneyline|spread|formation|lineup changes)/i.test(q)) return null;
  // It has to be about something that bears on who wins: history, form, pace, skill, size, or how an unfamiliar game is won.
  if (!/\b(?:played?|playing|beat|beats|won|wins?|usually|record|times?|pace|paces|fast|faster|scores?|average|experience|experienced|good|better|skill|skilled|how do you win|how (?:does|do) (?:it|you|the game|a round)|how is it (?:won|played)|explain|injur|hurt|practic|height|tall|taller|handicap|rank|rating|often|before|last time|history|fit|shape|strong|form|done (?:this|it)|attempted|tolerance)\b/i.test(q)) return null;
  if (/\b(?:do you (?:expect|think|want|have a plan)|will it|what do you think|serve order|who serves|runner order|running order|anchor|blind structure|hands[- ]per[- ]hour|win[- ]by[- ]two|count as|how many games will|starting stacks?|distance \(|weather|terrain|exact(?:ly)? (?:condition|target)|pre.?arranged|signaling plan)\b/i.test(q)) return null;
  if (asked.some((a) => sameQuestion(a, q))) return null;
  return (/[?]$/.test(q) ? q : `${q}?`).slice(0, 240);
}

export function mergeAiSlots(rules: VoiceBetParse, given: AiSlots, ctx: MergeCtx = {}): VoiceBetParse {
  if (rules.behavior === "refuse") return rules;
  // A game the model does not know: no number and no extra lines from it until the user explains how it is won.
  const unknown = given.knows_game === false;
  const gameName = (given.activity && given.activity !== "custom" ? given.activity : "").trim();
  const ai: AiSlots = unknown
    ? { ...given, residual: null, field: null, suggestions: [], understood: given.understood?.trim() || (gameName ? `I don't know ${gameName} yet` : "I don't know this game yet"), next_question: given.next_question?.trim() || `I don't know ${gameName || "this game"}. How do you win?` }
    : given;
  if (ai.behavior === "refuse") return refusalParse((ai.refuse_reason || "We can't make that bet.").slice(0, 140));

  // ---- what was actually said (names are never invented) ----
  const heard = ctx.text ? new Set(norm(ctx.text).split(" ")) : null;
  const said = (name: string) => !heard || (ctx.me != null && same(name, ctx.me)) || norm(name).split(" ").filter(Boolean).every((w) => heard.has(w));

  // ---- sides ----
  const clubs = [...(rules.teams ?? []), ...ai.teams].map((t) => t.label);
  const aiSides: VoiceSide[] = [];
  let sound = true;
  for (const x of ai.sides) {
    const members = [...new Set(x.members.map((m) => m.trim()).filter(Boolean))].slice(0, 12);
    const roster = members.join(" + ");
    // A team keeps its spoken name; a label the user never said falls back to the roster.
    const label = (x.label && (members.length < 2 || said(x.label) || same(x.label, roster)) ? x.label : roster) || x.label;
    if (!label || clubs.some((c) => same(c, label)) || aiSides.some((y) => same(y.label, label))) continue;
    if (!(members.length ? members.every(said) : said(label))) sound = false;
    aiSides.push(members.length >= 2 || (members.length === 1 && !same(members[0], label)) ? { label, members } : { label });
  }
  const peopleOf = (sd: VoiceSide) => sd.members ?? [sd.label];
  // A team the rules parser already named keeps that name: same people, the rules label.
  const roster = (sd: VoiceSide) => peopleOf(sd).map((p) => p.toLowerCase()).sort().join("+");
  for (let i = 0; i < aiSides.length; i++) {
    const known = rules.sides.find((r) => roster(r) === roster(aiSides[i]));
    if (known && !aiSides.some((y, k) => k !== i && same(y.label, known.label))) aiSides[i] = { ...known };
  }
  const everyone = aiSides.flatMap(peopleOf).map((p) => p.toLowerCase());
  if (new Set(everyone).size !== everyone.length) sound = false;
  const covers = rules.sides.every((r) => aiSides.some((a) => same(a.label, r.label) || labelIsPerson(a.label, r.label, aiSides)));
  // The same people in the same groups: nothing to gain from the model's spelling of it.
  const key = (xs: VoiceSide[]) => xs.map((sd) => peopleOf(sd).map((p) => p.toLowerCase()).sort().join("+")).sort().join("|");
  const equivalent = key(aiSides) === key(rules.sides) && aiSides.every((a) => rules.sides.some((r) => same(r.label, a.label)));
  // A record or a price the user set must still have its side after the swap.
  const stillOn = (who: string | null | undefined) => !who || aiSides.some((a) => same(a.label, who) || labelIsPerson(a.label, who, aiSides)) || rules.sides.some((r) => same(r.label, who) && peopleOf(r).some((p) => aiSides.some((a) => labelIsPerson(a.label, p, aiSides))));
  const pinned = stillOn(rules.record?.name) && (rules.chanceSource !== "user_set" || stillOn(rules.chanceOn));
  let takeAi: boolean;
  if (aiSides.length > rules.sides.length && covers) takeAi = true;
  else if (!heard || ctx.answered) takeAi = false;
  else takeAi = aiSides.length >= 2 && sound && !equivalent && pinned;
  const sides = takeAi ? aiSides.slice(0, 8) : rules.sides;
  const sideOf = (who: string) => sides.find((sd) => same(sd.label, who) || (sd.members ?? []).some((m) => same(m, who))) ?? null;
  const onBet = (who: string) => sideOf(who) != null;
  /** A rules-side label carried over to the side that now holds those people. */
  const carry = (who: string): string | null => {
    if (onBet(who)) return sides.some((sd) => same(sd.label, who)) ? sides.find((sd) => same(sd.label, who))!.label : who;
    const old = rules.sides.find((r) => same(r.label, who));
    const hit = old ? sides.find((sd) => peopleOf(old).some((p) => labelIsPerson(sd.label, p, sides))) : null;
    return hit?.label ?? null;
  };

  // ---- in-game teams: said of anyone on a side, they are that side's; a person is never a club ----
  const teams: VoiceTeamLabel[] = [];
  for (const t of [...(rules.teams ?? []), ...ai.teams.filter((x) => x.label && said(x.label))]) {
    const side = sideOf(t.side) ?? (carry(t.side) ? sideOf(carry(t.side)!) : null) ?? sideNamed(t.side, sides);
    if (!side || onBet(t.label)) continue;
    const owner = side.members && side.members.length >= 2 ? side.label : sideOf(t.side) ? t.side : side.label;
    if (!teams.some((x) => same(x.side, owner) || sideOf(x.side) === side)) teams.push({ side: owner, label: t.label });
  }

  // ---- record: the rules' regex wins; the model's must be whole numbers about someone on the bet ----
  let record = rules.record;
  if (record && !onBet(record.name)) {
    const name = carry(record.name);
    record = name ? { ...record, name } : null;
  }
  if (!record && !rules.record && ai.record) {
    const { name, wins, games, opponent } = ai.record;
    if (Number.isInteger(wins) && Number.isInteger(games) && games > 0 && wins >= 0 && wins <= games && games <= 10000 && onBet(name)) {
      record = { name, wins, games, ...(opponent && onBet(opponent) && !same(opponent, name) ? { opponent } : {}) };
    }
  }

  const modifiers: VoiceModifier[] = rules.modifiers.filter((m) => onBet(m.appliesTo));
  for (const m of ai.modifiers) {
    // The same edge said of a player and of their team, or said in more words, is one edge.
    const again = (x: VoiceModifier) => sideOf(x.appliesTo) === sideOf(m.appliesTo) && (norm(x.text).includes(norm(m.text)) || norm(m.text).includes(norm(x.text)));
    if (!m.text || !onBet(m.appliesTo) || modifiers.some(again)) continue;
    if (modifiers.length < Math.min(8, rules.modifiers.length + 3)) modifiers.push({ text: m.text, appliesTo: m.appliesTo, kind: m.kind });
  }

  // ---- lines: every rules line stays; the model may add ones the rules did not see ----
  const sideLabels = sides.length >= 2 ? sides.map((sd) => ({ label: sd.label, chance: 0 })) : [];
  const lines: VoiceLine[] = rules.lines.map((l) => (rules.game !== "parlay" && !l.suggested && isSideMarket(l) && sideLabels.length ? { ...l, sides: sideLabels } : l));
  let aiStated = false;
  for (const l of ai.lines) {
    if (!l.label || lines.length >= 12) continue;
    // A stated total or handicap has its number; without one it is an idea, not something the user said.
    if ((l.market_type === "over_under" || l.market_type === "spread") && l.line == null) continue;
    if (lines.some((x) => norm(x.label) === norm(l.label) || (x.market_type === l.market_type && isSideMarket(x)) || (x.market_type === l.market_type && x.line === l.line && l.line != null))) continue;
    const own = [...new Set(l.side_labels.filter(Boolean))];
    const lineSides = isSideMarket(l) ? sideLabels : own.length >= 2 ? own.map((label) => ({ label, chance: 0 })) : [];
    if (!isSideMarket(l) && lineSides.length < 2) continue;
    if ((l.market_type === "spread" || l.market_type === "over_under") && l.line != null) aiStated = true;
    // The winner line is called what the rules parser calls it, not "Team RN to win".
    const label = (l.market_type === "moneyline" || l.market_type === "multi_way") && sides.some((sd) => norm(l.label).includes(norm(sd.label))) ? "Winner" : l.label;
    lines.push({ market_type: l.market_type, label, line: l.line, sides: lineSides, ...(l.line_on ? { line_on: l.line_on } : {}), ...(l.unit ? { unit: l.unit } : {}) });
  }
  // Two sides and nothing to bet on yet: the bet is who wins.
  if (sideLabels.length && lines.every((l) => l.sides.length < 2)) lines.unshift({ market_type: sideLabels.length > 2 ? "multi_way" : "moneyline", label: "Winner", line: null, sides: sideLabels, unit: "winner" });
  // The model's ideas this turn replace its ideas from the turn before (they were made knowing less).
  const fresh = aiSuggestions(ai, sides);
  if (fresh.length) for (let i = lines.length - 1; i >= 0; i--) if (lines[i].suggested) lines.splice(i, 1);
  for (const l of fresh) {
    if (lines.length >= 12 || lines.some((x) => norm(x.label) === norm(l.label))) continue;
    lines.push(l);
  }

  // A game the rules list does not know takes the model's name for it, or the name its one-line summary leads with ("Kemps: ...").
  const named = /^([\p{L}\p{N}][\p{L}\p{N}' -]{1,23}):/u.exec((ai.understood ?? "").trim())?.[1].toLowerCase() ?? null;
  const format = (x: string) => /^(?:yes|best of|first to|game to|race to|\d+v\d+)\b/.test(x);
  const aiActivity = ai.activity && ai.activity !== "custom" && !format(ai.activity.toLowerCase()) ? ai.activity.toLowerCase() : named && !format(named) ? named : null;
  const activity = rules.activity && rules.activity !== "custom" ? rules.activity : aiActivity || rules.activity;
  const game = rules.game ?? (ai.game && ai.game.trim().length <= 24 ? ai.game.trim() : null);
  const stake = rules.stake ?? aiStake(ai.stake);

  // ---- the user's own price, on whichever side now holds it ----
  const userSide = rules.chanceSource === "user_set" && rules.chanceOn != null && rules.chance != null ? (lines.flatMap((l) => (l.sides.length === 2 && !l.suggested ? l.sides : [])).find((x) => same(x.label, rules.chanceOn!))?.label ?? carry(rules.chanceOn)) : null;
  const userOn = userSide != null && lines.some((l) => l.sides.length === 2 && l.sides.some((x) => same(x.label, userSide)));
  const userPrice = userOn ? { on: userSide!, chance: rules.chance! } : null;
  const statedLine = (rules.chanceSource === "user_set" && !userPrice) || aiStated;

  // ---- the model's estimate of the main line ----
  const r = ai.residual;
  const estimable = !userPrice && !record && game !== "parlay" && sidesEnough({ sides, lines, game });
  let estimate: { on: string; other: string; chance: number; why: string } | null = null;
  if (r && r.why.trim() && estimable && Number.isFinite(r.chance) && r.chance > 0 && r.chance < 1) {
    const on = sideNamed(r.on, sides);
    const line = on ? lines.find((l) => !l.suggested && isSideMarket(l) && l.sides.length === 2 && l.sides.some((x) => same(x.label, on.label))) : undefined;
    const target = line?.sides.find((x) => same(x.label, on!.label));
    const p = round6(Math.min(EST_MAX, Math.max(EST_MIN, r.chance)));
    // "No data on their form, so Maya is as likely as Jordan" at 60 percent is not an estimate.
    const baseless = /\b(?:no (?:data|information|info|details?)|nothing (?:was )?(?:said|known)|unknowns?|as likely as|not enough (?:info|information|to go on)|without (?:any )?(?:data|information))\b/i.test(r.why);
    if (line && target && p !== 0.5 && !baseless) estimate = { on: target.label, other: line.sides.find((x) => x !== target)!.label, chance: p, why: r.why.trim() };
    // A yes/no claim about one person ("Sam can't finish a gallon of milk"): the estimate is for Yes or No.
    const claim = lines.filter((l) => !l.suggested && l.sides.length >= 2);
    // The model may name the person instead of "Yes": the claim is about them, so that means Yes.
    const answer = /^(?:yes|no)$/i.test(r.on.trim()) ? r.on.trim() : sides.length === 1 && on ? "Yes" : "";
    if (!estimate && answer && claim.length === 1 && claim[0].market_type === "yes_no" && claim[0].sides.length === 2 && !statedLine) {
      const t = claim[0].sides.find((x) => same(x.label, answer));
      if (t && p !== 0.5) estimate = { on: t.label, other: claim[0].sides.find((x) => x !== t)!.label, chance: p, why: r.why.trim() };
    }
  }
  // Three or more sides: a chance for each, normalized, nobody certain and nobody written off.
  let field: { label: string; chance: number }[] | null = null;
  const multi = lines.find((l) => !l.suggested && l.market_type === "multi_way" && l.sides.length >= 3);
  if (!estimate && estimable && multi && r?.why.trim() && ai.field?.length) {
    const got = multi.sides.map((x) => ai.field!.find((f) => sideNamed(f.side, sides)?.label === x.label)?.chance);
    if (got.every((c): c is number => typeof c === "number" && Number.isFinite(c) && c > 0 && c < 1)) {
      const total = got.reduce((a, b) => a + b, 0);
      const floor = got.map((c) => Math.min(0.9, Math.max(0.03, c / total)));
      const again = floor.reduce((a, b) => a + b, 0);
      const fixed = floor.map((c) => Math.round((c / again) * 100) / 100);
      fixed[fixed.indexOf(Math.max(...fixed))] += Math.round((1 - fixed.reduce((a, b) => a + b, 0)) * 100) / 100;
      if (new Set(fixed).size > 1) field = multi.sides.map((x, i) => ({ label: x.label, chance: round6(fixed[i]) }));
    }
  }

  // ---- one follow-up at most; an estimate answers the "what is the edge?" question itself ----
  let followUp: VoiceFollowUp | null = null;
  if (!sidesEnough({ sides, lines, game })) {
    followUp = rules.followUp?.slot === "sides" ? rules.followUp : ai.follow_up?.slot === "sides" && ai.follow_up.question ? ai.follow_up : { question: "Who is on each side?", slot: "sides" };
  } else {
    const asked = ctx.asked ?? [];
    // One person and one claim: a single question about them is all there is to ask.
    const q = (ctx.quiet && !asked.length && !unknown) || (sides.length < 2 && asked.length >= 1) ? null : nextQuestion(ai, asked);
    if (q) followUp = { question: q, slot: "context" };
    else if (!ctx.answered && !asked.length && !record && !modifiers.length && !estimate && !field) {
      if (rules.followUp?.slot === "modifiers") followUp = rules.followUp;
      else if (ai.behavior === "clarify" && ai.follow_up?.slot === "modifiers" && ai.follow_up.question) followUp = ai.follow_up;
    }
  }
  // An open question sharpens the line; it never holds the bet back.
  // A line about the app's own workings ("... and the line is the winner") is not how the game works.
  const understood = oneLine(ai.understood ?? "");
  const understanding = /\b(?:the line|moneyline|explains how|we(?:'| wi)ll use|need the other side|is judged as)\b/i.test(understood) ? "" : understood;
  const finish = (p: VoiceBetParse): VoiceBetParse => ({
    ...p,
    ...(p.followUp?.slot === "context" ? { behavior: "create" as const, reasoning: p.reasoning.replace(/\s*Follow-up is required on context\.$/, "") } : {}),
    ...(understanding ? { understanding } : rules.understanding ? { understanding: rules.understanding } : {}),
  });

  const slots = { activity, game, sides, teams, record, modifiers, lines, stake, followUp };
  if (estimate) {
    const out = priceParse(slots, { userPrice: { on: estimate.on, chance: estimate.chance }, statedLine });
    const pct = Math.round(estimate.chance * 100);
    return finish({ ...out, chanceSource: "ai", reasoning: `${estimate.why.replace(/\s+/g, " ").replace(/[.\s]+$/, "")}. That puts ${estimate.on} at ${pct}% and ${estimate.other} at ${100 - pct}%. Drag the line if you know better.`.slice(0, 1200) });
  }
  if (field && multi) {
    const out = priceParse(slots, { statedLine });
    const top = [...field].sort((a, b) => b.chance - a.chance)[0];
    const split = field.map((f) => `${f.label} ${Math.round(f.chance * 100)}%`).join(", ");
    return finish({ ...out, lines: out.lines.map((l) => (l.label === multi.label && l.market_type === "multi_way" && !l.suggested ? { ...l, sides: field! } : l)), chance: top.chance, chanceOn: top.label, chanceSource: "ai", reasoning: `${r!.why.replace(/\s+/g, " ").replace(/[.\s]+$/, "")}. That makes it ${split}.`.slice(0, 1200) });
  }
  // ---- otherwise the numbers are the contract's math ----
  const count = (xs: VoiceLine[]) => xs.filter((l) => !l.suggested).length;
  const keepRulesReasoning = sides === rules.sides && record === rules.record && modifiers.length === rules.modifiers.length && count(lines) === count(rules.lines) && followUp === rules.followUp;
  return finish(priceParse(slots, { userPrice, statedLine, ...(keepRulesReasoning ? { reasoning: () => rules.reasoning } : {}) }));
}

/**
 * The side a model's free-text name points at: its label, someone on it, or a roster written another
 * way ("Akhil, AJ and TJ" for "Akhil + AJ + TJ"). Null when it could be more than one side.
 */
function sideNamed(who: string, sides: VoiceSide[]): VoiceSide | null {
  const direct = sides.find((sd) => same(sd.label, who) || same(sd.label, `Team ${who}`) || (sd.members ?? []).some((m) => same(m, who)));
  if (direct) return direct;
  const words = new Set(norm(who).split(" "));
  const hits = sides.filter((sd) => [sd.label, ...(sd.members ?? [])].some((n) => norm(n).split(" ").every((w) => words.has(w))));
  return hits.length === 1 ? hits[0] : null;
}

const logit = (p: number) => Math.log(p / (1 - p));

/**
 * Steady the model's estimate with the instant one (lib/voice/context.ts) when both exist: the line
 * is the midpoint of the two in log-odds. The small model's number swings from run to run on the
 * same words; the heuristic is deterministic but only knows the facts it can count. The reason keeps
 * the model's words and says the two reads were combined.
 */
export function blendWithHeuristic(parse: VoiceBetParse, h: { on: string; chance: number } | null): VoiceBetParse {
  if (!h || parse.chanceSource !== "ai" || parse.chance == null || !parse.chanceOn || parse.sides.length !== 2) return parse;
  const line = parse.lines.find((l) => !l.suggested && isSideMarket(l) && l.sides.length === 2 && l.sides.some((x) => same(x.label, h.on)));
  const mine = line?.sides.find((x) => same(x.label, h.on));
  if (!line || !mine || !(mine.chance > 0 && mine.chance < 1) || !(h.chance > 0 && h.chance < 1)) return parse;
  const other = line.sides.find((x) => x !== mine)!;
  const mid = 1 / (1 + Math.exp(-(logit(mine.chance) + logit(h.chance)) / 2));
  const p = round6(Math.round(Math.min(EST_MAX, Math.max(EST_MIN, mid)) * 100) / 100);
  if (p === mine.chance) return parse;
  const out = priceParse(parse, { userPrice: { on: mine.label, chance: p } });
  const why = parse.reasoning.split(" That puts ")[0].trim();
  const pct = Math.round(p * 100);
  const hp = Math.round(h.chance * 100);
  const reasoning = `${why} Counting only the numbers you gave puts ${mine.label} at ${hp}%, and the line sits between the two reads. That puts ${mine.label} at ${pct}% and ${other.label} at ${100 - pct}%. Drag the line if you know better.`.slice(0, 1200);
  return { ...out, behavior: parse.behavior, chanceSource: "ai", reasoning, ...(parse.understanding ? { understanding: parse.understanding } : {}) };
}

/** The understood-game line: one sentence, no trailing clause, short enough for one or two rows on a phone. */
function oneLine(raw: string): string {
  let t = raw.replace(/\s+/g, " ").trim();
  const stop = t.search(/[.;!?](?:\s|$)/);
  if (stop > 20) t = t.slice(0, stop);
  if (t.length > 120) t = t.slice(0, 121).replace(/\s+\S*$/, "");
  return t.replace(/[,:;\s]+$/, "");
}

/** A suggestion's label without the number or the "over/under" the row already shows: "Combined goals over 4.5" is "Combined goals". */
function cleanLabel(raw: string, kind: string): string {
  let t = raw.replace(/\s+/g, " ").trim().replace(/[.:;,\s]+$/, "");
  if (kind === "over_under") t = t.replace(/\s*\(?\b(?:over\s*(?:\/|or|and)?\s*under|o\/u|over|under)\b\)?\s*[\d.]*(?:\s+[\p{L}]+)?\s*$/iu, "").replace(/\s+(?:of\s+)?[\d.]+$/, "").trim();
  t = t.replace(/^(?:will|does)\s+/i, "").replace(/\?$/, "").trim();
  return t ? (t[0].toUpperCase() + t.slice(1)).slice(0, 60) : "";
}

/**
 * The model's extra lines, made safe. Each comes as one question and one number: the chance of Yes
 * (yes_no), of Over (over_under, which needs its line) or of the bet's first side ("side": first to
 * score and the like, two-sided bets only). The chance is clipped to 3..97 percent and the other
 * side is its complement, so a line can never sum to anything but one.
 */
function aiSuggestions(ai: AiSlots, sides: VoiceSide[]): VoiceLine[] {
  const out: VoiceLine[] = [];
  // One person and one claim has nothing else to count: extra lines there only restate the claim.
  if (sides.length < 2) return out;
  for (const g of ai.suggestions ?? []) {
    if (out.length >= 4) break;
    // A yes/no has to be a claim, not a question with no yes ("Which team spells it first").
    if (g.kind === "yes_no" && /^(?:which|who|what|how|when|where)\b/i.test(g.label.trim())) continue;
    const said = g.label.toLowerCase();
    const names = sides.flatMap((sd) => [sd.label, ...(sd.members ?? [])]).map((n) => n.toLowerCase());
    if (g.kind === "yes_no") {
      // Settled by watching: it carries a number ("scores 2+ goals") or names a plain event, and it is not the main bet again.
      const event = /\d|\b(?:first|shutout|clean sheet|overtime|extra time|penalt|sweep|comeback|tie|tied|draw|bust|busts|out first|both|lead at half|leads at half|skunk|perfect|hole in one|ace|buzzer|dunk)\b/.test(said);
      const mainAgain = !/\d/.test(said) && names.some((n) => said.includes(n)) && /\b(?:wins?|beats?|more than|most|biggest|finish(?:es)? first|ahead|leads?|outscor\w*|ends? with)\b/.test(said);
      if (!event || mainAgain || /^first\b/.test(said)) continue;
    }
    // "Which side" lines are about an event, never the result or a number.
    if (g.kind === "side" && /\b(?:win|wins|winner|winning|margin|total|time|to reach|to \d+|1st|risk)\b/.test(said)) continue;
    const label = cleanLabel(g.label, g.kind);
    if (!label || !Number.isFinite(g.chance) || g.chance <= 0 || g.chance >= 1) continue;
    if (out.some((x) => norm(x.label) === norm(label))) continue;
    const p = round6(Math.min(0.97, Math.max(0.03, g.chance)));
    const pair = (a: string, b: string) => [
      { label: a, chance: p },
      { label: b, chance: round6(1 - p) },
    ];
    const unit = g.unit?.trim() ? { unit: g.unit.trim() } : {};
    if (g.kind === "over_under") {
      const raw = g.line != null && Number.isFinite(g.line) && g.line >= 0 && g.line <= 100000 ? g.line : null;
      if (raw == null) continue;
      // An over/under hangs on a half number so it can never land exactly on the line.
      const line = Number.isInteger(raw * 2) && !Number.isInteger(raw) ? raw : Math.floor(raw) + 0.5;
      out.push({ market_type: "over_under", label, line, ...unit, sides: pair(`Over ${line}`, `Under ${line}`), suggested: true });
    } else if (g.kind === "side") {
      if (sides.length !== 2) continue;
      out.push({ market_type: "moneyline", label, line: null, unit: "winner", sides: pair(sides[0].label, sides[1].label), suggested: true });
    } else {
      out.push({ market_type: "yes_no", label, line: null, unit: "yes_no", sides: pair("Yes", "No"), suggested: true });
    }
  }
  return out;
}

/** The model's stake, kept only when it is usable: a CUSTOM stake needs its text, and only CUSTOM carries one. */
function aiStake(s: { type: (typeof VOICE_STAKE_TYPES)[number]; amount: number | null; label?: string | null } | null): VoiceBetParse["stake"] {
  if (!s) return null;
  if (s.type === "CUSTOM") {
    const label = cleanStakeLabel(s.label);
    return label ? { type: "CUSTOM", label } : null;
  }
  return { type: s.type, ...(s.amount && s.amount > 0 ? { amount: Math.min(100000, s.amount) } : {}) };
}
