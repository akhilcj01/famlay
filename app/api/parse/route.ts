import { NextResponse } from "next/server";
import { parseBet, parseCatalogTemplate } from "@/lib/ai/parse";
import { templatePromptFor } from "@/lib/catalog-bet";
import { guardedJson, withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { parseRequestSchema, withAnswer } from "@/lib/validation";

export const runtime = "nodejs";
export const maxDuration = 90;

/**
 * POST { text, vig?, useAi?, answer?, template?, otherSide? } -> ParseResult (lib/ai/behavior.ts), discriminated on `behavior`:
 *   bet (200, markets each tagged with oddsSource) | clarify (200) | refuse (200) | error (503, retryable).
 * parseBet itself never returns error: an AI timeout/failure comes back as the rules parser's
 * "Model line" draft, which posts nothing until the user taps Send.
 * `answer` is the reply to a clarifying question; it is appended to the original text.
 * `template` (a catalog id) with its own prompt runs template mode: always a bet, never a clarify,
 * with the example people renamed to the user and `otherSide` (lib/catalog-bet.ts).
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
  // Catalog template (cold-start tile, "Try instead" chip): build it without ever asking a question.
  const prompt = g.data.template && !g.data.answer ? templatePromptFor(g.data.template, g.data.text, { me: g.user.username, friends }) : null;
  if (prompt) {
    const result = await parseCatalogTemplate(prompt, {
      me: g.user.username,
      friends,
      otherSide: g.data.otherSide,
      vig: g.data.vig,
      userId: g.user.id,
      useAi: g.data.useAi && aiEnabled(),
    });
    return NextResponse.json(result, { status: 200 });
  }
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
