/**
 * Voice-to-bet draft: the structured bet a spoken (or typed) description turns into. Pure: shared by
 * the /api/voice-bet route, the rule-based fallback (lib/voice/fallback.ts), the odds math
 * (lib/voice/odds.ts) and the create screen (components/voice/VoiceBet.tsx).
 */
import { z } from "zod";
import type { Category } from "../categories";

export type VoiceLineKind = "winner" | "match_result" | "total" | "btts" | "spread" | "first_to" | "prop_count" | "yesno";
export const VOICE_LINE_KINDS: VoiceLineKind[] = ["winner", "match_result", "total", "btts", "spread", "first_to", "prop_count", "yesno"];

export type GameTypeSeedLine = { kind: VoiceLineKind; label: string; line?: number; unit?: string };

/** "soccer": goals model (match result, total goals, btts); "points": margin model (spreads, total points). */
export type GameModel = "soccer" | "points" | "generic";

export type GameType = {
  id: string;
  label: string;
  /** team/research/bet-catalog.json category this pill draws on. */
  catalog: string;
  /** lib/categories.ts key the bet is filed under. */
  category: Category;
  model: GameModel;
  /** Short placeholder example for the field after the pill is tapped. */
  example: string;
  /** Standard lines seeded when the pill is tapped. */
  lines: GameTypeSeedLine[];
  /** Format implied by the pill, if any. */
  format?: VoiceFormat;
};

const W: GameTypeSeedLine = { kind: "winner", label: "Winner" };

/** Bet-type pills on /new, in display order. Categories follow team/research/bet-catalog.json. */
export const GAME_TYPES: GameType[] = [
  { id: "fc", label: "Video game (FC)", catalog: "video-games", category: "video_games", model: "soccer", example: "Me vs Rohan on FC, I'm Barcelona, he's Arsenal, total goals and both teams to score", lines: [{ kind: "match_result", label: "Match result" }, { kind: "total", label: "Total goals", unit: "goals" }, { kind: "btts", label: "Both teams to score" }] },
  { id: "2k", label: "2K", catalog: "video-games", category: "video_games", model: "points", example: "Me vs Sam in 2K, Lakers vs Celtics, spread and total points", lines: [W, { kind: "spread", label: "Spread", unit: "points" }, { kind: "total", label: "Total points", line: 180.5, unit: "points" }] },
  { id: "basketball", label: "Pickup basketball", catalog: "pickup-basketball", category: "sports", model: "points", example: "AJ vs TJ one on one to 21, AJ won 6 of the last 10", lines: [W, { kind: "spread", label: "Spread", unit: "points" }] },
  { id: "1v1", label: "1v1", catalog: "wild", category: "other", model: "generic", format: "1v1", example: "Me vs Dev one on one, he won 4 of the last 5", lines: [W] },
  { id: "2v2", label: "2v2", catalog: "wild", category: "other", model: "generic", format: "2v2", example: "Me and Rohan vs Sam and Dev, first to 3 wins", lines: [W] },
  { id: "board", label: "Board game", catalog: "board-games", category: "board_games", model: "generic", example: "Catan tonight, me vs Priya, she won 5 of the last 8", lines: [W] },
  { id: "cards", label: "Card game", catalog: "board-games", category: "board_games", model: "generic", example: "Uno, me vs Sam, best of 3", lines: [W] },
  { id: "poker", label: "Poker", catalog: "board-games", category: "board_games", model: "generic", example: "Poker night, who busts first, me or Dev", lines: [W] },
  { id: "chess", label: "Chess", catalog: "board-games", category: "board_games", model: "generic", example: "Chess, me vs Rohan, he beat me 7 out of 10", lines: [W] },
  { id: "eating", label: "Eating", catalog: "eating-drinking", category: "eating", model: "generic", example: "Rohan vs Sam, who finishes a burrito first", lines: [W] },
  { id: "drinking", label: "Drinking", catalog: "eating-drinking", category: "eating", model: "generic", example: "Who finishes a liter of water faster, me or Dev", lines: [W] },
  { id: "chores", label: "Chores", catalog: "chores", category: "chores", model: "generic", example: "Will Sam do the dishes before 9pm", format: "yesno", lines: [{ kind: "yesno", label: "Happens" }] },
  { id: "golf", label: "Golf", catalog: "sports", category: "sports", model: "points", example: "Me vs Dev, 9 holes, total strokes", lines: [W, { kind: "total", label: "Total strokes", line: 90.5, unit: "strokes" }] },
  { id: "pool", label: "Pool", catalog: "sports", category: "sports", model: "generic", example: "8-ball, me vs TJ, first to 3 racks", lines: [W] },
  { id: "pingpong", label: "Ping pong", catalog: "sports", category: "sports", model: "points", example: "Ping pong to 21, me vs Rohan, spread", lines: [W, { kind: "spread", label: "Spread", unit: "points" }] },
  { id: "pickleball", label: "Pickleball", catalog: "sports", category: "sports", model: "points", example: "Pickleball doubles, me and Sam vs Dev and Priya", lines: [W] },
  { id: "tennis", label: "Tennis", catalog: "sports", category: "sports", model: "generic", example: "Tennis, me vs Rohan, one set", lines: [W] },
  { id: "bowling", label: "Bowling", catalog: "sports", category: "sports", model: "points", example: "Bowling, me vs Sam, total pins", lines: [W, { kind: "total", label: "Total pins", line: 250.5, unit: "pins" }] },
  { id: "darts", label: "Darts", catalog: "sports", category: "sports", model: "generic", example: "Darts, me vs Dev, best of 3 legs", lines: [W] },
  { id: "cornhole", label: "Cornhole", catalog: "sports", category: "sports", model: "points", example: "Cornhole to 21, me and Sam vs Rohan and Dev", lines: [W] },
  { id: "running", label: "Running", catalog: "fitness", category: "fitness", model: "generic", example: "Will Rohan run a mile under 7 minutes", format: "yesno", lines: [{ kind: "yesno", label: "Happens" }] },
  { id: "fitness", label: "Fitness", catalog: "fitness", category: "fitness", model: "generic", example: "Me vs Sam, most pushups in 2 minutes", lines: [W] },
  { id: "trivia", label: "Trivia", catalog: "trivia", category: "other", model: "generic", example: "Trivia night, me vs Priya, who scores more", lines: [W] },
  { id: "watch", label: "Watch party (pro sports)", catalog: "sports", category: "sports", model: "generic", example: "Lakers vs Celtics tonight, me on Lakers, Rohan on Celtics", lines: [W] },
  { id: "travel", label: "Travel", catalog: "travel-time", category: "other", model: "generic", example: "Will Dev's flight land on time", format: "yesno", lines: [{ kind: "yesno", label: "Happens" }] },
  { id: "life", label: "Life", catalog: "life-events", category: "other", model: "generic", example: "Will Sam show up on time Saturday", format: "yesno", lines: [{ kind: "yesno", label: "Happens" }] },
  { id: "work", label: "Work/school", catalog: "school-work", category: "other", model: "generic", example: "Who gets the higher grade on the midterm, me or Priya", lines: [W] },
  { id: "dares", label: "Dares", catalog: "wild", category: "dares", model: "generic", example: "Will Rohan take a 2 minute ice bath", format: "yesno", lines: [{ kind: "yesno", label: "Happens" }] },
  { id: "custom", label: "Custom", catalog: "wild", category: "other", model: "generic", example: "Say the whole bet: who, the game, record, conditions, lines", lines: [W] },
];

