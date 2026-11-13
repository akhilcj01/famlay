import { NextResponse } from "next/server";
import { parseBet } from "@/lib/ai/parse";
import { guardedJson } from "@/lib/api";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { parseRequestSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const maxDuration = 90;

/** POST { text, vig?, useAi? } -> ParsedBet. The "bet on anything" box. */
export async function POST(req: Request) {
  const g = await guardedJson(req, parseRequestSchema);
  if ("res" in g) return g.res;
  const mates = await prisma.groupMember.findMany({
    where: { group: { members: { some: { userId: g.user.id } } }, userId: { not: g.user.id } },
    select: { user: { select: { username: true } } },
    take: 40,
  });
  const friends = [...new Set(mates.map((m) => m.user.username))];
  const result = await parseBet(g.data.text, {
    me: g.user.username,
    friends,
    vig: g.data.vig,
    userId: g.user.id,
    useAi: g.data.useAi && aiEnabled(),
  });
  return NextResponse.json(result);
}
