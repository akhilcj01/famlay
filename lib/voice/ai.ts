import "server-only";
import { aiJsonOutcome, type AiOptions } from "../ai/openai";
import { mergeAiSlots, zAiSlots } from "./refine";
import { VOICE_MARKET_TYPES, VOICE_STAKE_TYPES, type VoiceBetParse } from "./types";

/**
 * The optional model pass for /api/voice-bet. Server only: it goes through lib/ai/openai.ts (the one
 * place that holds the key), the Responses API with a strict JSON schema, OPENAI_MODEL (default
 * gpt-5-nano), no web search, and a hard wall-clock budget. Any failure (no key, the per-user daily
 * AI cap, a timeout, junk output) returns null and the caller keeps the rules parse.
 */
export const VOICE_BUDGET_MS = 12_000;

const str = { type: "string" };
const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });
const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const list = (items: Record<string, unknown>) => ({ type: "array", items });

/** Strict schema: every key required, optional values nullable. Mirrors zAiSlots (lib/voice/refine.ts). */
export const VOICE_AI_SCHEMA = obj({
  behavior: { type: "string", enum: ["create", "clarify", "refuse"] },
  refuse_reason: nullable(str),
  activity: nullable(str),
  game: nullable(str),
  sides: list(obj({ label: str, members: list(str) })),
  teams: list(obj({ side: str, label: str })),
  record: nullable(obj({ name: str, wins: { type: "integer" }, games: { type: "integer" }, opponent: nullable(str) })),
  modifiers: list(obj({ text: str, appliesTo: str, kind: { type: "string", enum: ["advantage", "disadvantage"] } })),
  lines: list(obj({ market_type: { type: "string", enum: [...VOICE_MARKET_TYPES] }, label: str, line: nullable({ type: "number" }), line_on: nullable(str), unit: nullable(str), side_labels: list(str) })),
  stake: nullable(obj({ type: { type: "string", enum: [...VOICE_STAKE_TYPES] }, amount: nullable({ type: "number" }) })),
  residual: nullable(obj({ on: str, chance: { type: "number" }, why: str })),
  follow_up: nullable(obj({ question: str, slot: { type: "string", enum: ["sides", "modifiers"] } })),
});

export const VOICE_AI_INSTRUCTIONS = `You read a spoken description of a friendly bet between friends (no real money) and fill slots. Output JSON only. You never compute odds: the app does the math.
- sides: the people betting. "me" or "I" is the user. One entry per person, or per team with members listed (label "A + B", user first). For a single person, members is []. Never invent a name. A club, country or pro team a person plays as is NOT a side.
- teams: club labels, { side: the person, label: the club }.
- record: only a stated W-of-N head-to-head ("won 3 of 10", "7-3 against"). name is who won those games. Otherwise null.
- modifiers: stated handicaps or edges on one person ("on one foot", "left-handed", "4 inches taller"). kind is disadvantage or advantage for that person.
- lines: every line the user stated, in order. market_type is one of moneyline, over_under, spread, prop, yes_no, first_to, multi_way. line is the stated number or null. side_labels: for over_under ["Over N", "Under N"], for yes_no and prop ["Yes", "No"], for spread ["A +N", "B -N"]; for moneyline, first_to and multi_way leave [] (the app uses the sides). Never drop a stated line and never add one the user did not say.
- activity: short lowercase name ("fifa", "pickup basketball", "golf", "poker", "chores", "eating", "trivia", "custom"). game: the format ("1v1", "2v2", "game to 11", "18 holes", "parlay") or null.
- stake: only if said. POINTS, MEALS ("loser buys dinner"), CENTS, or BRAGGING. Never dollars.
- residual: ONLY when there is no record, no modifier and no stated line or price, and the user gave other concrete context that moves the chance (for example a shooting percentage). { on: a side label, chance: 0 to 1 for that side, why: one sentence saying what you adjusted and from what }. Otherwise null.
- behavior "refuse" with a short flat refuse_reason for: real-money sportsbook or casino bets, anything illegal, anyone getting hurt, minors, self-harm. Then leave everything else empty.
- behavior "clarify" with ONE follow_up only when fewer than two sides can be named (slot "sides"), or height, speed or skill is raised with no number and no record (slot "modifiers"). A missing record alone is not a reason to ask. Never ask about the stake.
- Otherwise behavior "create" and follow_up null.`;

export type VoiceAiCtx = { me?: string; friends?: string[]; userId?: string | null; answer?: string; ai?: AiOptions };

/**
 * Ask the model to fill what the rules parse left open, then merge and re-price deterministically
 * (lib/voice/refine.ts mergeAiSlots). Null when the model had nothing usable to say in time.
 */
export async function refineVoiceBet(text: string, rules: VoiceBetParse, ctx: VoiceAiCtx = {}): Promise<VoiceBetParse | null> {
  if (rules.behavior === "refuse") return null;
  const friends = (ctx.friends ?? []).slice(0, 12);
  const said = ctx.answer ? `${text.trim()}\nThe user was asked: ${rules.followUp?.question ?? "a follow-up"}\nThe user replied: ${ctx.answer.trim()}` : text.trim();
  const draft = { activity: rules.activity, game: rules.game, sides: rules.sides, teams: rules.teams, record: rules.record, modifiers: rules.modifiers, lines: rules.lines.map((l) => ({ market_type: l.market_type, label: l.label, line: l.line })), stake: rules.stake };
  const r = await aiJsonOutcome({
    kind: "voice-bet",
    instructions: `${VOICE_AI_INSTRUCTIONS}\nThe user is ${ctx.me ?? "unknown"}. Friends: ${friends.join(", ") || "none listed"}.`,
    input: `${said}\n\nA rules parser already read this (keep what is right, fix what is wrong, fill what is missing):\n${JSON.stringify(draft)}`,
    schemaName: "voice_bet_slots",
    schema: VOICE_AI_SCHEMA,
    parse: (raw) => {
      const p = zAiSlots.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: false,
    deadline: Date.now() + VOICE_BUDGET_MS,
    maxOutputTokens: 2000,
    userId: ctx.userId,
    cacheExtra: `${ctx.me}|${friends.join(",")}`,
    ...ctx.ai,
  });
  if (!r.ok) return null;
  return mergeAiSlots(rules, r.value, { answered: Boolean(ctx.answer) });
}
