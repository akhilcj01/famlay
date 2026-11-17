/**
 * Voice-to-bet contract types and request schemas. Pure (zod only): safe in a client bundle.
 *
 * The canonical `VoiceBetParse` shape lives in components/create/types.ts section 1, which is a
 * field-for-field copy of team/research/voice-to-bet-spec.md. It is re-exported here (type-only, so
 * nothing from components/ is bundled) and never redefined: the parser, the route and the create
 * card always agree.
 */
import { z } from "zod";
import type {
  ChanceSource,
  VoiceBetParse,
  VoiceFollowUp,
  VoiceLine,
  VoiceLineSide,
  VoiceMarketType,
  VoiceModifier,
  VoiceRecord,
  VoiceSide,
  VoiceSlot,
  VoiceStake,
  VoiceTeamLabel,
  VoiceTurn,
} from "../../components/create/types";

export type { ChanceSource, VoiceBetParse, VoiceFollowUp, VoiceLine, VoiceLineSide, VoiceMarketType, VoiceModifier, VoiceRecord, VoiceSide, VoiceSlot, VoiceStake, VoiceTeamLabel, VoiceTurn };

export const VOICE_SLOTS = ["activity", "game", "sides", "teams", "record", "modifiers", "lines", "stake", "context"] as const satisfies readonly VoiceSlot[];
export const CHANCE_SOURCES = ["laplace", "laplace+modifier", "user_set", "even", "ai", "live"] as const satisfies readonly ChanceSource[];
export const VOICE_MARKET_TYPES = ["moneyline", "over_under", "spread", "prop", "yes_no", "first_to", "multi_way"] as const satisfies readonly VoiceMarketType[];
export const VOICE_STAKE_TYPES = ["POINTS", "MEALS", "CENTS", "BRAGGING", "CUSTOM"] as const satisfies readonly VoiceStake["type"][];

/** Who is speaking and who they play with. `me` replaces "me" / "I"; friends are matched case-insensitively. */
export type VoiceCtx = {
  /** Skip the context estimate (the model pass prices from the plain rules read). */
  plain?: boolean;
  me?: string;
  friends?: string[];
  /** The reply to the one follow-up question the last parse asked. */
  answer?: string;
  /** The parse on screen (possibly edited). With `answer`, the reply is merged into it instead of the raw text. */
  prior?: VoiceBetParse | null;
};

// ---------------- zod: anything that crosses the wire ----------------

const str = (max: number) => z.string().trim().max(max);
const chance = z.number().min(0).max(1);

/** The one length bound on what a user says or types: far above any real description, and never shown as an error below it. */
export const VOICE_TEXT_MAX = 20000;

export const zVoiceSide = z.object({ label: str(80).min(1), members: z.array(str(40).min(1)).max(12).optional() });
export const zVoiceLine = z.object({
  market_type: z.enum(VOICE_MARKET_TYPES),
  label: str(120).min(1),
  line: z.number().min(-1000).max(100000).nullable(),
  line_on: str(80).optional(),
  unit: str(30).optional(),
  sides: z.array(z.object({ label: str(80).min(1), chance })).max(12),
  suggested: z.literal(true).optional(),
});
export const zVoiceBetParse = z.object({
  behavior: z.enum(["create", "clarify", "refuse"]),
  activity: str(60).nullable(),
  game: str(60).nullable(),
  sides: z.array(zVoiceSide).max(12),
  teams: z.array(z.object({ side: str(80).min(1), label: str(60).min(1) })).max(12).nullable(),
  record: z.object({ name: str(80).min(1), wins: z.number().int().min(0).max(10000), games: z.number().int().min(1).max(10000), opponent: str(80).optional() }).nullable(),
  modifiers: z.array(z.object({ text: str(120).min(1), appliesTo: str(80).min(1), kind: z.enum(["advantage", "disadvantage"]) })).max(8),
  lines: z.array(zVoiceLine).max(16),
  stake: z.object({ type: z.enum(VOICE_STAKE_TYPES), amount: z.number().positive().max(100000).optional(), label: str(400).optional() }).nullable(),
  chance: chance.nullable(),
  chanceOn: str(80).nullable(),
  chanceSource: z.enum(CHANCE_SOURCES),
  reasoning: str(1200),
  followUp: z.object({ question: str(240).min(1), slot: z.enum(VOICE_SLOTS) }).nullable(),
  understanding: str(200).optional(),
  event: z.object({ ref: z.string().regex(/^[a-z]+\/[a-z0-9._-]+:[a-z0-9.-]{1,80}:(home|away)$/).max(80), label: str(80), live: z.boolean(), books: z.number().int().min(0).max(200).optional() }).optional(),
});

/** How many questions the app may ask about one bet, skipped ones included. */
export const MAX_QUESTIONS = 3;
/** The back-and-forth so far. A little headroom over MAX_QUESTIONS for the rules parser's own sides question. */
export const zVoiceExchange = z.array(z.object({ question: str(240).min(1), answer: z.string().trim().max(VOICE_TEXT_MAX).nullable() })).max(6);

/** The exchange as plain text, for the model and for the context stored on the bet. */
export function exchangeText(exchange: readonly VoiceTurn[] | undefined): string {
  return (exchange ?? []).map((t) => `Q: ${t.question}\nA: ${t.answer?.trim() ? t.answer.trim() : "(skipped)"}`).join("\n");
}

/** POST /api/voice-bet body. */
export const voiceBetRequestSchema = z.object({
  text: z.string().trim().min(3, "Say or type the bet first").max(VOICE_TEXT_MAX, "That is too long to read in one go"),
  /** Reply to the follow-up question. */
  answer: z.string().trim().min(1).max(VOICE_TEXT_MAX).optional(),
  /** The parse on screen (possibly edited). Used with `answer`. */
  prior: zVoiceBetParse.optional(),
  /** Every question asked so far with its reply (null: skipped), oldest first. The last reply is also sent as `answer`. */
  exchange: zVoiceExchange.optional(),
  /** false: rules parser only, never the model. */
  useAi: z.boolean().default(true),
  /** true: the user said this is not the real game it was matched to; do not look one up. */
  noGame: z.boolean().optional(),
});
export type VoiceBetRequest = z.input<typeof voiceBetRequestSchema>;

/** A parse with nothing in it (the base of a refusal). */
export function emptyParse(): VoiceBetParse {
  return {
    behavior: "create",
    activity: null,
    game: null,
    sides: [],
    teams: null,
    record: null,
    modifiers: [],
    lines: [],
    stake: null,
    chance: null,
    chanceOn: null,
    chanceSource: "even",
    reasoning: "",
    followUp: null,
  };
}

/** The contract's refusal: nothing parsed, nothing asked, one short flat sentence. */
export function refusalParse(reason: string): VoiceBetParse {
  return { ...emptyParse(), behavior: "refuse", reasoning: reason };
}
