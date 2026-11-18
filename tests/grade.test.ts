import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gradeCalls, logCalls } from "@/lib/advisor/calls";
import { prisma } from "@/lib/db";
import { statValue } from "@/lib/sports/box-read";

const GAME = "zz-grade-1";
const NFL_GAME = "zz-grade-2";
const now = Date.parse("2026-11-18T12:00:00Z");
const row = (o: { gameId: string; league: string; name: string; team: string; date: string; stats: Record<string, number> }) => ({ ...o, playerId: `${o.gameId}-${o.name}`, opp: "OPP", home: true, date: new Date(o.date), stats: JSON.stringify(o.stats) });

beforeAll(async () => {
  await prisma.propCall.deleteMany({ where: { source: { startsWith: "zz" } } });
  await prisma.playerGame.deleteMany({ where: { gameId: { in: [GAME, NFL_GAME] } } });
  await prisma.playerGame.createMany({
    data: [
      // An 8pm Eastern tip is 1am UTC the next day: it still belongs to the 17th.
      row({ gameId: GAME, league: "nba", name: "Test Scorer", team: "AAA", date: "2026-11-18T01:00:00Z", stats: { points: 25, rebounds: 7, assists: 3 } }),
      // A back with no catches: the box score lists him under rushing only.
      row({ gameId: NFL_GAME, league: "nfl", name: "Test Back", team: "BBB", date: "2026-11-17T18:00:00Z", stats: { rushYards: 80, rushAttempts: 18 } }),
    ],
  });
});
afterAll(async () => {
  await prisma.propCall.deleteMany({ where: { source: { startsWith: "zz" } } });
  await prisma.playerGame.deleteMany({ where: { gameId: { in: [GAME, NFL_GAME] } } });
});

describe("grading lines from the box scores", () => {
  it("grades overs, unders, pushes, a player who sat, and football's missing categories", async () => {
    const day = "20261117";
    const base = { source: "zz-test", league: "nba", day, team: "AAA" };
    await logCalls(prisma, [
      { ...base, name: "Test Scorer", stat: "points", line: 24.5 },
      { ...base, name: "Test Scorer", stat: "points", line: 25.5, under: true },
      { ...base, name: "Test Scorer", stat: "points", line: 25 },
      { ...base, name: "Test Scorer", stat: "pra", line: 40.5 },
      { ...base, name: "Benched Guy", stat: "points", line: 9.5 },
      { ...base, league: "nfl", team: "BBB", name: "Test Back", stat: "receptions", line: 1.5 },
      { ...base, league: "nfl", team: "BBB", name: "Test Back", stat: "rushYards", line: 69.5 },
    ]);
    expect(await gradeCalls(prisma, now)).toMatchObject({ graded: 5, voided: 2 });
    const got = Object.fromEntries((await prisma.propCall.findMany({ where: { source: "zz-test" } })).map((c) => [`${c.name} ${c.stat} ${c.under ? "u" : "o"}${c.line}`, `${c.status} ${c.actual}`]));
    expect(got).toEqual({
      "Test Scorer points o24.5": "WON 25",
      "Test Scorer points u25.5": "WON 25",
      "Test Scorer points o25": "VOID 25",
      "Test Scorer pra o40.5": "LOST 35",
      "Benched Guy points o9.5": "VOID null",
      "Test Back receptions o1.5": "LOST 0",
      "Test Back rushYards o69.5": "WON 80",
    });
  });

  it("writes a line once, even when two jobs write the same ones at once", async () => {
    const call = { source: "zz-race", league: "nba", day: "20261120", name: "Test Scorer", stat: "points", line: 24.5 };
    const [a, b] = await Promise.all([logCalls(prisma, [call, { ...call, line: 29.5 }]), logCalls(prisma, [call, { ...call, line: 29.5 }])]);
    expect(a + b).toBe(2);
    expect(await prisma.propCall.count({ where: { source: "zz-race" } })).toBe(2);
  });
});

describe("statValue", () => {
  it("reads a football stat a player had none of as 0, and leaves basketball alone", () => {
    expect(statValue("nfl", { rushYards: 80 }, "recYards")).toBe(0);
    expect(statValue("nba", { points: 20 }, "rebounds")).toBeNull();
    expect(statValue("nfl", undefined, "recYards")).toBeNull();
  });
});
