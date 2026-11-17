/**
 * The input contract of createVoiceBetAction (app/new/voice-actions.ts). It lives here, outside the
 * "use server" file, so it can be imported by tests and by the client without becoming an action.
 */
import { z } from "zod";
import { STAKE_TYPES, type StakeType } from "../stakes";
import { zId } from "../validation";
import { VOICE_TEXT_MAX, zVoiceBetParse, zVoiceExchange } from "./types";

export const voiceBetActionSchema = z.object({
  parse: zVoiceBetParse,
  selectedLines: z.array(z.number().int().min(0).max(15)).max(16).optional(),
  parlay: z.boolean().optional(),
  /** Which of the selected lines are legs of the parlay (default: all of them). */
  parlayLegs: z.array(z.number().int().min(0).max(15)).max(16).optional(),
  /** The questions asked and answered while pricing; stored with the text as the bet's private context. */
  exchange: zVoiceExchange.optional(),
  parlayPicks: z.record(z.string().regex(/^\d{1,2}$/), z.number().int().min(0).max(11)).optional(),
  stakeType: z.enum(STAKE_TYPES as [StakeType, ...StakeType[]]).optional(),
  stakeAmount: z.number().positive("Stake must be positive").max(100000).optional(),
  stakeLabel: z.string().max(400).optional(),
  groupId: zId.nullable().optional(),
  settleMode: z.enum(["CREATOR", "VOTE"]).optional(),
  lineMode: z.enum(["OPEN", "APPROVAL"]).optional(),
  // Everything that was said or typed. No practical limit: the bound is the same safety cap the parse route uses.
  text: z.string().trim().max(VOICE_TEXT_MAX).optional(),
  title: z.string().trim().max(120).optional(),
});
