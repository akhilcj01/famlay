import { PrismaClient } from "@prisma/client";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { planTick, plusLabel } from "@/lib/advisor/alert-plan";

/** Betting alerts (lib/advisor/alerts.ts): when they are due, who gets them, and once each. Feeds are mocked. */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
afterAll(() => db.$disconnect());

// Wednesday 2026-11-18, Eastern (UTC-5).
const et = (hhmm: string, day = "2026-11-18") => Date.parse(`${day}T${hhmm}:00-05:00`);
const g = (id: string, league: string, start: number, state: "pre" | "in" | "post", home = "NYK", away = "BOS") => ({
  id,
  league,
  state,
  start: new Date(start).toISOString(),
  detail: "",
  period: state === "in" ? 2 : 0,
  clock: "",
  home: { abbr: home, short: home, score: 0 },
  away: { abbr: away, short: away, score: 0 },
});

describe("when alerts are due", () => {
  const night = [g("1", "basketball/nba", et("19:00"), "pre"), g("2", "basketball/nba", et("22:00"), "pre", "LAL", "GSW")];

  it("picks two hours before the first game, 16:00 at the latest, for 35 minutes", () => {
    expect(planTick(et("15:55"), night).picks).toBe(false);
    expect(planTick(et("16:00"), night)).toMatchObject({ picks: true, day: "20261118", leaguesBefore: ["nba"] });
    expect(planTick(et("16:30"), night).picks).toBe(true);
    expect(planTick(et("16:40"), night).picks).toBe(false);
    // An early slate (football at 13:00): 11:00. A noon game: no earlier than 10:00.
    expect(new Date(planTick(et("09:00"), [g("3", "football/nfl", et("13:00"), "pre")]).picksAt!).toISOString()).toBe(new Date(et("11:00")).toISOString());
    expect(planTick(et("10:05"), [g("4", "football/nfl", et("11:00"), "pre")])).toMatchObject({ picks: true, leaguesBefore: ["nfl"] });
  });

  it("no picks with no games, or once every game has started", () => {
    expect(planTick(et("16:10"), [])).toMatchObject({ picks: false, outs: false, live: false, picksAt: null });
    expect(planTick(et("16:10"), [g("5", "basketball/nba", et("13:00"), "in")])).toMatchObject({ picks: false, live: true, leaguesLive: ["nba"] });
    // Tomorrow's game on the board does not make today a game day.
    expect(planTick(et("16:10"), [g("6", "basketball/nba", et("19:00", "2026-11-19"), "pre")]).picks).toBe(false);
  });

  it("checks for players ruled out twice an hour until the last game starts", () => {
    expect(planTick(et("16:40"), night).outs).toBe(true);
    expect(planTick(et("16:50"), night).outs).toBe(false);
    expect(planTick(et("19:05"), [{ ...night[0], state: "in" as const }, night[1]])).toMatchObject({ outs: true, live: true });
    expect(planTick(et("22:05"), [{ ...night[0], state: "post" as const }, { ...night[1], state: "in" as const }]).outs).toBe(false);
  });

  it("results after the morning grading; the hourly send from 09:00 to 01:00", () => {
    expect(planTick(et("09:10"), [])).toMatchObject({ results: true, hourly: true, yesterday: "20261117" });
    expect(planTick(et("09:50"), []).results).toBe(false);
    expect(planTick(et("00:05"), []).hourly).toBe(true);
    expect(planTick(et("01:05"), []).hourly).toBe(false);
    expect(planTick(et("03:00"), [])).toMatchObject({ picks: false, outs: false, live: false, results: false, hourly: false });
    expect(planTick(et("14:20"), []).hourly).toBe(false);
  });

  it("labels a strike the way a book writes it", () => {
    expect(plusLabel(24.5)).toBe("25+");
    expect(plusLabel(25)).toBe("26+");
  });
});

// ---- The jobs, against the test database with the feeds mocked ----

