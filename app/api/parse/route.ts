import { NextResponse } from "next/server";
import { parseBet } from "@/lib/ai/parse";
import { guardedJson, withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { parseRequestSchema, withAnswer } from "@/lib/validation";

export const runtime = "nodejs";
export const maxDuration = 90;

/**
 * POST { text, vig?, useAi?, answer? } -> ParseResult (lib/ai/behavior.ts), discriminated on `behavior`:
 *   bet (200, markets each tagged with oddsSource) | clarify (200) | refuse (200) | error (503, retryable).
 * parseBet itself never returns error: an AI timeout/failure comes back as the rules parser's
 * "Model line" draft, which posts nothing until the user taps Send.
 * `answer` is the reply to a clarifying question; it is appended to the original text.
 */
export const POST = withSafeRoute("POST /api/parse", async function post(req: Request) {
  const g = await guardedJson(req, parseRequestSchema);
  if (g.res) return g.res;
  const mates = await prisma.groupMember.findMany({
    where: { group: { members: { some: { userId: g.user.id } } }, userId: { not: g.user.id } },
    select: { user: { select: { username: true } } },
    take: 40,
  });
  const friends = [...new Set(mates.map((m) => m.user.username))];
  const result = await parseBet(withAnswer(g.data.text, g.data.answer), {
    me: g.user.username,
    friends,
    vig: g.data.vig,
    userId: g.user.id,
    useAi: g.data.useAi && aiEnabled(),
    clarified: Boolean(g.data.answer),
  });
  return NextResponse.json(result, { status: result.behavior === "error" ? 503 : 200 });
});
