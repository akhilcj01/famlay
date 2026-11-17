"use server";

import { track } from "@/lib/analytics";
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
import { createBetSchema, firstError } from "@/lib/validation";
import { voiceBetToCreatePayload } from "@/lib/voice/bet";
import { voiceBetActionSchema } from "@/lib/voice/action-schema";
import { VOICE_TEXT_MAX, exchangeText, type VoiceBetParse } from "@/lib/voice/types";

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
 *     parlayLegs?,      // which selected lines are parlay legs (default: all selected)
 *     exchange?,        // the questions asked and the replies; stored with `text` as the bet's context
 *     stakeType?,       // "POINTS" | "MONEY" | "MEALS" | "CENTS" | "CUSTOM"; default from parse.stake
 *     stakeAmount?,
 *     stakeLabel?,      // CUSTOM only: what the loser owes ("wash the car"); default from parse.stake.label
 *     groupId?,         // null: no group, share by link
 *     settleMode?,      // "CREATOR" (default) | "VOTE"
 *     lineMode?,        // "APPROVAL" (default) | "OPEN"
 *     text?,            // everything that was said; its first 280 characters are the bet's prompt, all of it is kept as private context
 *     title?,
 *   }) -> { slug } on success, { error, ref? } otherwise
 *
 * The chance on each line side in `parse` is the probability the bet is posted with (clamped to
 * what the bet schema allows); the server derives the American odds. The bet page then lives at
 * /b/{slug} and its invite link comes from the existing share bar, exactly like any other bet.
 */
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
    const refused = precheckRefusal(shown, { me: user.username });
    if (parse.behavior === "refuse" || refused) throw new BetError(refused?.reason ?? (parse.reasoning || "We can't make that bet."));

    const built = voiceBetToCreatePayload(parse, {
      selected: d.selectedLines,
      parlay: d.parlay,
      parlayLegs: d.parlayLegs,
      parlayPicks: d.parlayPicks ? Object.fromEntries(Object.entries(d.parlayPicks).map(([k, v]) => [Number(k), v])) : undefined,
      transcript: d.text,
      title: d.title,
      groupId: d.groupId ?? null,
      stakeType: d.stakeType,
      stakeAmount: d.stakeAmount,
      stakeLabel: d.stakeLabel,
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
      // A bet on a real game keeps following it (validated again in createBet).
      gameRef: parse.event?.ref ?? null,
      // The whole description, kept privately on the bet for later re-pricing (the prompt is only its first 280 characters).
      context: [d.text?.trim(), exchangeText(d.exchange)].filter(Boolean).join("\n\n").slice(0, VOICE_TEXT_MAX) || null,
    });
    if (bet.groupId) {
      // invited_to_bet, as in createBetAction: group members only; a copied link never pings.
      const members = await prisma.groupMember.findMany({ where: { groupId: bet.groupId }, select: { userId: true } });
      await recordNotices(prisma, selectInvitedToBet({ bet, creatorName: user.username, invitees: members.map((m) => m.userId), pickedUserIds: [] })).catch(() => 0);
    }
    revalidatePath("/");
    await track("bet_created", user.id, {
      source: "voice",
      stake_type: bet.stakeType,
      markets: p.markets.length,
      has_group: Boolean(bet.groupId),
      settle_mode: bet.settleMode,
      chance_source: d.parse.chanceSource,
      parlay: Boolean(d.parlay),
    });
    return { slug: bet.slug };
  } catch (e) {
    if (e instanceof BetError || e instanceof RateLimitError || e instanceof CsrfError) return { error: e.message };
    if (e instanceof z.ZodError) return { error: firstError(e) };
    return safeActionError(e, "createVoiceBetAction");
  }
}
