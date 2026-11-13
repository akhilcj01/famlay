import { NextResponse } from "next/server";
import { generateLines } from "@/lib/odds";
import { research, researchEnabled } from "@/lib/odds/research";
import type { BetInput } from "@/lib/odds/types";

export const runtime = "nodejs";
export const maxDuration = 120;

const TEMPLATES = new Set(["VIDEO_GAME", "SHOOTING", "H2H", "CUSTOM"]);

/** POST { input: BetInput, vig?: number, useResearch?: boolean } -> OddsResult */
export async function POST(req: Request) {
  let body: { input?: BetInput; vig?: number; useResearch?: boolean };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  const input = body.input;
  if (!input || !TEMPLATES.has(input.template)) return NextResponse.json({ error: "Unknown template" }, { status: 400 });
  const vig = Math.min(0.1, Math.max(0, Number(body.vig) || 0));
  const r = body.useResearch !== false && researchEnabled() ? await research(input) : null;
  const result = generateLines(input, { vig, research: r });
  if (researchEnabled() && !r && input.template !== "H2H")
    result.why.push("AI research came back empty, so these are pure-math odds.");
  return NextResponse.json(result);
}
