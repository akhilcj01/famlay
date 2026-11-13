import { NextResponse } from "next/server";
import { withSafeRoute } from "@/lib/api";
import { phraseSuggestions } from "@/lib/ai/phrase";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { loadSuggestions } from "@/lib/personalize";
import { RateLimitError, enforce } from "@/lib/ratelimit";

export const runtime = "nodejs";

/** GET -> { suggestions } phrased by the cheap model (cached per user per day) when AI is on. */
export const GET = withSafeRoute("GET /api/suggestions", async function get() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  try {
    await enforce("lines", user.id);
  } catch (e) {
    if (e instanceof RateLimitError) return NextResponse.json({ error: e.message }, { status: 429 });
    throw e;
  }
  const { suggestions } = await loadSuggestions(prisma, user);
  const phrased = aiEnabled() ? await phraseSuggestions(suggestions, user.id) : suggestions;
  return NextResponse.json({ suggestions: phrased }, { headers: { "cache-control": "private, max-age=300" } });
});
