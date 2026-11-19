import type { PrismaClient } from "@prisma/client";
import { hitLine } from "../advisor/learn";
import { nameKey, statValue } from "./box-read";

/**
 * One player line decided from the stored box scores, by the same rules as Fam's record
 * (lib/advisor/calls.ts gradeCalls): over or under what he got; landing exactly on a whole-number
 * line is a push; not in a finished day's box scores (he sat) is a push, as a book voids it; still
 * no game five days on is a push. Anything else is still open.
 */
export type BoxLine = { league: string; day: string; name: string; stat: string; line: number; under: boolean };
export type BoxResult = { state: "won" | "lost" | "push" | "open"; actual: number | null };

const etDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)).replace(/-/g, "");
const dayStart = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6));

/** Decide from a stat already looked up. Pure. */
export function decideLine(p: Pick<BoxLine, "line" | "under">, actual: number | null, o: { dayDone: boolean; stale: boolean }): BoxResult {
  if (actual != null) return { state: actual === p.line ? "push" : hitLine(actual, p.line, p.under) ? "won" : "lost", actual };
  return { state: o.dayDone || o.stale ? "push" : "open", actual: null };
}

export async function boxResult(db: PrismaClient, p: BoxLine, now = Date.now()): Promise<BoxResult> {
  if (!/^\d{8}$/.test(p.day) || p.day >= etDay(now)) return { state: "open", actual: null };
  const from = new Date(dayStart(p.day) - 86_400_000);
  const to = new Date(dayStart(p.day) + 2 * 86_400_000);
  const rows = await db.playerGame.findMany({ where: { league: p.league, date: { gte: from, lte: to } }, select: { name: true, date: true, stats: true } });
  const want = nameKey(p.name);
  let actual: number | null = null;
  for (const r of rows) {
    if (etDay(r.date.getTime()) !== p.day || nameKey(r.name) !== want) continue;
    try {
      actual = statValue(p.league, JSON.parse(r.stats), p.stat);
    } catch {
      /* a row that cannot be read is skipped */
    }
    break;
  }
  const dayDone = actual == null && !!(await db.boxDay.findUnique({ where: { league_day: { league: p.league, day: p.day } }, select: { games: true } }).catch(() => null))?.games;
  return decideLine(p, actual, { dayDone, stale: p.day < etDay(now - 5 * 86_400_000) });
}
