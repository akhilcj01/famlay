import { NextResponse } from "next/server";
import { liveLine } from "@/lib/advisor/prop-page";
import { withSafeRoute } from "@/lib/api";
import { booksAccessOf, getCurrentUser } from "@/lib/auth";
import { rateLimit } from "@/lib/ratelimit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/props/live?path=basketball/nba&game=<id>&player=<id>: one player's numbers so far in a
 * game being played, with the period and clock. The props page asks every 15 seconds while a game
 * is on; the game itself is read from the scores feed at most once every 10 seconds however many
 * people are watching it.
 */
export const GET = withSafeRoute("GET /api/props/live", async function get(req: Request) {
  const q = new URL(req.url).searchParams;
  const path = q.get("path") ?? "";
  const game = q.get("game") ?? "";
  const player = q.get("player") ?? "";
  if (!/^[a-z]+\/[a-z]+$/.test(path) || !/^\d{1,12}$/.test(game) || !/^\d{1,12}$/.test(player)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const user = await getCurrentUser();
  if (!user || (await booksAccessOf(user.id)) !== "yes") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await rateLimit(`propslive:${user.id}`, 40, 60_000)).ok) return NextResponse.json({ error: "Slow down" }, { status: 429 });
  const line = await liveLine(path, game, player);
  return NextResponse.json({ line }, { headers: { "cache-control": "no-store" } });
});
