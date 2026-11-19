import "server-only";
import type { PrismaClient } from "@prisma/client";
import { participantsOf } from "../bets";
import { checkAlerts } from "../books/alerts";
import { checkSlips } from "../books/slips";
import { gradeFamPicks } from "../advisor/fam-picks";
import { settlePredictions } from "../advisor/record";
import { syncBetGame, type GameSync } from "./sync";

/**
 * Keeping bets on real games up to date when nobody has the bet open, and telling the people in a
 * bet when something big happened: the line swung, or the game ended and the bet settled.
 *
 * A sweep is one pass over the open bets that follow a game, oldest-looked-at first, inside a time
 * budget. It is started by a scheduler (app/api/cron/games) and, since free hosting only schedules
 * once a day, by anyone using the app (components/GameSweep.tsx), throttled to one sweep at a time.
 * The feeds are cached, so many bets on one game cost one read.
 */
/** A move of the main line this big is worth a note in the inbox. */
export const SWING = 0.15;
const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}.`);

type Snapshot = { status: string; slug: string; title: string; side: string | null; prob: number | null; people: string[] };

async function snapshot(db: PrismaClient, betId: string): Promise<Snapshot | null> {
  const bet = await db.bet.findUnique({
    where: { id: betId },
    select: { status: true, slug: true, title: true, creatorId: true, markets: { where: { status: "ACTIVE" }, orderBy: { sort: "asc" }, select: { line: true, kind: true, outcomes: { orderBy: { sort: "asc" }, select: { label: true, prob: true } }, picks: { select: { userId: true } } } } },
  });
  if (!bet) return null;
  const main = bet.markets.find((m) => m.line == null && (m.kind === "moneyline" || m.kind === "winner"));
  return { status: bet.status, slug: bet.slug, title: bet.title, side: main?.outcomes[0]?.label ?? null, prob: main?.outcomes[0]?.prob ?? null, people: participantsOf(bet) };
}

/** What to tell the people in a bet about the change from `before` to `after`, or null for nothing. */
export function gameNote(before: Snapshot, after: Snapshot, hour: string): { key: string; title: string; body: string } | null {
  if (before.status === "OPEN" && after.status === "SETTLED") return { key: "settled", title: "Bet settled", body: clip(`The game ended and “${after.title}” settled itself.`, 110) };
  if (after.status !== "OPEN" || before.prob == null || after.prob == null || !after.side) return null;
  if (Math.abs(after.prob - before.prob) < SWING) return null;
  return { key: `swing:${hour}`, title: "The line moved", body: clip(`${after.side} went from ${pct(before.prob)} to ${pct(after.prob)} on “${after.title}”.`, 110) };
}

/**
 * Bring one bet up to date and leave a note for the people in it when it swung or settled. At most
 * one swing note per bet per person per hour; the settle note once. Inbox only, never a push.
 */
export async function syncAndNotify(db: PrismaClient, betId: string, at = new Date()): Promise<GameSync> {
  const before = await snapshot(db, betId);
  const r = await syncBetGame(db, betId);
  if (!r.changed || !before) return r;
  try {
    const after = await snapshot(db, betId);
    const note = after ? gameNote(before, after, at.toISOString().slice(0, 13)) : null;
    if (after && note) {
      for (const userId of after.people) {
        const dedupeKey = `game_update:${userId}:${betId}:${note.key}`;
        if (await db.notification.findUnique({ where: { dedupeKey }, select: { id: true } })) continue;
        await db.notification.create({ data: { userId, type: "game_update", dedupeKey, data: JSON.stringify({ title: note.title, body: note.body, link: `/b/${after.slug}`, question: after.title }) } }).catch(() => undefined);
      }
    }
  } catch (e) {
    console.warn("[game-sweep] note failed:", e instanceof Error ? e.message : e);
  }
  return r;
}

export type Sweep = { looked: number; changed: number; settled: number; alerts: number };

/** One pass over the open bets that follow a game. Stops at `limit` bets or `budgetMs`, whichever comes first. */
export async function sweepGames(db: PrismaClient, opts: { limit?: number; budgetMs?: number } = {}): Promise<Sweep> {
  const started = Date.now();
  const limit = opts.limit ?? 40;
  const where = { status: "OPEN", gameRef: { not: null } };
  // More open game bets than one pass covers: take a different slice each minute so none is starved.
  const total = await db.bet.count({ where });
  const pages = Math.max(1, Math.ceil(total / limit));
  const bets = await db.bet.findMany({ where, orderBy: { createdAt: "asc" }, skip: (Math.floor(started / 60_000) % pages) * limit, take: limit, select: { id: true } });
  const out: Sweep = { looked: 0, changed: 0, settled: 0, alerts: 0 };
  for (const b of bets) {
    if (Date.now() - started > (opts.budgetMs ?? 8_000)) break;
    const r = await syncAndNotify(db, b.id);
    out.looked++;
    if (r.changed) out.changed++;
    if (r.changed && r.state === "post") out.settled++;
  }
  // Price alerts ride along: checked against prices already in hand, so they cost nothing.
  if (Date.now() - started <= (opts.budgetMs ?? 8_000)) out.alerts = await checkAlerts(db);
  // So do logged slips: what each is worth now, and a note when one is up, won or lost.
  if (Date.now() - started <= (opts.budgetMs ?? 8_000)) out.alerts += await checkSlips(db);
  // And the advisor's own calls are marked right or wrong, which is how its record is kept.
  if (Date.now() - started <= (opts.budgetMs ?? 8_000)) await settlePredictions(db);
  // Each user's own Fam picks, placed or passed on, graded the same way.
  const left = (opts.budgetMs ?? 8_000) - (Date.now() - started);
  if (left > 500) await gradeFamPicks(db, Date.now(), left);
  return out;
}
