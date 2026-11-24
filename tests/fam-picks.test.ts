import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ReasonedLeg } from "@/lib/advisor/build-parlay";
import { backAt, famKey, readPrice, type FamBet } from "@/lib/advisor/fam-bet";
import { gradeFamPicks, placeFamPicks, recordShown, tally, userFamRecord, userRecordOf, type PickRow } from "@/lib/advisor/fam-picks";
import { legStates, slipLegs, type SlipLeg } from "@/lib/books/slips";
import { decideLine } from "@/lib/sports/box-grade";

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `fp${Date.now().toString(36)}`;
// The morning after: games of the 17th (Eastern) are over and stored.
const NOW = Date.parse("2026-11-18T15:00:00Z");
const DAY = "20261117";
const TIP = "2026-11-18T00:30:00Z";

const prop = (name: string, stat: string, line: number, under = false): FamBet => ({ prop: { league: "nba", day: DAY, name, stat, line, under } });
const leg = (bet: FamBet, title: string, price: number | null, start = TIP): ReasonedLeg => ({ kind: "prop" in bet ? "prop" : "game", league: "NBA", title, game: "AAA vs BBB · Mon 7:30 PM", chance: 0.6, market: 0.55, price, book: "Kalshi", why: [], start, bet });
const game: SlipLeg = { sport: "basketball_nba", eventId: "e1", pickId: "e1:h2h:home", market: "h2h", side: "home", point: null, label: "Boston to win", home: "Boston", away: "Miami", start: "2026-12-30T00:00:00Z", price: -150 };

describe("a Fam pick's identity", () => {
  it("is the same however the name is spaced or cased, and differs by side and line", () => {
    expect(famKey(prop("Jalen  Brunson", "points", 24.5))).toBe(famKey(prop("jalen brunson", "points", 24.5)));
    expect(famKey(prop("Jalen Brunson", "points", 24.5))).not.toBe(famKey(prop("Jalen Brunson", "points", 24.5, true)));
    expect(famKey(prop("Jalen Brunson", "points", 24.5))).not.toBe(famKey(prop("Jalen Brunson", "points", 25.5)));
    expect(famKey({ game })).toBe("g|basketball_nba|e1:h2h:home|");
  });
  it("reads prices people type, and pays them back the way a book does", () => {
    expect([readPrice("-110"), readPrice("+150"), readPrice("150"), readPrice("−120"), readPrice("99"), readPrice("abc"), readPrice("-110.5")]).toEqual([-110, 150, 150, -120, null, null, null]);
    expect(backAt(-110, true)).toBeCloseTo(100 / 110, 6);
    expect(backAt(150, true)).toBe(1.5);
    expect(backAt(150, false)).toBe(-1);
  });
});

describe("grading a player line from the box score", () => {
  it("is over or under what he got, a push on the number, and a push when he sat a finished day", () => {
    expect(decideLine({ line: 24.5, under: false }, 27, { dayDone: false, stale: false })).toEqual({ state: "won", actual: 27 });
    expect(decideLine({ line: 24.5, under: true }, 27, { dayDone: false, stale: false })).toEqual({ state: "lost", actual: 27 });
    expect(decideLine({ line: 25, under: false }, 25, { dayDone: false, stale: false }).state).toBe("push");
    expect(decideLine({ line: 25, under: false }, null, { dayDone: true, stale: false }).state).toBe("push");
    expect(decideLine({ line: 25, under: false }, null, { dayDone: false, stale: false }).state).toBe("open");
    expect(decideLine({ line: 25, under: false }, null, { dayDone: false, stale: true }).state).toBe("push");
  });
});

describe("a user's record with Fam", () => {
  const row = (o: Partial<PickRow>): PickRow => ({ title: "x", game: "", status: "OPEN", price: -110, placedPrice: null, slipId: null, start: new Date(NOW - 86_400_000), actual: null, source: "chat", ...o });
  it("tallies hits and the return at each pick's own price", () => {
    const t = tally([
      { status: "WON", price: 150 },
      { status: "LOST", price: -110 },
      { status: "WON", price: -200 },
      { status: "VOID", price: -110 },
      { status: "OPEN", price: -110 },
      { status: "WON", price: null },
    ]);
    expect(t).toMatchObject({ graded: 4, won: 3, void: 1, open: 1 });
    // 1.5 - 1 + 0.5 over the three priced picks.
    expect(t.units).toBeCloseTo(1, 6);
    expect(t.perPick).toBeCloseTo(1 / 3, 6);
  });
  it("counts placed picks at the user's price, and passed picks only once their game has started", () => {
    const r = userRecordOf(
      [
        row({ status: "WON", price: -110, placedPrice: 120, slipId: "s1" }),
        row({ status: "LOST", price: -110, placedPrice: -105, slipId: "s1" }),
        row({ status: "WON", price: -110 }),
        row({ status: "OPEN", price: -110, start: new Date(NOW + 3_600_000) }),
      ],
      [{ status: "LOST", stake: 20, value: 0 }],
      NOW,
    );
    expect(r.took).toMatchObject({ graded: 2, won: 1 });
    expect(r.took.units).toBeCloseTo(1.2 - 1, 6);
    // The one still to start is not "passed on" yet.
    expect(r.skipped).toMatchObject({ graded: 1, won: 1, open: 0 });
    expect(r.shown).toMatchObject({ graded: 3, open: 1 });
    expect(r.money).toEqual({ slips: 1, staked: 20, back: 0, open: 0 });
  });
});

