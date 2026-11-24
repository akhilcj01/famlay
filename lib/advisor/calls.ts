import "server-only";
import type { PrismaClient } from "@prisma/client";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { nameKey, statValue } from "@/lib/sports/box-read";
import { calibration, hitLine, learnDue, recordOf, tune, type Features, type LearnRun, type Sample, type SourceRecord, type Tuned } from "./learn";
import { gradeFamPicks } from "./fam-picks";
import { saveWeights, slateCandidates, slateContext, type Candidate } from "./prop-model";

/**
 * The app's written record of player lines (PropCall): written down before the game, graded from
 * the stored box scores the morning after, and used to refit the weights the app's own chance is
 * built with (lib/advisor/learn.ts). Nothing here reaches a sportsbook or places anything.
 */
export type NewCall = { source: string; league: string; day: string; name: string; team?: string; opp?: string; stat: string; line: number; under?: boolean; market?: number | null; estimate?: number | null; features?: Features | null };

const etDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)).replace(/-/g, "");
const keyOf = (c: { day: string; name: string; stat: string; line: number; under: boolean }) => `${c.day}|${c.name}|${c.stat}|${c.line}|${c.under}`;

/** Write lines down; one already written for the same source, day, player, stat and line is kept as it was. Never throws. */
export async function logCalls(db: PrismaClient, calls: NewCall[]): Promise<number> {
  if (!calls.length) return 0;
  try {
    let n = 0;
    const bySource = new Map<string, NewCall[]>();
    for (const c of calls) (bySource.get(c.source) ?? bySource.set(c.source, []).get(c.source)!).push(c);
    for (const [source, list] of bySource) {
      const days = [...new Set(list.map((c) => c.day))];
      const have = new Set((await db.propCall.findMany({ where: { source, day: { in: days } }, select: { day: true, name: true, stat: true, line: true, under: true } })).map(keyOf));
      const fresh = new Map<string, NewCall>();
      for (const c of list) {
        const k = keyOf({ ...c, under: !!c.under });
        if (!have.has(k)) fresh.set(k, c);
      }
      if (!fresh.size) continue;
      const data = [...fresh.values()].map((c) => ({ source, league: c.league, day: c.day, name: c.name.slice(0, 80), team: c.team ?? "", opp: c.opp ?? "", stat: c.stat, line: c.line, under: !!c.under, market: c.market ?? null, estimate: c.estimate ?? null, features: JSON.stringify(c.features ?? {}) }));
      for (let i = 0; i < data.length; i += 200) {
        const chunk = data.slice(i, i + 200);
        try {
          n += (await db.propCall.createMany({ data: chunk })).count;
        } catch {
          // Another job wrote some of these a moment ago: write the rest one at a time, skipping those.
          for (const row of chunk) n += await db.propCall.create({ data: row }).then(() => 1, () => 0);
        }
      }
    }
    return n;
  } catch (e) {
    console.warn("[calls] could not write lines down:", e instanceof Error ? e.message : e);
    return 0;
  }
}

export const asCall = (source: string, c: Candidate): NewCall => ({ source, league: c.league, day: c.day, name: c.name, team: c.team, opp: c.opp, stat: c.stat, line: c.line, market: c.chance, estimate: c.estimate, features: c.features });

/** The stats written down each day: every stat the exchange prices for the league. */
const SNAPSHOT_STATS: Record<string, string[]> = { nba: ["points", "rebounds", "assists", "threes", "pra", "steals", "blocks"], nfl: ["passYards", "rushYards", "recYards", "receptions"] };

/** Write down the whole priced board for the next games, the learning data. Safe to run again. */
export async function snapshotBoard(db: PrismaClient, now = Date.now()): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const league of Object.keys(BOX_LEAGUES)) {
    const ctx = await slateContext(league, now);
    const all = await slateCandidates(league, SNAPSHOT_STATS[league] ?? [], { now, range: [0.1, 0.92], ctx }).catch(() => [] as Candidate[]);
    out[league] = await logCalls(db, all.map((c) => asCall("board", c)));
  }
  return out;
}

