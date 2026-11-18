import "server-only";
import type { PrismaClient } from "@prisma/client";
import { booksAccess } from "@/lib/age";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { nameKey } from "@/lib/sports/box-read";
import { slate, slateOn } from "@/lib/sports/feed";
import type { Game } from "@/lib/sports/game";
import { sitChance } from "@/lib/sports/roster";
import { injuriesOf } from "@/lib/sports/roster-store";
import { sweepGames } from "@/lib/sports/sweep";
import { asCall, logCalls } from "./calls";
import { liveGames, type LiveSpot } from "./live";
import { propPicks } from "./prop-page";
import { statLabel, type StatKey } from "./props";
import { planTick, plusLabel, type Tick } from "./alert-plan";

/**
 * Betting alerts to the phone, made by the frequent scheduler (/api/cron/notifications):
 *
 *  - picks_ready: Fam's picks for tonight, once a day, two hours before the first game (16:00 ET at the latest).
 *  - pick_out: a player in those picks is listed out or doubtful before his game.
 *  - live_spot: in a game being played, a player well ahead of the live price from where he stands. One a game, two a night.
 *  - results_ready: the next morning, how many of the picks hit.
 *
 * Every alert is also an inbox row; the sender (lib/notify-send.ts) decides whether it buzzes. They go
 * only to people with sportsbook access who have turned on push on a device. Nothing is placed.
 *
 * The database is on a plan that sleeps when idle and has a monthly allowance of awake time, so each
 * pass first decides from the free public feeds alone whether there is anything to do
 * (lib/advisor/alert-plan.ts), and only then opens the database.
 */
export type AlertRun = { tick: Tick; ran: boolean; picks: number; outs: number; live: number; results: number; swept: boolean };

type Saved = { name: string; playerId: string; team: string; league: string; stat: string; line: number; chance: number; estimate: number; start: number | null };

const pct = (n: number) => `${Math.round(n * 100)}%`;
const label = (stat: string) => statLabel(stat as StatKey) ?? stat;
const short = (name: string) => name.split(" ").slice(1).join(" ") || name;
const picksKey = (day: string) => `alerts:picks:${day}`;

/** People who should get betting alerts: sportsbook access and a device that can take a push. */
export async function alertRecipients(db: PrismaClient, now = new Date()): Promise<string[]> {
  const subs = await db.pushSubscription.findMany({ select: { userId: true, ios: true, standalone: true, user: { select: { dateOfBirth: true, booksAgeAt: true, isDemo: true } } } });
  return [...new Set(subs.filter((s) => (!s.ios || s.standalone) && !s.user.isDemo && booksAccess(s.user, now) === "yes").map((s) => s.userId))];
}

/** Write inbox rows, once each (the dedupe key is unique). Returns how many were new. */
async function leave(db: PrismaClient, rows: { userId: string; type: string; dedupeKey: string; title: string; body: string; link: string }[]): Promise<number> {
  let n = 0;
  for (const r of rows) {
    const ok = await db.notification
      .create({ data: { userId: r.userId, type: r.type, dedupeKey: r.dedupeKey, data: JSON.stringify({ title: r.title, body: r.body, link: r.link }) } })
      .then(() => true, () => false);
    if (ok) n++;
  }
  return n;
}

/** Take a once-a-day job: true for the one pass that gets it. */
async function claim(db: PrismaClient, key: string, value = "[]"): Promise<boolean> {
  return db.modelState.create({ data: { key, value } }).then(() => true, () => false);
}

async function readSaved(db: PrismaClient, day: string): Promise<Saved[]> {
  const row = await db.modelState.findUnique({ where: { key: picksKey(day) } });
  try {
    return row ? (JSON.parse(row.value) as Saved[]) : [];
  } catch {
    return [];
  }
}

/** Who got the picks on a day: the ones a pick-out or results note is for. */
async function pickedFor(db: PrismaClient, day: string): Promise<string[]> {
  const rows = await db.notification.findMany({ where: { dedupeKey: { startsWith: `picks_ready:${day}:` } }, select: { userId: true } });
  return [...new Set(rows.map((r) => r.userId))];
}

const gameOf = (games: Game[], team: string) => games.find((g) => g.home.abbr === team || g.away.abbr === team) ?? null;