export const GAME_TYPE_IDS = GAME_TYPES.map((g) => g.id) as [string, ...string[]];
export type GameTypeId = string;

export function gameType(id: string | null | undefined): GameType {
  return GAME_TYPES.find((g) => g.id === id) ?? GAME_TYPES[GAME_TYPES.length - 1];
}

export const VOICE_FORMATS = ["1v1", "2v2", "teams", "solo", "yesno"] as const;
export type VoiceFormat = (typeof VOICE_FORMATS)[number];

export type VoiceSide = { label: string; people: string[]; club?: string };
export type VoiceRecord = { sideIndex: 0 | 1; wins: number; games: number; text: string };
export type VoiceCondition = { text: string; favors: 0 | 1; /** signed percentage points applied to side 0 */ adjustPct: number; reason: string };
export type VoiceStake = { type: "POINTS" | "MONEY" | "MEALS" | "CENTS"; amount: number; text: string };
export type VoiceLine = {
  kind: VoiceLineKind;
  label: string;
  /** Who/what the line is about (a person for props and spreads). */
  subject?: string;
  /** The number: O/U line, spread (from side 0's view, negative = side 0 gives), first-to N. */
  line?: number;
  /** Noun for totals and counts ("goals", "points", "times"). */
  unit?: string;
};
export type VoiceFollowUp = { id: string; question: string; options: string[] };

export type VoiceDraft = {
  title: string;
  activity: string;
  gameType: GameTypeId;
  format: VoiceFormat;
  sides: [VoiceSide, VoiceSide];
  record?: VoiceRecord;
  conditions: VoiceCondition[];
  stake?: VoiceStake;
  lines: VoiceLine[];
  followUps: VoiceFollowUp[];
  source: "ai" | "rules";
};

// ---------------- zod (request bodies, AI output, client edits) ----------------

const str = (max: number) => z.string().trim().max(max);
const zSide = z.object({ label: str(60).min(1), people: z.array(str(40).min(1)).max(6), club: str(60).optional() });
export const zVoiceLine = z.object({
  kind: z.enum(VOICE_LINE_KINDS as [VoiceLineKind, ...VoiceLineKind[]]),
  label: str(80).min(1),
  subject: str(60).optional(),
  line: z.number().min(-1000).max(100000).optional(),
  unit: str(30).optional(),
});
export const zVoiceDraft = z.object({
  title: str(120),
  activity: str(60),
  gameType: z.string().max(20),
  format: z.enum(VOICE_FORMATS),
  sides: z.tuple([zSide, zSide]),
  record: z.object({ sideIndex: z.union([z.literal(0), z.literal(1)]), wins: z.number().int().min(0).max(10000), games: z.number().int().min(1).max(10000), text: str(120) }).optional(),
  conditions: z.array(z.object({ text: str(120).min(1), favors: z.union([z.literal(0), z.literal(1)]), adjustPct: z.number().min(-94).max(94), reason: str(160) })).max(6),
  stake: z.object({ type: z.enum(["POINTS", "MONEY", "MEALS", "CENTS"]), amount: z.number().positive().max(100000), text: str(60) }).optional(),
  lines: z.array(zVoiceLine).max(12),
  followUps: z.array(z.object({ id: str(40).min(1), question: str(160).min(1), options: z.array(str(40).min(1)).min(1).max(5) })).max(3),
  source: z.enum(["ai", "rules"]),
});

export const voiceBetRequestSchema = z.object({
  text: z.string().trim().min(3, "Say or type the bet first").max(1200, "Keep it under 1200 characters"),
  /** Answers to follow-up questions, by follow-up id. */
  answers: z.record(z.string().max(40), z.string().trim().max(80)).optional(),
  /** Append mode: the draft on screen; the new text adds to it instead of replacing it. */
  draft: zVoiceDraft.optional(),
  useAi: z.boolean().default(true),
});
export type VoiceBetRequest = z.infer<typeof voiceBetRequestSchema>;