/**
 * Grade open lines whose day is over, from the stored box scores: won or lost against what he got,
 * void when his team played and he did not (a book voids those too), or after five days with no game.
 */
export async function gradeCalls(db: PrismaClient, now = Date.now(), budgetMs = 25_000): Promise<{ graded: number; voided: number; left: boolean }> {
  const until = Date.now() + budgetMs;
  const out = { graded: 0, voided: 0, left: false };
  // A page at a time, oldest first, until none are left or the time is up: a busy day never leaves a backlog that grows.
  for (;;) {
    const page = await gradePage(db, now);
    out.graded += page.graded;
    out.voided += page.voided;
    if (!page.more) return out;
    if (Date.now() > until) return { ...out, left: true };
  }
}

async function gradePage(db: PrismaClient, now: number): Promise<{ graded: number; voided: number; more: boolean }> {
  const today = etDay(now);
  const PAGE = 3000;
  const open = await db.propCall.findMany({ where: { status: "OPEN", day: { lt: today } }, orderBy: [{ day: "asc" }, { id: "asc" }], take: PAGE });
  if (!open.length) return { graded: 0, voided: 0, more: false };
  let graded = 0;
  let voided = 0;
  let touched = 0;
  const leagues = [...new Set(open.map((c) => c.league))];
  for (const league of leagues) {
    const mine = open.filter((c) => c.league === league);
    const days = [...new Set(mine.map((c) => c.day))].sort();
    const from = new Date(Date.UTC(+days[0].slice(0, 4), +days[0].slice(4, 6) - 1, +days[0].slice(6)) - 86_400_000);
    const to = new Date(Date.UTC(+days.at(-1)!.slice(0, 4), +days.at(-1)!.slice(4, 6) - 1, +days.at(-1)!.slice(6)) + 2 * 86_400_000);
    const rows = await db.playerGame.findMany({ where: { league, date: { gte: from, lte: to } }, select: { name: true, team: true, date: true, stats: true } });
    const line = new Map<string, Record<string, number>>();
    const played = new Set<string>();
    for (const r of rows) {
      const d = etDay(r.date.getTime());
      played.add(`${r.team}|${d}`);
      try {
        line.set(`${nameKey(r.name)}|${d}`, JSON.parse(r.stats));
      } catch {
        /* a row that cannot be read is skipped */
      }
    }
    const stale = etDay(now - 5 * 86_400_000);
    // Written in batches, one transaction each, so a thousand lines a day is a handful of round trips.
    const updates: ReturnType<typeof db.propCall.update>[] = [];
    for (const c of mine) {
      const stats = line.get(`${nameKey(c.name)}|${c.day}`);
      const actual = stats ? statValue(league, stats, c.stat) : null;
      // A whole-number line he lands on exactly ("over 25", got 25) is a push: void, as a book grades it.
      if (actual != null && actual === c.line) {
        updates.push(db.propCall.update({ where: { id: c.id }, data: { status: "VOID", actual, settledAt: new Date(now) } }));
        voided++;
      } else if (actual != null) {
        updates.push(db.propCall.update({ where: { id: c.id }, data: { status: hitLine(actual, c.line, c.under) ? "WON" : "LOST", actual, settledAt: new Date(now) } }));
        graded++;
      } else if ((c.team && played.has(`${c.team}|${c.day}`)) || c.day < stale) {
        updates.push(db.propCall.update({ where: { id: c.id }, data: { status: "VOID", settledAt: new Date(now) } }));
        voided++;
      }
    }
    touched += updates.length;
    for (let i = 0; i < updates.length; i += 200) await db.$transaction(updates.slice(i, i + 200));
  }
  // Another page only when this one moved something: lines waiting on a game still to be stored stay for tomorrow.
  return { graded, voided, more: open.length === PAGE && touched > 0 };
}

