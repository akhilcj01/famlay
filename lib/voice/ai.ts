import "server-only";
import { aiJsonOutcome, type AiOptions } from "../ai/openai";
import { mergeDrafts, parseVoiceFallback } from "./fallback";
import { normalizeDraft } from "./normalize";
import { GAME_TYPES, VOICE_FORMATS, VOICE_LINE_KINDS, type VoiceDraft } from "./types";

/** Hard wall-clock budget for the model call; past it the rules parser answers. */
export const VOICE_BUDGET_MS = 12_000;

const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: "null" }] });
const str = { type: "string" };

/** Strict JSON schema for the Responses API (every key required; optional ones are nullable). */
export const VOICE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "activity", "gameType", "format", "sides", "record", "conditions", "stake", "lines", "followUps"],
  properties: {
    title: str,
    activity: str,
    gameType: { type: "string", enum: GAME_TYPES.map((g) => g.id) },
    format: { type: "string", enum: [...VOICE_FORMATS] },
    sides: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["label", "people", "club"], properties: { label: str, people: { type: "array", items: str }, club: nullable(str) } },
    },
    record: nullable({
      type: "object",
      additionalProperties: false,
      required: ["sideIndex", "wins", "games", "text"],
      properties: { sideIndex: { type: "integer", enum: [0, 1] }, wins: { type: "integer" }, games: { type: "integer" }, text: str },
    }),
    conditions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "favors", "adjustPct", "reason"],
        properties: { text: str, favors: { type: "integer", enum: [0, 1] }, adjustPct: { type: "number" }, reason: str },
      },
    },
    stake: nullable({
      type: "object",
      additionalProperties: false,
      required: ["type", "amount", "text"],
      properties: { type: { type: "string", enum: ["POINTS", "MONEY", "MEALS", "CENTS"] }, amount: { type: "number" }, text: str },
    }),
    lines: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["kind", "label", "subject", "line", "unit"],
        properties: { kind: { type: "string", enum: VOICE_LINE_KINDS }, label: str, subject: nullable(str), line: nullable({ type: "number" }), unit: nullable(str) },
      },
    },
    followUps: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["id", "question", "options"], properties: { id: str, question: str, options: { type: "array", items: str } } },
    },
  },
} as const;

export const VOICE_INSTRUCTIONS = `You turn a spoken description of a friendly bet (no real money, friends only) into a structured draft. Output JSON only.
Rules:
- People are the sides. sides has exactly 2 entries. label is the person ("Akhil") or the team of people ("Akhil + Rohan"); people lists their names. "me"/"I" is the user.
- Club/team names (Barcelona, Ivory Coast, Lakers) are labels only: put them in club on the side of the person who plays as them. Never make a club a side when people are named.
- A record like "won 3 of the last 10" belongs to the side that WON those games: record.sideIndex is that side, wins is how many they won, games the total. "X lost 2 of 5" means the other side won 2 of 5.
- Conditions ("playing on one foot", "off hand", "blindfolded", "injured", "way better", "taller") each get adjustPct: signed percentage points applied to side 0's win probability (negative helps side 1), favors = the side it helps, and a one-line reason. Typical sizes: major handicap (one foot, one hand, blindfolded, injured) 20-30 points; off hand 10-20; tired/hungover 5-10; clear skill gap 10-20; small edge 5.
- Extract EVERY line the user stated, in order, using these kinds: winner (2-way), match_result (3-way with draw), total (over/under; line = the number if said, else null; unit like goals/points), btts (both teams to score), spread (line from side 0's view, negative = side 0 gives points; null if no number), first_to (line = N; "best of 5" is first_to 3), prop_count ("how many times will X say Y": subject X, label like 'Times Rohan says "shoot"', line if said else 2.5, unit "times"), yesno.
- If no line was stated, give the standard lines for the game (FC: match_result, total goals, btts; basketball: winner, spread; otherwise winner). A yes/no question about one event: format "yesno", sides "Yes"/"No", line kind yesno.
- format: 1v1, 2v2, teams (more than 2 a side), solo (one person vs a target), yesno.
- gameType: the closest id from the enum (fc for FIFA/EA FC/soccer video games, 2k for NBA 2K, basketball for pickup hoops, custom if none fits).
- stake: only if said (MONEY for dollars, MEALS for "loser buys dinner", CENTS, POINTS), else null.
- followUps: only when information is truly needed to price (height, speed, skill, recent form) and nothing about it was said; at most 3 short questions with 2-4 short options (use the side labels as options where it fits). Usually [].
- title: short, like "AJ vs TJ · Basketball 1v1". activity: the game, e.g. "FC", "Basketball".`;

