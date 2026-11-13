import { NextResponse } from "next/server";
import { guardedJson, withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { refineVoiceBet } from "@/lib/voice/ai";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { VOICE_USER_LIMIT_COPY, voiceGate } from "@/lib/voice/limits";
import { shouldRefine } from "@/lib/voice/refine";
import { voiceBetRequestSchema, type VoiceBetParse } from "@/lib/voice/types";

export const runtime = "nodejs";
export const maxDuration = 30;

/**
 * POST { text, answer?, prior?, useAi? } -> VoiceBetParse (components/create/types.ts), status 200.
 *
 *   text    what was said or typed (3..1200 chars)
 *   answer  the reply to the one follow-up question the last parse asked
 *   prior   the parse on screen (possibly edited); with `answer` the reply is merged into it
 *   useAi   false keeps it to the rules parser (default true)
 *
 * The rules parser (lib/voice/fallback.ts) always answers first. When it leaves gaps and a key is
 * configured, the model (gpt-5-nano by default, Responses API structured output, no web search,
 * 12s budget, through lib/ai/openai.ts) may fill slots; every number is then re-priced by the
 * contract's math (lib/voice/price.ts). No key, a timeout, a cap or a bad answer: the rules parse
 * is returned as is. A refusal is a normal 200 with behavior "refuse".
 *
 * Errors are `{ error }`: 400 bad body, 401 not signed in, 403 cross-site, 429 over 20 per hour.
 * Over the global daily cap the route still answers, rules only.
 */
export const POST = withSafeRoute("POST /api/voice-bet", async function post(req: Request) {
  const g = await guardedJson(req, voiceBetRequestSchema);
  if (g.res) return g.res;
  const gate = await voiceGate("voice", g.user.id);
  if (gate === "user_limit") return NextResponse.json({ error: VOICE_USER_LIMIT_COPY }, { status: 429 });

  const { text, answer, useAi } = g.data;
  const prior = g.data.prior as VoiceBetParse | undefined;
  const me = g.user.username;
  const mates = await prisma.groupMember.findMany({
    where: { group: { members: { some: { userId: g.user.id } } }, userId: { not: g.user.id } },
    select: { user: { select: { username: true } } },
    take: 40,
  });
  const friends = [...new Set(mates.map((m) => m.user.username))];

  const rules = parseVoiceBet(text, { me, friends, answer, prior });
  let out = rules;
  if (useAi && gate === "ok" && aiEnabled() && shouldRefine(rules, answer ? `${text} ${answer}` : text)) {
    try {
      out = (await refineVoiceBet(text, rules, { me, friends, userId: g.user.id, answer })) ?? rules;
    } catch {
      // Any model failure at all: the rules parse stands. Nothing about the failure reaches the client.
      console.warn("[voice-bet] model pass failed; using the rules parse");
      out = rules;
    }
  }
  return NextResponse.json(out, { status: 200, headers: { "cache-control": "no-store" } });
});