/** Tonight's picks: worked out once, written down for grading, sent to everyone opted in. */
export async function sendPicks(db: PrismaClient, tick: Tick, games: Game[], now: number): Promise<number> {
  if (!(await claim(db, picksKey(tick.day)))) return 0;
  const picks: Saved[] = [];
  for (const league of tick.leaguesBefore) {
    const r = await propPicks({ league, stat: null, count: 3, style: "balanced" }, now).catch(() => null);
    for (const p of r?.picks ?? []) {
      // Only lines Fam rates above the price, for a game today that has not started.
      const g = gameOf(games, p.team);
      if (p.day !== tick.day || p.estimate < p.chance || (g && g.state !== "pre")) continue;
      picks.push({ name: p.name, playerId: p.playerId, team: p.team, league, stat: p.stat, line: p.line, chance: p.chance, estimate: p.estimate, start: g ? Date.parse(g.start) : null });
    }
    if (r?.picks.length) await logCalls(db, r.picks.map((p) => asCall("fam", p)));
  }
  await db.modelState.update({ where: { key: picksKey(tick.day) }, data: { value: JSON.stringify(picks) } });
  if (!picks.length) return 0;
  const body = `Fam's chances: ${picks.map((p) => `${short(p.name)} ${plusLabel(p.line)} ${label(p.stat)} ${pct(p.estimate)}`).join(", ")}. Prices move, so check yours.`;
  const users = await alertRecipients(db, new Date(now));
  return leave(db, users.map((userId) => ({ userId, type: "picks_ready", dedupeKey: `picks_ready:${tick.day}:${userId}`, title: picks.length === 1 ? "Tonight's pick is in" : `Tonight's ${picks.length} picks are in`, body, link: "/props" })));
}

/** A player in tonight's picks now listed out or doubtful, before his game. */
export async function sendOuts(db: PrismaClient, tick: Tick, now: number): Promise<number> {
  const saved = (await readSaved(db, tick.day)).filter((p) => p.start == null || p.start > now);
  if (!saved.length) return 0;
  const users = await pickedFor(db, tick.day);
  if (!users.length) return 0;
  let n = 0;
  for (const league of [...new Set(saved.map((p) => p.league))]) {
    const report = await injuriesOf(league, now).catch(() => []);
    for (const p of saved.filter((x) => x.league === league)) {
      const i = report.find((x) => (x.id && x.id === p.playerId) || nameKey(x.name) === nameKey(p.name));
      if (!i || sitChance(i.status) < 0.75) continue;
      const why = i.note ? ` (${i.note.replace(/\.$/, "").slice(0, 60)})` : "";
      n += await leave(db, users.map((userId) => ({ userId, type: "pick_out", dedupeKey: `pick_out:${tick.day}:${nameKey(p.name)}:${userId}`, title: `${short(p.name)} is ${i.status.toLowerCase()}`, body: `${p.name} is listed ${i.status.toLowerCase()} for tonight${why}. His ${plusLabel(p.line)} ${label(p.stat)} pick is off; if you have it on a slip, see what your book does with it.`, link: "/props" })));
    }
  }
  return n;
}

/** The one spot in a game worth a buzz, if any: well ahead of the live price, over enough past games. */
export function bestSpot(spots: LiveSpot[]): LiveSpot | null {
  const ok = spots.filter((s) => s.line && s.line.games >= 15 && s.line.chance >= 0.15 && s.line.chance <= 0.85 && s.line.fromHere >= 0.55 && s.line.fromHere - s.line.chance >= 0.15);
  return ok.sort((a, b) => b.line!.fromHere - b.line!.chance - (a.line!.fromHere - a.line!.chance))[0] ?? null;
}

export const LIVE_PER_NIGHT = 2;