describe("placing and grading Fam picks for one user", () => {
  let akhil = "";
  let sam = "";
  beforeAll(async () => {
    const u = (n: string) => db.user.create({ data: { username: `${tag}${n}`, usernameKey: `${tag}${n}`, email: `${tag}${n}@fam.test` } });
    akhil = (await u("a")).id;
    sam = (await u("s")).id;
    const base = { league: "nba", gameId: `${tag}g`, date: new Date(TIP), team: "AAA", opp: "BBB", home: true };
    await db.playerGame.createMany({
      data: [
        { ...base, playerId: `${tag}1`, name: "Test Scorer", stats: JSON.stringify({ points: 27, rebounds: 4, assists: 3 }) },
        { ...base, playerId: `${tag}2`, name: "Test Boards", stats: JSON.stringify({ points: 8, rebounds: 9, assists: 1 }) },
        { ...base, playerId: `${tag}3`, name: "Test Even", stats: JSON.stringify({ points: 20, rebounds: 2, assists: 6 }) },
      ],
    });
    await db.boxDay.upsert({ where: { league_day: { league: "nba", day: DAY } }, create: { league: "nba", day: DAY, games: 1 }, update: { games: 1 } });
  });
  afterAll(() => db.$disconnect());

  const scorer = prop("Test Scorer", "points", 24.5);
  const boards = prop("Test Boards", "rebounds", 9.5);
  const even = prop("Test Even", "points", 20);
  const sat = prop("Test Bench", "assists", 2.5);

  it("writes down what each user was shown, once, and leaves Fam's own record alone", async () => {
    const before = await db.propCall.count();
    const legs = [leg(scorer, "Test Scorer 25+ points", -120), leg(boards, "Test Boards 10+ rebounds", 110), leg(even, "Test Even over 20 points", -110), leg(sat, "Test Bench 3+ assists", -130), { ...leg({ game }, "Boston to win", -150, game.start), kind: "game" as const }, { ...leg(scorer, "no bet", -110), bet: undefined }];
    expect(await recordShown(db, akhil, legs, "parlay")).toBe(5);
    // The same picks shown again (another answer) are not written twice.
    expect(await recordShown(db, akhil, legs, "chat")).toBe(0);
    // Sam was shown only one of them: his record is his own.
    expect(await recordShown(db, sam, [leg(scorer, "Test Scorer 25+ points", -120)], "chat")).toBe(1);
    expect(await db.famPick.count({ where: { userId: akhil } })).toBe(5);
    expect((await db.famPick.findFirstOrThrow({ where: { userId: akhil, key: famKey(scorer) } })).source).toBe("parlay");
    expect(await db.propCall.count()).toBe(before);
  });

  it("logs the legs a user placed as one slip, each marked as Fam's at the price they got", async () => {
    expect(await placeFamPicks(db, akhil, { book: "FanDuel", stake: 0, legs: [{ key: famKey(scorer), price: -115 }] }, NOW)).toMatchObject({ ok: false });
    expect(await placeFamPicks(db, akhil, { book: "FanDuel", stake: 10, legs: [{ key: "p|nba|20261117|nobody|points|9.5|o", price: -115 }] }, NOW)).toMatchObject({ ok: false });
    // Sam cannot place a pick Fam only showed Akhil.
    expect(await placeFamPicks(db, sam, { book: "FanDuel", stake: 10, legs: [{ key: famKey(boards), price: 110 }] }, NOW)).toMatchObject({ ok: false });

    const r = await placeFamPicks(db, akhil, { book: "FanDuel", stake: 20, legs: [{ key: famKey(scorer), price: -115 }, { key: famKey(boards), price: 125 }, { key: famKey({ game }), price: -140 }] }, NOW);
    expect(r).toMatchObject({ ok: true });
    const slip = await db.slip.findUniqueOrThrow({ where: { id: (r as { slipId: string }).slipId } });
    expect(slip).toMatchObject({ userId: akhil, book: "FanDuel", stake: 20, status: "OPEN" });
    const legs = slipLegs(slip.legs);
    expect(legs.map((l) => l.fam)).toEqual([famKey(scorer), famKey(boards), famKey({ game })]);
    expect(legs[0]).toMatchObject({ market: "prop", side: "over", point: 24.5, price: -115, label: "Test Scorer 25+ points", prop: { name: "Test Scorer", stat: "points", game: "AAA vs BBB · Mon 7:30 PM" } });
    expect(legs[2]).toMatchObject({ market: "h2h", pickId: "e1:h2h:home", price: -140 });
    const placed = await db.famPick.findFirstOrThrow({ where: { userId: akhil, key: famKey(boards) } });
    expect(placed).toMatchObject({ slipId: slip.id, placedPrice: 125, placedBook: "FanDuel", price: 110 });
    // A pick already on a slip cannot be logged again.
    expect(await placeFamPicks(db, akhil, { book: "FanDuel", stake: 5, legs: [{ key: famKey(scorer), price: -115 }] }, NOW)).toMatchObject({ ok: false });

    // The slip's player legs settle from the box score, as the slip check reads them.
    const states = await legStates(legs.slice(0, 2), slip.createdAt, NOW, db);
    expect(states).toEqual([{ state: "won" }, { state: "lost" }]);
  });

  it("grades each user's picks from the box scores, games still to come left open", async () => {
    const r = await gradeFamPicks(db, NOW);
    expect(r.graded).toBeGreaterThanOrEqual(3);
    const mine = Object.fromEntries((await db.famPick.findMany({ where: { userId: akhil } })).map((p) => [p.key, p]));
    expect(mine[famKey(scorer)]).toMatchObject({ status: "WON", actual: 27 });
    expect(mine[famKey(boards)]).toMatchObject({ status: "LOST", actual: 9 });
    expect(mine[famKey(even)]).toMatchObject({ status: "VOID", actual: 20 });
    // Not in a finished day's box scores: he sat, so it is void.
    expect(mine[famKey(sat)]).toMatchObject({ status: "VOID" });
    expect(mine[famKey({ game })]).toMatchObject({ status: "OPEN" });
    expect((await db.famPick.findFirstOrThrow({ where: { userId: sam } })).status).toBe("WON");
  });

  it("shows each user what they took against what they passed on", async () => {
    const a = await userFamRecord(db, akhil, NOW);
    // Placed: Test Scorer won at -115, Test Boards lost at +125, Boston still to play.
    expect(a.took).toMatchObject({ graded: 2, won: 1, open: 1 });
    expect(a.took.units).toBeCloseTo(100 / 115 - 1, 6);
    // Passed on: Test Even (push) and Test Bench (sat), both void.
    expect(a.skipped).toMatchObject({ graded: 0, void: 2 });
    expect(a.money).toMatchObject({ slips: 0, open: 1 });
    const s = await userFamRecord(db, sam, NOW);
    expect(s.took.graded).toBe(0);
    expect(s.skipped).toMatchObject({ graded: 1, won: 1 });
    expect(s.skipped.perPick).toBeCloseTo(100 / 120, 6);
  });
});

