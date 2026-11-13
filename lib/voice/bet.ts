/**
 * Voice draft -> the existing createBetAction payload (pure). The bet is an "ANY" template bet whose
 * markets are the draft's lines priced from one probability, so bet pages, share links, settle and
 * ledgers treat it like every other natural-language bet.
 */
import { DEFAULT_STAKE_TYPE, STAKES, type StakeType } from "../stakes";
import type { CreateBetPayload } from "../validation";
import { draftWhy, priceDraftLines } from "./odds";
import { gameType, type VoiceDraft } from "./types";

export type VoicePostOpts = {
  /** P(side 0): the slider's value. */
  p: number;
  /** p differs from the math (the user dragged the slider). */
  overridden: boolean;
  transcript: string;
  vig?: number;
  stakeType?: StakeType;
  stakeAmount?: number;
  groupId: string | null;
  settleMode?: "CREATOR" | "VOTE";
  lineMode?: "OPEN" | "APPROVAL";
};

export function voicePayload(d: VoiceDraft, o: VoicePostOpts): CreateBetPayload {
  const vig = o.vig ?? 0;
  const markets = priceDraftLines(d, o.p, vig).map((m) => ({ ...m, dist: undefined, line: m.line ?? null, oddsSource: (o.overridden ? "user" : d.source === "ai" ? "ai" : "math") as "user" | "ai" | "math" }));
  const people = [...new Set(d.sides.flatMap((s) => s.people))].slice(0, 12);
  const stakeType = o.stakeType ?? d.stake?.type ?? DEFAULT_STAKE_TYPE;
  const stakeAmount = o.stakeAmount ?? (d.stake && d.stake.type === stakeType ? d.stake.amount : STAKES[stakeType].defaultAmount);
  return {
    title: (d.title || `${d.sides[0].label} vs ${d.sides[1].label}`).slice(0, 120),
    input: { template: "ANY", prompt: (o.transcript.trim() || d.title).slice(0, 280), participants: people.map((p) => p.slice(0, 40)), category: gameType(d.gameType).category },
    markets,
    why: draftWhy(d, o.p, o.overridden),
    research: null,
    source: d.source === "ai" ? "ai" : "math",
    category: gameType(d.gameType).category,
    stakeType,
    stakeAmount,
    vig,
    groupId: o.groupId,
    settleMode: o.settleMode ?? "CREATOR",
    lineMode: o.lineMode ?? "APPROVAL",
  };
}
