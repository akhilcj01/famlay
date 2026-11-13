import { NextResponse } from "next/server";
import { research } from "@/lib/ai/research";
import { guardedJson, withSafeRoute } from "@/lib/api";
import { aiEnabled } from "@/lib/env";
import { generateLines } from "@/lib/odds";
import type { BetInput } from "@/lib/odds/types";
import { oddsRequestSchema } from "@/lib/validation";

export const runtime = "nodejs";
export const maxDuration = 90;

/** POST { input: BetInput, vig?, useResearch? } -> OddsResult (markets tagged with oddsSource). Template quick-starts use this. */
export const POST = withSafeRoute("POST /api/odds", async function post(req: Request) {
  const g = await guardedJson(req, oddsRequestSchema);
  if (g.res) return g.res;
  const input = g.data.input as BetInput;
  if (input.template === "ANY") return NextResponse.json({ error: "Use /api/parse for free-text bets" }, { status: 400 });
  const r = g.data.useResearch && aiEnabled() ? await research(input, g.user.id) : null;
  const result = generateLines(input, { vig: g.data.vig, research: r });
  if (g.data.useResearch && aiEnabled() && !r && input.template !== "H2H") result.why.push("AI research wasn't available, so these are pure-math odds.");
  // research+math: the AI informed the inputs; otherwise the engine alone priced it.
  const oddsSource = result.source === "math" ? "math" : "ai";
  return NextResponse.json({ ...result, markets: result.markets.map((m) => ({ ...m, oddsSource })) });
});