const featuresOf = (raw: string): Features | null => {
  try {
    const f = JSON.parse(raw) as Partial<Features>;
    return typeof f.m === "number" && typeof f.hit === "number" && typeof f.of === "number" ? { m: f.m, hit: f.hit, of: f.of, seasonHit: f.seasonHit ?? 0, seasonOf: f.seasonOf ?? 0, def: f.def ?? 0, mates: f.mates ?? 0, sit: f.sit ?? 0 } : null;
  } catch {
    return null;
  }
};

/** Refit the weights to the last 90 days of graded board lines, and keep them. */
export async function retune(db: PrismaClient, now = Date.now()): Promise<Tuned> {
  const since = etDay(now - 90 * 86_400_000);
  const rows = await db.propCall.findMany({ where: { source: "board", status: { in: ["WON", "LOST"] }, day: { gte: since } }, select: { features: true, status: true, under: true }, orderBy: { day: "desc" }, take: 60_000 });
  const samples: Sample[] = rows.flatMap((r) => {
    const f = featuresOf(r.features);
    return f ? [{ f, won: r.status === "WON", under: r.under }] : [];
  });
  const t = tune(samples, undefined, new Date(now));
  await saveWeights(t);
  return t;
}

/** The morning job: grade yesterday, refit, and write down today's board. */
export async function learnNow(db: PrismaClient, now = Date.now()) {
  const step = async <T,>(name: string, run: () => Promise<T>): Promise<T | { failed: string }> => {
    try {
      return await run();
    } catch (e) {
      console.warn(`[learn] ${name} failed:`, e instanceof Error ? e.message : e);
      return { failed: name };
    }
  };
  const grade = await step("grade", () => gradeCalls(db, now));
  const tuned = await step("retune", async () => {
    const t = await retune(db, now);
    return { n: t.n, weights: t.weights, loss: t.loss, marketLoss: t.marketLoss };
  });
  const logged = await step("snapshot", () => snapshotBoard(db, now));
  // Each user's own Fam picks (lib/advisor/fam-picks.ts), from the same box scores. Fam's record above is untouched by it.
  const users = await step("user picks", () => gradeFamPicks(db, now, 10_000));
  const failed = [grade, tuned, logged, users].flatMap((r) => (r && typeof r === "object" && "failed" in r && typeof r.failed === "string" ? [r.failed] : []));
  const run: LearnRun = {
    at: new Date().toISOString(),
    day: etDay(now),
    ok: failed.length === 0,
    failed,
    graded: "graded" in grade ? grade.graded : 0,
    tunedOn: "n" in tuned ? tuned.n : null,
    logged: "failed" in logged ? 0 : Object.values(logged as Record<string, number>).reduce((a, b) => a + b, 0),
    tried: new Date().toISOString(),
  };
  await saveLearnRun(db, run);
  return { grade, tuned, logged, users, run };
}

const LEARN_KEY = "learn:last";
/** What the last morning job did (lib/advisor/learn.ts LearnRun), or null before the first. Never throws. */
export async function lastLearnRun(db: PrismaClient): Promise<LearnRun | null> {
  try {
    const row = await db.modelState.findUnique({ where: { key: LEARN_KEY } });
    return row ? (JSON.parse(row.value) as LearnRun) : null;
  } catch {
    return null;
  }
}
async function saveLearnRun(db: PrismaClient, run: LearnRun): Promise<void> {
  const value = JSON.stringify(run);
  await db.modelState.upsert({ where: { key: LEARN_KEY }, create: { key: LEARN_KEY, value }, update: { value } }).catch((e) => console.warn("[learn] could not save the run:", e instanceof Error ? e.message : e));
}

/**
 * Called by the frequent pass while the database is awake: catches up a morning job that did not run
 * or did not finish cleanly (the daily cron is the only other trigger, with no retry of its own), and
 * once each evening writes down board lines posted since the morning so there is more to learn from.
 */