import { betOfGame } from "@/lib/advisor/build-parlay";
import { edgeLeg } from "@/lib/advisor/edges";

describe("Fam's legs say exactly what they are", () => {
  it("a price gap is a player line on its game's Eastern day", () => {
    const e = { name: "Test Shooter", stat: "threes", line: 2.5, under: true, book: "draftkings", title: "DraftKings", price: 120, fair: 0.5, ev: 0.1, books: 4, sharp: true, home: "Boston Celtics", away: "Miami Heat", start: "2026-11-18T00:30:00Z", link: null };
    expect(edgeLeg(e).bet).toEqual({ prop: { league: "nba", day: "20261117", name: "Test Shooter", stat: "threes", line: 2.5, under: true } });
  });
  it("a game line is a slip leg at the best price shown", () => {
    const ev = { id: "e9", start: "2026-11-20T00:00:00Z", live: false, home: "Boston", away: "Miami", books: 3, picks: [] };
    const pick = { id: "e9:spreads:away", group: "Spread" as const, label: "Miami +4.5", point: 4.5, prices: [{ book: "fanduel", title: "FanDuel", price: -108 }], fair: 0.5 } as never;
    expect(betOfGame("basketball_nba", ev, pick)).toEqual({ bet: { game: { sport: "basketball_nba", eventId: "e9", pickId: "e9:spreads:away", market: "spreads", side: "away", point: 4.5, label: "Miami +4.5", home: "Boston", away: "Miami", start: ev.start, price: -108 } } });
    expect(betOfGame(undefined, ev, pick)).toEqual({});
    // The exchange's event ids hold a colon of their own.
    const kx = { ...ev, id: "kx:KXNBAGAME-26NOV19DENHOU" };
    const won = { id: `${kx.id}:h2h:home`, group: "Winner" as const, label: "Houston", point: null, prices: [{ book: "kalshi", title: "Kalshi", price: -117 }], fair: 0.53 } as never;
    expect(betOfGame("basketball_nba", kx, won)).toMatchObject({ bet: { game: { eventId: kx.id, market: "h2h", side: "home", label: "Houston to win" } } });
  });
});
