/**
 * Merging a model's reading of a spoken bet into the rules parse. Pure (zod only), so it is tested
 * without a network and could run anywhere.
 *
 * The model only fills slots the rules parser left open. It never sets a number when the contract's
 * math has something to work with:
 *   - a stated line or a record the rules parser found is never dropped or replaced
 *   - every chance is re-priced by lib/voice/price.ts (user-set, Laplace, modifiers, even, parlay)
 *   - the model's own estimate (`residual`) is used only when there is no record, no modifier and
 *     no user-set line or price, it must come with a reason, and it is tagged chanceSource "ai"
 *   - at most one follow-up, only for slot "sides" or "modifiers", never after a reply was given
 *     unless the sides are still missing
 */
import { z } from "zod";
import { clipChance, fmt6, round6 } from "./odds";
import { isSideMarket, labelIsPerson, priceParse, sidesEnough } from "./price";
import { VOICE_MARKET_TYPES, VOICE_STAKE_TYPES, refusalParse, type VoiceBetParse, type VoiceFollowUp, type VoiceLine, type VoiceModifier, type VoiceSide } from "./types";

const s = (max: number) => z.string().trim().max(max);

/** What the model returns (strict JSON schema in lib/voice/ai.ts; nullable instead of optional). */
export const zAiSlots = z.object({
  behavior: z.enum(["create", "clarify", "refuse"]),
  refuse_reason: s(160).nullable(),
  activity: s(60).nullable(),
  game: s(60).nullable(),
  sides: z.array(z.object({ label: s(80), members: z.array(s(40)).max(8) })).max(12),
  teams: z.array(z.object({ side: s(80), label: s(60) })).max(12),
  record: z.object({ name: s(80), wins: z.number(), games: z.number(), opponent: s(80).nullable() }).nullable(),
  modifiers: z.array(z.object({ text: s(120), appliesTo: s(80), kind: z.enum(["advantage", "disadvantage"]) })).max(8),
  lines: z.array(z.object({ market_type: z.enum(VOICE_MARKET_TYPES), label: s(120), line: z.number().nullable(), line_on: s(80).nullable(), unit: s(30).nullable(), side_labels: z.array(s(80)).max(12) })).max(12),
  stake: z.object({ type: z.enum(VOICE_STAKE_TYPES), amount: z.number().nullable() }).nullable(),
  residual: z.object({ on: s(80), chance: z.number(), why: s(300) }).nullable(),
  follow_up: z.object({ question: s(200), slot: z.enum(["sides", "modifiers"]) }).nullable(),
});
export type AiSlots = z.infer<typeof zAiSlots>;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/**
 * Is the rules parse thin enough that a model pass is worth its latency? A clean create with a
 * known activity, or a clarify the model cannot answer either ("First to 11 tonight"), is not.
 */
export function shouldRefine(rules: VoiceBetParse, text: string): boolean {
  if (rules.behavior === "refuse") return false;
  const words = text.trim().split(/\s+/).length;
  if (rules.lines.every((l) => l.sides.length < 2)) return words >= 6;
  if (rules.activity == null || (rules.activity === "custom" && rules.game !== "parlay")) return true;
  if (rules.behavior === "clarify" && rules.followUp?.slot === "sides") return words >= 8;
  // Long, rambling speech, or a stat the rules do not price ("shoots 40 percent from three").
  return words > 32 || /\b\d{1,2}\s?(?:%|percent)\s+(?:from|on|of|shooter|shooting)\b/i.test(text);
}

