import { NextResponse } from "next/server";
import { precheckRefusal } from "@/lib/ai/behavior";
import { guardedJson, withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { backfillLines, voiceDraftAi, voiceDraftRules, withAnswers } from "@/lib/voice/ai";
import { voiceBetRequestSchema, type VoiceDraft } from "@/lib/voice/types";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * POST { text, answers?, draft?, useAi? } -> { draft: VoiceDraft } | { refuse: { reason, tryInstead? } }
 *
 * The spoken (or typed) bet as a structured draft: sides, record, conditions, lines, stake and at most
 * three follow-up questions. gpt-5-nano first (no web search, ~12s budget, cached, per-user daily
 * cap); with no key, a timeout, the cap or a bad answer, the rule-based parser (lib/voice/fallback.ts)
 * answers instead, tagged source "rules". With `draft` the text is an addition merged into it.
 * Odds are not computed here: the client prices the draft (lib/voice/odds.ts) so the slider is live.
 */
export const POST = withSafeRoute("POST /api/voice-bet", async function post(req: Request) {
  const g = await guardedJson(req, voiceBetRequestSchema);
  if (g.res) return g.res;
  const { text, answers, draft, useAi } = g.data;
  const me = g.user.username;
  const mates = await prisma.groupMember.findMany({
    where: { group: { members: { some: { userId: g.user.id } } }, userId: { not: g.user.id } },
    select: { user: { select: { username: true } } },
    take: 40,
  });
  const friends = [...new Set(mates.map((m) => m.user.username))];

  const refused = precheckRefusal(text.slice(0, 600), { me, friends });
  if (refused) return NextResponse.json({ refuse: { reason: refused.reason, tryInstead: refused.tryInstead } }, { status: 200 });

  const cur = draft as VoiceDraft | undefined;
  let out: VoiceDraft | null = null;
  if (useAi && aiEnabled()) {
    const ai = await voiceDraftAi(text, { me, friends, userId: g.user.id, answers, draft: cur });
    if (ai) out = cur ? ai : backfillLines(ai, withAnswers(text, answers), { me });
  }
  out ??= voiceDraftRules(cur ? text : withAnswers(text, answers), { me, friends, answers, draft: cur });
  return NextResponse.json({ draft: out }, { status: 200, headers: { "cache-control": "no-store" } });
});