/** Live spots: one a game, two a night, to each person. */
export async function sendLive(db: PrismaClient, tick: Tick, now: number): Promise<number> {
  const list = await liveGames(tick.leaguesLive, now).catch(() => []);
  const found = list.flatMap(({ game, spots }) => {
    const s = bestSpot(spots);
    return s ? [{ game, s }] : [];
  });
  if (!found.length) return 0;
  const users = await alertRecipients(db, new Date(now));
  let n = 0;
  for (const userId of users) {
    let had = await db.notification.count({ where: { userId, type: "live_spot", createdAt: { gte: new Date(now - 12 * 3_600_000) } } });
    for (const { game, s } of found) {
      if (had >= LIVE_PER_NIGHT) break;
      const l = s.line!;
      const made = await leave(db, [
        {
          userId,
          type: "live_spot",
          dedupeKey: `live_spot:${game.id}:${userId}`,
          title: `Live: ${game.away.short} at ${game.home.short}`,
          body: `${s.name} ${plusLabel(l.line)} ${label(s.stat)}: has ${s.now}. From here he got there in ${Math.round(l.fromHere * l.games)} of ${l.games} games (${pct(l.fromHere)}); live price ${pct(l.chance)}. A read, not a sure thing.`,
          link: "/props",
        },
      ]);
      had += made;
      n += made;
    }
  }
  return n;
}

/** The morning after: how the picks did. */
export async function sendResults(db: PrismaClient, tick: Tick): Promise<number> {
  const day = tick.yesterday;
  const saved = await readSaved(db, day);
  if (!saved.length) return 0;
  const calls = await db.propCall.findMany({ where: { source: "fam", day, under: false }, select: { name: true, stat: true, line: true, status: true, actual: true } });
  const graded = saved.map((p) => ({ p, c: calls.find((c) => c.name === p.name && c.stat === p.stat && c.line === p.line) })).filter((x) => x.c && (x.c.status === "WON" || x.c.status === "LOST"));
  // Nothing graded yet (the box scores are late): try again on the next pass this morning.
  if (!graded.length) return 0;
  if (!(await claim(db, `alerts:results:${day}`))) return 0;
  const users = await pickedFor(db, day);
  const won = graded.filter((x) => x.c!.status === "WON").length;
  const each = graded.map(({ p, c }) => `${short(p.name)} ${plusLabel(p.line)} ${label(p.stat)} ${c!.status === "WON" ? "hit" : "missed"} (${c!.actual ?? "?"})`).join(", ");
  return leave(db, users.map((userId) => ({ userId, type: "results_ready", dedupeKey: `results_ready:${day}:${userId}`, title: `Last night: ${won} of ${graded.length} hit`, body: `${each}.`, link: "/props/record" })));
}

/**
 * One pass of the frequent scheduler. Reads the free scoreboards first; the database is opened only
 * when a job is due. Each job is wrapped so one failing never stops the rest.
 */
export async function runAlerts(db: PrismaClient, now = Date.now()): Promise<AlertRun> {
  // The feed's default board can still be last night's in the morning, so today's is asked for by date too.
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now)).replace(/-/g, "");
  const boards = await Promise.all(
    Object.values(BOX_LEAGUES).flatMap((c) => [slate(`${c.sport}/${c.path}`, now).catch(() => [] as Game[]), slateOn(`${c.sport}/${c.path}`, today, now).catch(() => [] as Game[])]),
  );
  const games = [...new Map(boards.flat().map((x) => [`${x.league}|${x.id}`, x])).values()];
  const tick = planTick(now, games);
  const out: AlertRun = { tick, ran: false, picks: 0, outs: 0, live: 0, results: 0, swept: false };
  if (!tick.picks && !tick.outs && !tick.live && !tick.results && !tick.hourly) return out;
  out.ran = true;
  const step = async (name: string, run: () => Promise<number>) => {
    try {
      return await run();
    } catch (e) {
      console.warn(`[alerts] ${name} failed:`, e instanceof Error ? e.message : e);
      return 0;
    }
  };
  if (tick.picks) out.picks = await step("picks", () => sendPicks(db, tick, games, now));
  if (tick.outs) out.outs = await step("outs", () => sendOuts(db, tick, now));
  if (tick.live) out.live = await step("live", () => sendLive(db, tick, now));
  if (tick.results) out.results = await step("results", () => sendResults(db, tick));
  // Price alerts and logged slips are checked on the hour (and whenever the database is awake anyway).
  out.swept = (await step("sweep", async () => ((await sweepGames(db, { budgetMs: 12_000 })), 1))) === 1;
  return out;
}
