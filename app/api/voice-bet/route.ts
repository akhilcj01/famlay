import { NextResponse } from "next/server";
import { guardedJson, withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { VOICE_USER_LIMIT_COPY, voiceGate } from "@/lib/voice/limits";
import { voiceBetPipeline } from "@/lib/voice/pipeline";
import { voiceBetRequestSchema, type VoiceBetParse, type VoiceTurn } from "@/lib/voice/types";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * POST { text, answer?, prior?, useAi? } -> VoiceBetParse (components/create/types.ts), status 200.
 *
 *   text    what was said or typed, as long as the user likes (the only bound is a 20000-character safety cap)
 *   answer  the reply to the one follow-up question the last parse asked
 *   prior   the parse on screen (possibly edited); with `answer` the reply is merged into it
 *   exchange  the conversation so far: [{ question, answer | null }] (null: skipped). The model gets all of
 *             it and may ask the next question (followUp with slot "context"), three per bet at most,
 *             never a repeat. A "context" question never blocks sending: behavior stays "create".
 *   useAi   false keeps it to the rules parser (default true)
 *
 * The rules parser (lib/voice/fallback.ts) always answers first, with the instant context estimate
 * (lib/voice/context.ts). When the user gave real context and a key is configured, the model
 * (OPENAI_MODEL, Responses API structured output, no web search, 22s budget, through
 * lib/ai/openai.ts) reads the whole description: sides and teams, in-game teams, a win chance with
 * its reason, extra lines. Its read is merged under the guarantees in lib/voice/refine.ts (a user-set
 * price or line and a stated record always win). No key, a timeout, a cap or a bad answer: the rules
 * parse and its estimate are returned. Suggested lines (lib/voice/suggest.ts) are added last, priced
 * from the main line. A refusal is a normal 200 with behavior "refuse".
 *
 * Errors are `{ error }`: 400 bad body, 401 not signed in, 403 cross-site, 429 over 20 per hour.
 * Over the global daily cap the route still answers, rules only.
 */
export const POST = withSafeRoute("POST /api/voice-bet", async function post(req: Request) {
  const g = await guardedJson(req, voiceBetRequestSchema);
  if (g.res) return g.res;
  const gate = await voiceGate("voice", g.user.id);
  if (gate === "user_limit") return NextResponse.json({ error: VOICE_USER_LIMIT_COPY }, { status: 429 });

  const { text, useAi } = g.data;
  const exchange = (g.data.exchange ?? []) as VoiceTurn[];
  const prior = g.data.prior as VoiceBetParse | undefined;
  // The reply being answered now: sent as `answer`, or the last one in the exchange.
  const answer = g.data.answer ?? ([...exchange].reverse().find((t) => t.answer?.trim())?.answer?.trim() || undefined);
  const me = g.user.username;
  const mates = await prisma.groupMember.findMany({
    where: { group: { members: { some: { userId: g.user.id } } }, userId: { not: g.user.id } },
    select: { user: { select: { username: true } } },
    take: 40,
  });
  const friends = [...new Set(mates.map((m) => m.user.username))];

  const out = await voiceBetPipeline({ text, answer, prior, exchange, me, friends, userId: g.user.id, model: useAi && gate === "ok" && aiEnabled(), noGame: g.data.noGame });
  return NextResponse.json(out, { status: 200, headers: { "cache-control": "no-store" } });
});