export function mergeAiSlots(rules: VoiceBetParse, ai: AiSlots, ctx: { answered?: boolean } = {}): VoiceBetParse {
  if (rules.behavior === "refuse") return rules;
  if (ai.behavior === "refuse") return refusalParse((ai.refuse_reason || "We can't make that bet.").slice(0, 140));

  // ---- sides: the model's only when the rules found fewer; a club is never a side ----
  const clubs = [...(rules.teams ?? []), ...ai.teams].map((t) => t.label);
  const aiSides: VoiceSide[] = [];
  for (const x of ai.sides) {
    const members = [...new Set(x.members.filter(Boolean))];
    const label = x.label || members.join(" + ");
    if (!label || clubs.some((c) => same(c, label)) || aiSides.some((y) => same(y.label, label))) continue;
    aiSides.push(members.length >= 2 ? { label, members } : { label });
  }
  const sides = aiSides.length > rules.sides.length && rules.sides.every((r) => aiSides.some((a) => same(a.label, r.label) || labelIsPerson(a.label, r.label, aiSides))) ? aiSides.slice(0, 8) : rules.sides;
  const onBet = (who: string) => sides.some((sd) => same(sd.label, who) || (sd.members ?? []).some((m) => same(m, who)));

  const teams = rules.teams?.length ? rules.teams : ai.teams.filter((t) => t.label && onBet(t.side) && !onBet(t.label));

  // ---- record: the rules' regex wins; the model's must be whole numbers about someone on the bet ----
  let record = rules.record;
  if (!record && ai.record) {
    const { name, wins, games, opponent } = ai.record;
    if (Number.isInteger(wins) && Number.isInteger(games) && games > 0 && wins >= 0 && wins <= games && games <= 10000 && onBet(name)) {
      record = { name, wins, games, ...(opponent && onBet(opponent) && !same(opponent, name) ? { opponent } : {}) };
    }
  }

  const modifiers: VoiceModifier[] = [...rules.modifiers];
  for (const m of ai.modifiers) {
    if (!m.text || !onBet(m.appliesTo) || modifiers.some((x) => norm(x.text) === norm(m.text) && same(x.appliesTo, m.appliesTo))) continue;
    if (modifiers.length < 8) modifiers.push({ text: m.text, appliesTo: m.appliesTo, kind: m.kind });
  }

  // ---- lines: every rules line stays; the model may add ones the rules did not see ----
  const sideLabels = sides.length >= 2 ? sides.map((sd) => ({ label: sd.label, chance: 0 })) : [];
  const lines: VoiceLine[] = rules.lines.map((l) => (rules.game !== "parlay" && isSideMarket(l) && sideLabels.length ? { ...l, sides: sideLabels } : l));
  let aiStated = false;
  for (const l of ai.lines) {
    if (!l.label || lines.length >= 12) continue;
    if (lines.some((x) => norm(x.label) === norm(l.label) || (x.market_type === l.market_type && isSideMarket(x)) || (x.market_type === l.market_type && x.line === l.line && l.line != null))) continue;
    const own = [...new Set(l.side_labels.filter(Boolean))];
    const lineSides = isSideMarket(l) ? sideLabels : own.length >= 2 ? own.map((label) => ({ label, chance: 0 })) : [];
    if (!isSideMarket(l) && lineSides.length < 2) continue;
    if ((l.market_type === "spread" || l.market_type === "over_under") && l.line != null) aiStated = true;
    lines.push({ market_type: l.market_type, label: l.label, line: l.line, sides: lineSides, ...(l.line_on ? { line_on: l.line_on } : {}), ...(l.unit ? { unit: l.unit } : {}) });
  }

  const activity = rules.activity && rules.activity !== "custom" ? rules.activity : ai.activity || rules.activity;
  const game = rules.game ?? (ai.game || null);
  const stake = rules.stake ?? (ai.stake ? { type: ai.stake.type, ...(ai.stake.amount && ai.stake.amount > 0 ? { amount: Math.min(100000, ai.stake.amount) } : {}) } : null);

  // ---- one follow-up at most ----
  let followUp: VoiceFollowUp | null = null;
  if (!sidesEnough({ sides, lines, game })) {
    followUp = rules.followUp?.slot === "sides" ? rules.followUp : ai.follow_up?.slot === "sides" && ai.follow_up.question ? ai.follow_up : { question: "Who is on each side?", slot: "sides" };
  } else if (!ctx.answered && !record && !modifiers.length) {
    if (rules.followUp?.slot === "modifiers") followUp = rules.followUp;
    else if (ai.behavior === "clarify" && ai.follow_up?.slot === "modifiers" && ai.follow_up.question) followUp = ai.follow_up;
  }

  // ---- numbers: always the contract's math ----
  const userOn = rules.chanceSource === "user_set" && rules.chanceOn != null && rules.chance != null && lines.some((l) => l.sides.length === 2 && l.sides.some((x) => same(x.label, rules.chanceOn!)));
  const userPrice = userOn ? { on: rules.chanceOn!, chance: rules.chance! } : null;
  const statedLine = (rules.chanceSource === "user_set" && !userPrice) || aiStated;
  const slots = { activity, game, sides, teams, record, modifiers, lines, stake, followUp };
  const keepRulesReasoning = sides === rules.sides && record === rules.record && modifiers.length === rules.modifiers.length && lines.length === rules.lines.length && followUp === rules.followUp;
  const priced = priceParse(slots, { userPrice, statedLine, ...(keepRulesReasoning ? { reasoning: () => rules.reasoning } : {}) });

  // ---- the model's own estimate: only for context the math has nothing to say about ----
  const r = ai.residual;
  const mathOwnsIt = priced.chanceSource !== "even" || modifiers.length > 0 || priced.game === "parlay" || priced.behavior !== "create";
  if (r && r.why && !mathOwnsIt && Number.isFinite(r.chance) && r.chance > 0 && r.chance < 1) {
    const line = priced.lines.find((l) => isSideMarket(l) && l.sides.length === 2 && l.sides.some((x) => labelIsPerson(x.label, r.on, sides)));
    const target = line?.sides.find((x) => labelIsPerson(x.label, r.on, sides));
    const p = round6(clipChance(r.chance));
    if (target && p !== 0.5) {
      const out = priceParse(slots, { userPrice: { on: target.label, chance: p } });
      return { ...out, chanceSource: "ai", reasoning: `No record or user-set line was stated, so this is an AI adjustment for stated context: ${r.why.replace(/[.\s]+$/, "")}. ${target.label} ${fmt6(p)}, the other side is the complement ${fmt6(1 - p)}.`.slice(0, 1200) };
    }
  }
  return priced;
}
