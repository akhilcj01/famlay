/**
 * Fill the local store with past NBA seasons' box scores for the projection backtest. Same feed and
 * the same gentle pace as the app's own top-up (lib/sports/box-store.ts); days already stored are skipped.
 *   npx tsx --conditions=react-server scripts/model/load-history.mts 2026-04-13 2026-11-23
 */
import { PrismaClient } from "@prisma/client";
import { loadBoxScores } from "@/lib/sports/box-store";

const db = new PrismaClient();
const ends = process.argv.slice(2).map((d) => Date.parse(`${d}T12:00:00Z`));
for (const now of ends) {
  for (;;) {
    const r = await loadBoxScores(db, { league: "nba", now, budgetMs: 10 * 60_000, maxGames: 400 });
    console.log(new Date(now).toISOString().slice(0, 10), r);
    if (r.stopped !== "budget") break;
  }
}
await db.$disconnect();