export async function learnIfDue(db: PrismaClient, now = Date.now()): Promise<"learn" | "topUp" | null> {
  const last = await lastLearnRun(db);
  const due = learnDue(last, now, etDay(now));
  if (!due) return null;
  // Written first, so overlapping passes and a run that dies part way are not retried for an hour.
  await saveLearnRun(db, { ...(last ?? { at: new Date(0).toISOString(), day: "", ok: false, failed: [], graded: 0, tunedOn: null, logged: 0 }), tried: new Date(now).toISOString() });
  if (due === "learn") {
    await learnNow(db, now);
    return due;
  }
  const logged = await snapshotBoard(db, now).catch((e) => (console.warn("[learn] top-up failed:", e instanceof Error ? e.message : e), null));
  if (logged && last) await saveLearnRun(db, { ...last, logged: last.logged + Object.values(logged).reduce((a, b) => a + b, 0), topUp: true, tried: new Date(now).toISOString() });
  return due;
}

export type Report = { fam: SourceRecord; board: SourceRecord; /** The price gaps Fam pointed at (lib/advisor/edges.ts), graded the same way. */ edge: SourceRecord; /** When Fam said 60 to 70%, how often did it happen; and the same for the market. */ buckets: ReturnType<typeof calibration>; marketBuckets: ReturnType<typeof calibration>; recent: { name: string; stat: string; line: number; status: string; actual: number | null; day: string; estimate: number | null; under: boolean }[];
  /** Picks and price gaps whose games have not been graded yet, soonest first: what the "waiting" counts are. */
  waiting: Waiting[];
  edgeWaiting: Waiting[];
};
export type Waiting = { name: string; stat: string; line: number; under: boolean; day: string; estimate: number | null; market: number | null };

/** How Fam's lines have done: its picks, the whole board, and whether its chances match what happened. */
let reported: { at: number; report: Report } | null = null;
export async function propReport(db: PrismaClient): Promise<Report> {
  // The record changes once a morning (and when Fam picks), so ten minutes stale is fine and spares the database.
  if (reported && Date.now() - reported.at < 10 * 60_000) return reported.report;
  const report = await readReport(db);
  reported = { at: Date.now(), report };
  return report;
}

async function readReport(db: PrismaClient): Promise<Report> {
  const [fam, board, edge] = await Promise.all([
    db.propCall.findMany({ where: { source: "fam" }, orderBy: { day: "desc" }, take: 2000, select: { name: true, stat: true, line: true, status: true, actual: true, day: true, estimate: true, market: true, under: true } }).catch(() => []),
    db.propCall.findMany({ where: { source: "board", status: { in: ["WON", "LOST"] } }, orderBy: { day: "desc" }, take: 20_000, select: { status: true, estimate: true, market: true, under: true } }).catch(() => []),
    db.propCall.findMany({ where: { source: "edge" }, orderBy: { day: "desc" }, take: 5000, select: { name: true, stat: true, line: true, day: true, estimate: true, status: true, market: true, under: true } }).catch(() => []),
  ]);
  const graded = board.filter((r) => r.estimate != null && r.market != null).map((r) => ({ won: r.status === "WON", p: r.under ? 1 - r.estimate! : r.estimate!, m: r.under ? 1 - r.market! : r.market! }));
  return {
    fam: recordOf(fam),
    board: recordOf(board.map((r) => ({ ...r, status: r.status }))),
    edge: recordOf(edge),
    buckets: calibration(graded.map((g) => ({ p: g.p, won: g.won }))),
    marketBuckets: calibration(graded.map((g) => ({ p: g.m, won: g.won }))),
    recent: fam.filter((r) => r.status !== "OPEN").slice(0, 12),
    waiting: waitingOf(fam),
    edgeWaiting: waitingOf(edge),
  };
}

const waitingOf = (rows: (Waiting & { status: string })[]) =>
  rows
    .filter((r) => r.status === "OPEN")
    .map(({ name, stat, line, under, day, estimate, market }) => ({ name, stat, line, under, day, estimate, market }))
    .sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name))
    .slice(0, 60);

/** One tracked person's record and recent lines. */
export async function tipsterReport(db: PrismaClient, tipsterId: string) {
  const rows = await db.propCall.findMany({ where: { source: `tip:${tipsterId}` }, orderBy: [{ day: "desc" }, { createdAt: "desc" }], take: 500 });
  return { record: recordOf(rows), rows: rows.slice(0, 20) };
}