export type VoiceAiCtx = { me?: string; friends?: string[]; userId?: string | null; answers?: Record<string, string>; draft?: VoiceDraft; ai?: AiOptions };

/** Text the model (and the rules parser) sees: the transcript plus any follow-up answers. */
export function withAnswers(text: string, answers?: Record<string, string>, draft?: VoiceDraft): string {
  const qa = Object.entries(answers ?? {})
    .filter(([, a]) => a)
    .map(([id, a]) => {
      const q = draft?.followUps.find((f) => f.id === id)?.question ?? id;
      return `${q} ${a}.`;
    });
  return qa.length ? `${text.trim()}\nAnswers: ${qa.join(" ")}` : text.trim();
}

/** The model's draft, normalized, or null (no key, cap, timeout, junk). */
export async function voiceDraftAi(text: string, ctx: VoiceAiCtx): Promise<VoiceDraft | null> {
  const appending = Boolean(ctx.draft);
  const input = appending
    ? `Current draft (JSON):\n${JSON.stringify({ ...ctx.draft, source: undefined })}\n\nThe user adds: ${text}\n\nReturn the full updated draft: keep everything in the current draft and merge in what the user adds (new lines, conditions, record, stake, clubs).`
    : withAnswers(text, ctx.answers);
  const r = await aiJsonOutcome({
    kind: "voice-bet",
    instructions: `${VOICE_INSTRUCTIONS}\nThe user is ${ctx.me ?? "unknown"}. Friends: ${(ctx.friends ?? []).slice(0, 12).join(", ") || "none listed"}.`,
    input,
    schemaName: "voice_bet",
    schema: VOICE_SCHEMA as unknown as Record<string, unknown>,
    parse: (raw) => normalizeDraft(raw, "ai", text),
    webSearch: false,
    deadline: Date.now() + VOICE_BUDGET_MS,
    maxOutputTokens: 2500,
    userId: ctx.userId,
    cacheExtra: `${ctx.me}|${(ctx.friends ?? []).slice(0, 12).join(",")}`,
    ...ctx.ai,
  });
  return r.ok ? r.value : null;
}

/**
 * Lines the user clearly said that the model dropped: the rules parser's keyword lines (no seeded
 * defaults) are added back, so "extract every line" holds even when the model skips one.
 */
export function backfillLines(ai: VoiceDraft, text: string, ctx: { me?: string }): VoiceDraft {
  const rules = parseVoiceFallback(text, { me: ctx.me, known: ai.sides.flatMap((s) => s.people), append: true });
  const kinds = new Set(ai.lines.map((l) => l.kind));
  const missing = rules.lines.filter((l) => !kinds.has(l.kind));
  return missing.length ? { ...ai, lines: [...ai.lines, ...missing].slice(0, 12) } : ai;
}

/** Rules-only draft (no model): a fresh parse, or the addition merged into the draft on screen. */
export function voiceDraftRules(text: string, ctx: { me?: string; friends?: string[]; answers?: Record<string, string>; draft?: VoiceDraft }): VoiceDraft {
  if (ctx.draft) {
    // Names on the draft keep their sides: the addition is read against them.
    const add = parseVoiceFallback(text, { me: ctx.me, known: ctx.draft.sides.flatMap((s) => s.people), append: true, answers: ctx.answers, sides: ctx.draft.sides, format: ctx.draft.format });
    const merged = mergeDrafts(ctx.draft, add);
    // Re-cap the stacked condition points against the merged record.
    return normalizeDraft(merged, ctx.draft.source, text) ?? merged;
  }
  return parseVoiceFallback(text, { me: ctx.me, known: ctx.friends, answers: ctx.answers });
}
