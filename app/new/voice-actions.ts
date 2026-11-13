"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { precheckRefusal } from "@/lib/ai/behavior";
import { safeActionError } from "@/lib/api";
import { getCurrentUser } from "@/lib/auth";
import { BetError, createBet } from "@/lib/bets";
import { prisma } from "@/lib/db";
import { recordNotices, selectInvitedToBet } from "@/lib/notify";
import type { BetInput, Market } from "@/lib/odds/types";
import { RateLimitError, enforce } from "@/lib/ratelimit";
import { CsrfError, assertSameOrigin } from "@/lib/security";
import { STAKE_TYPES, type StakeType } from "@/lib/stakes";
import { createBetSchema, firstError, zId } from "@/lib/validation";
import { voiceBetToCreatePayload } from "@/lib/voice/bet";
import { zVoiceBetParse, type VoiceBetParse } from "@/lib/voice/types";

/**
 * Post a voice-built bet. Same rules as createBetAction in app/actions.ts (same-origin, signed in,
 * "write" rate limit, createBetSchema, createBet, group notices) with one difference: it takes the
 * create card's state as is and does the mapping to markets on the server.
 *
 *   createVoiceBetAction({
 *     parse,            // the VoiceBetParse on screen, edits and slider included
 *     selectedLines?,   // indices into parse.lines; default: every line with 2+ sides
 *     parlay?,          // add the combined "Parlay" market (product of the selected legs)
 *     parlayPicks?,     // line index -> side index backed in the parlay (default 0)
 *     stakeType?,       // "POINTS" | "MONEY" | "MEALS" | "CENTS"; default from parse.stake
 *     stakeAmount?,
 *     groupId?,         // null: no group, share by link
 *     settleMode?,      // "CREATOR" (default) | "VOTE"
 *     lineMode?,        // "APPROVAL" (default) | "OPEN"
 *     text?,            // what was said; stored as the bet's prompt
 *     title?,
 *   }) -> { slug } on success, { error, ref? } otherwise
 *
 * The chance on each line side in `parse` is the probability the bet is posted with (clamped to
 * what the bet schema allows); the server derives the American odds. The bet page then lives at
 * /b/{slug} and its invite link comes from the existing share bar, exactly like any other bet.
 */
const voiceBetActionSchema = z.object({
  parse: zVoiceBetParse,
  selectedLines: z.array(z.number().int().min(0).max(11)).max(12).optional(),
  parlay: z.boolean().optional(),
  parlayPicks: z.record(z.string().regex(/^\d{1,2}$/), z.number().int().min(0).max(11)).optional(),
  stakeType: z.enum(STAKE_TYPES as [StakeType, ...StakeType[]]).optional(),
  stakeAmount: z.number().positive("Stake must be positive").max(100000).optional(),
  groupId: zId.nullable().optional(),
  settleMode: z.enum(["CREATOR", "VOTE"]).optional(),
  lineMode: z.enum(["OPEN", "APPROVAL"]).optional(),
  text: z.string().trim().max(1200).optional(),
  title: z.string().trim().max(120).optional(),
});
export type VoiceBetActionInput = z.input<typeof voiceBetActionSchema>;

export async function createVoiceBetAction(input: VoiceBetActionInput): Promise<{ slug?: string; error?: string; ref?: string }> {
  try {
    await assertSameOrigin();
    const user = await getCurrentUser();
    if (!user) throw new BetError("Sign in first");
    await enforce("write", user.id);
    const d = voiceBetActionSchema.parse(input);
    const parse = d.parse as VoiceBetParse;

    // The parse comes back from the browser: the refusal rules run again on what will be stored.
    const shown = [d.text ?? "", d.title ?? "", ...parse.lines.map((l) => l.label)].join(". ");
    const refused = precheckRefusal(shown.slice(0, 1500), { me: user.username });
    if (parse.behavior === "refuse" || refused) throw new BetError(refused?.reason ?? (parse.reasoning || "We can't make that bet."));

    const built = voiceBetToCreatePayload(parse, {
      selected: d.selectedLines,
      parlay: d.parlay,
      parlayPicks: d.parlayPicks ? Object.fromEntries(Object.entries(d.parlayPicks).map(([k, v]) => [Number(k), v])) : undefined,
      transcript: d.text,
      title: d.title,
      groupId: d.groupId ?? null,
      stakeType: d.stakeType,
      stakeAmount: d.stakeAmount,
      settleMode: d.settleMode,
      lineMode: d.lineMode,
    });
    if (!built.ok) throw new BetError(built.error);

    const p = createBetSchema.parse(built.payload);
    const bet = await createBet(prisma, {
      ...p,
      input: p.input as BetInput,
      markets: p.markets.map((m) => ({ ...m, line: m.line ?? undefined, outcomes: m.outcomes.map((o) => ({ ...o, odds: o.odds ?? 0 })) })) as Market[],
      research: null,
      creatorId: user.id,
    });
    if (bet.groupId) {
      // invited_to_bet, as in createBetAction: group members only; a copied link never pings.
      const members = await prisma.groupMember.findMany({ where: { groupId: bet.groupId }, select: { userId: true } });
      await recordNotices(prisma, selectInvitedToBet({ bet, creatorName: user.username, invitees: members.map((m) => m.userId), pickedUserIds: [] })).catch(() => 0);
    }
    revalidatePath("/");
    return { slug: bet.slug };
  } catch (e) {
    if (e instanceof BetError || e instanceof RateLimitError || e instanceof CsrfError) return { error: e.message };
    if (e instanceof z.ZodError) return { error: firstError(e) };
    return safeActionError(e, "createVoiceBetAction");
  }
}