const games = { list: [] as ReturnType<typeof g>[] };
vi.mock("@/lib/sports/feed", () => ({ slate: async (path: string) => games.list.filter((x) => x.league === path), slateOn: async (path: string) => games.list.filter((x) => x.league === path) }));
const picks = { list: [] as Record<string, unknown>[] };
vi.mock("@/lib/advisor/prop-page", () => ({ propPicks: async (o: { league: string }) => ({ league: o.league, picks: picks.list.filter((p) => p.league === o.league), about: [], weighed: [] }) }));
const injuries = { list: [] as { id: string; name: string; status: string; note: string }[] };
vi.mock("@/lib/sports/roster-store", () => ({ injuriesOf: async () => injuries.list }));
const live = { list: [] as unknown[] };
vi.mock("@/lib/advisor/live", () => ({ liveGames: async () => live.list }));
vi.mock("@/lib/sports/sweep", () => ({ sweepGames: async () => ({ looked: 0, changed: 0, settled: 0, alerts: 0 }) }));

let n = 0;
async function person(o: { books?: boolean; ios?: boolean; standalone?: boolean; sub?: boolean; dob?: Date; demo?: boolean } = {}) {
  const name = `al${Date.now().toString(36)}${n++}`;
  const u = await db.user.create({ data: { username: name, usernameKey: name, email: `${name}@al.test`, booksAgeAt: o.books === false ? null : new Date(), dateOfBirth: o.dob ?? null, isDemo: o.demo ?? false } });
  if (o.sub !== false) await db.pushSubscription.create({ data: { userId: u.id, endpoint: `https://push.invalid/${name}`, p256dh: "p".repeat(20), auth: "a".repeat(10), ios: o.ios ?? false, standalone: o.standalone ?? false } });
  return u.id;
}
const features = { m: 0.55, hit: 6, of: 10, seasonHit: 12, seasonOf: 20, def: 0, mates: 0, sit: 0 };
const pick = (name: string, team: string, stat: string, line: number, chance: number, estimate: number, day = "20261118") => ({ name, playerId: `id-${name}`, team, opp: "BOS", league: "nba", stat, line, chance, estimate, day, features });
const mine = (ids: string[], type: string) => db.notification.findMany({ where: { userId: { in: ids }, type }, orderBy: { createdAt: "asc" } });

describe("the alert jobs", () => {
  beforeEach(() => {
    games.list = [];
    picks.list = [];
    injuries.list = [];
    live.list = [];
  });

  it("a pass with nothing due never opens the database", async () => {
    const { runAlerts } = await import("@/lib/advisor/alerts");
    const untouchable = new Proxy({}, { get: () => { throw new Error("database opened"); } }) as unknown as PrismaClient;
    const r = await runAlerts(untouchable, et("03:00"));
    expect(r.ran).toBe(false);
  });

  it("only people with sportsbook access and a device that takes a push", async () => {
    const { alertRecipients } = await import("@/lib/advisor/alerts");
    const ok = await person();
    const home = await person({ ios: true, standalone: true });
    const safari = await person({ ios: true, standalone: false });
    const noAge = await person({ books: false });
    const young = await person({ books: false, dob: new Date("2008-01-01") });
    const demo = await person({ demo: true });
    const noSub = await person({ sub: false });
    const got = new Set(await alertRecipients(db));
    expect([ok, home].every((u) => got.has(u))).toBe(true);
    expect([safari, noAge, young, demo, noSub].some((u) => got.has(u))).toBe(false);
  });

  it("tonight's picks once a day, a pick ruled out once, and the results the next morning", async () => {
    const { runAlerts } = await import("@/lib/advisor/alerts");
    const users = [await person(), await person()];
    games.list = [g("10", "basketball/nba", et("19:30"), "pre"), g("11", "basketball/nba", et("22:00"), "pre", "LAL", "GSW")];
    picks.list = [pick("Jalen Brunson", "NYK", "points", 24.5, 0.55, 0.62), pick("LeBron James", "LAL", "assists", 7.5, 0.5, 0.58), pick("Josh Hart", "NYK", "rebounds", 8.5, 0.6, 0.52)];

    const first = await runAlerts(db, et("16:05"));
    expect(first.tick.picks).toBe(true);
    expect(await runAlerts(db, et("16:20"))).toMatchObject({ picks: 0 });
    const sent = await mine(users, "picks_ready");
    expect(sent).toHaveLength(2);
    const data = JSON.parse(sent[0].data);
    // Only the lines Fam rates above the price.
    expect(data).toMatchObject({ title: "Tonight's 2 picks are in", link: "/props" });
    expect(data.body).toContain("Brunson 25+ points 62%");
    expect(data.body).toContain("James 8+ assists 58%");
    expect(data.body).not.toContain("Hart");
    // Written down for grading.
    expect(await db.propCall.count({ where: { source: "fam", day: "20261118", name: { in: ["Jalen Brunson", "LeBron James"] } } })).toBe(2);

    // Brunson ruled out before his game: one note each, not again on the next pass.
    injuries.list = [{ id: "id-Jalen Brunson", name: "Jalen Brunson", status: "Out", note: "Left ankle sprain." }];
    // Everyone who got the picks (other tests' people included) gets the note.
    const got = await db.notification.count({ where: { dedupeKey: { startsWith: "picks_ready:20261118:" } } });
    expect((await runAlerts(db, et("17:00"))).outs).toBe(got);
    expect(await mine(users, "pick_out")).toHaveLength(2);
    expect((await runAlerts(db, et("17:30"))).outs).toBe(0);
    const out = JSON.parse((await mine(users, "pick_out"))[0].data);
    expect(out.title).toBe("Brunson is out");
    expect(out.body).toContain("(Left ankle sprain)");
    // Questionable is not out.
    injuries.list = [{ id: "id-LeBron James", name: "LeBron James", status: "Questionable", note: "" }];
    expect((await runAlerts(db, et("18:00"))).outs).toBe(0);

    // Next morning: nothing graded yet, so it waits; graded, it goes once.
    games.list = [];
    expect((await runAlerts(db, et("09:05", "2026-11-19"))).results).toBe(0);
    await db.propCall.updateMany({ where: { source: "fam", day: "20261118", name: "Jalen Brunson" }, data: { status: "VOID" } });
    await db.propCall.updateMany({ where: { source: "fam", day: "20261118", name: "LeBron James" }, data: { status: "WON", actual: 11 } });
    expect((await runAlerts(db, et("09:20", "2026-11-19"))).results).toBe(got);
    expect((await runAlerts(db, et("09:35", "2026-11-19"))).results).toBe(0);
    const res = JSON.parse((await mine(users, "results_ready"))[0].data);
    expect(res).toMatchObject({ title: "Last night: 1 of 1 hit", body: "James 8+ assists hit (11).", link: "/props/record" });
  });

  it("live spots: only a clear one, one a game, two a night", async () => {
    const { runAlerts, bestSpot } = await import("@/lib/advisor/alerts");
    const u = await person();
    const spot = (name: string, fromHere: number, chance: number, games = 30) => ({ name, team: "NYK", stat: "rebounds", now: 4, finish: 7, line: { line: 5.5, chance, fromHere, games } });
    expect(bestSpot([spot("A", 0.6, 0.5)])).toBeNull(); // not far enough ahead of the price
    expect(bestSpot([spot("A", 0.8, 0.5, 10)])).toBeNull(); // too few games
    expect(bestSpot([spot("A", 0.7, 0.5), spot("B", 0.75, 0.45)])?.name).toBe("B");
    const game = (id: string) => ({ ...g(id, "basketball/nba", et("19:00"), "in"), id });
    games.list = [game("20")];
    live.list = [{ game: game("20"), spots: [spot("Josh Hart", 0.7, 0.45)] }, { game: game("21"), spots: [spot("Mikal Bridges", 0.72, 0.5)] }, { game: game("22"), spots: [spot("OG Anunoby", 0.75, 0.5)] }];
    await runAlerts(db, et("20:00"));
    await runAlerts(db, et("20:15"));
    const got = await mine([u], "live_spot");
    expect(got).toHaveLength(2);
    expect(JSON.parse(got[0].data).body).toBe("Josh Hart 6+ rebounds: has 4. From here he got there in 21 of 30 games (70%); live price 45%. A read, not a sure thing.");
  });
});
