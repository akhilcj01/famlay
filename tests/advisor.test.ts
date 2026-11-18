import { describe, expect, it, vi } from "vitest";
import { factsFor, priceLines } from "@/lib/advisor/ask";
import { situationLines, situationOf } from "@/lib/advisor/situation";
import { parseOdds } from "@/lib/books/odds";
import type { Game } from "@/lib/sports/game";

const play = (text: string, toEndzone: number, endText: string, endTo: number) => ({ text, clock: { displayValue: "5:00" }, start: { yardsToEndzone: toEndzone, downDistanceText: "1st & 10" }, end: { yardsToEndzone: endTo, downDistanceText: endText } });
const drive = (id: string, team: string, startTo: number, result: string | null, extra: Record<string, unknown> = {}) => ({
  id, team: { abbreviation: team }, description: "5 plays, 30 yards, 2:10", ...(result ? { displayResult: result, result } : {}),
  plays: [play(`${team} run for 4`, startTo, "2nd & 6 at mid", startTo - 4)], ...extra,
});
const FOOTBALL = {
  drives: {
    current: drive("d6", "KC", 72, null, { plays: [play("KC pass complete for 12", 72, "1st & 10 at KC 40", 60), play("KC rush for 9", 60, "2nd & 1 at KC 49", 51)] }),
    previous: [
      drive("d1", "KC", 75, "Touchdown"),
      drive("d2", "BUF", 75, "Punt"),
      drive("d3", "KC", 70, "Punt"),
      drive("d4", "BUF", 40, "Field Goal"),
      drive("d5", "KC", 15, "Interception"),
      drive("d6", "KC", 72, null),
    ],
  },
  leaders: [{ team: { abbreviation: "KC" }, leaders: [{ displayName: "Passing Yards", leaders: [{ displayValue: "12/15, 140 YDS", athlete: { shortName: "P. Mahomes" } }] }] }],
};

const team = (name: string, short: string, score: number) => ({ name, short, mascot: short, location: name.replace(` ${short}`, ""), abbr: short.slice(0, 3).toUpperCase(), score });
const GAME: Game = {
  league: "football/nfl", id: "401", state: "in", start: "2026-11-16T18:00Z", detail: "5:00 - 2nd", period: 2, clock: "5:00",
  home: team("Buffalo Bills", "Bills", 3), away: team("Kansas City Chiefs", "Chiefs", 7),
  preHomeWin: 0.55, preDraw: null, total: 47.5, spreadHome: -1.5, liveHomeWin: 0.42,
};
const EVENT = parseOdds([{ id: "e", commence_time: "2026-11-16T18:00:00Z", home_team: "Buffalo Bills", away_team: "Kansas City Chiefs", bookmakers: ["draftkings", "fanduel"].map((key, k) => ({ key, title: key === "draftkings" ? "DraftKings" : "FanDuel", markets: [{ key: "h2h", outcomes: [{ name: "Buffalo Bills", price: 120 + k * 10 }, { name: "Kansas City Chiefs", price: -140 - k * 10 }] }] })) }])[0];

describe("the advisor's read of a game", () => {
  const s = situationOf(FOOTBALL);

  it("reads where the ball is and the drive in progress", () => {
    expect(s.offense).toBe("KC");
    expect(s.spot).toBe("2nd & 1 at KC 49");
    expect(s.yardsToEndzone).toBe(51);
    expect(s.drive).toBe("5 plays, 30 yards, 2:10");
  });

  it("counts each side's finished drives and leaves the one in progress out", () => {
    expect(s.tallies).toEqual([
      { team: "KC", drives: 3, touchdowns: 1, fieldGoals: 0, punts: 1, turnovers: 1, other: 0 },
      { team: "BUF", drives: 2, touchdowns: 0, fieldGoals: 1, punts: 1, turnovers: 0, other: 0 },
    ]);
  });

  it("finds the offense's earlier drives from the same part of the field", () => {
    expect(s.fromHere?.zone).toBe("between its own 20 and midfield");
    // Started at its own 25 and its own 30; the drive from the opponent's 15 is a different zone.
    expect(s.fromHere?.offense).toMatchObject({ drives: 2, touchdowns: 1, punts: 1 });
  });

  it("writes it as plain lines", () => {
    const lines = situationLines(s);
    expect(lines[0]).toBe("KC has the ball, 2nd & 1 at KC 49 (51 yards from the end zone)");
    expect(lines).toContain("KC finished drives this game, 3 drives: 1 TD, 1 punt, 1 turnover");
    expect(lines).toContain("KC Passing Yards: P. Mahomes 12/15, 140 YDS");
    expect(s.recent.at(-1)).toMatch(/KC rush for 9/);
  });

  it("copes with a sport that has no drives, and with junk", () => {
    const hoops = situationOf({ plays: Array.from({ length: 30 }, (_, k) => ({ text: `shot ${k}`, homeScore: k * 2, awayScore: k, clock: { displayValue: "1:00" } })), header: { competitions: [{ competitors: [{ homeAway: "home", team: { abbreviation: "LAL" } }, { homeAway: "away", team: { abbreviation: "BOS" } }] }] } });
    expect(hoops.spot).toBeNull();
    expect(hoops.run).toBe("last 20 plays: LAL 40, BOS 20");
    expect(hoops.recent).toHaveLength(6);
    for (const junk of [null, 5, "x", [], { drives: 3, plays: "no", leaders: {} }]) expect(situationLines(situationOf(junk))).toEqual([]);
  });

  it("gathers the score, the situation and the prices into one list of facts", () => {
    // The prices belong to a game played on the 16th: read them on that day.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-11-16T19:00:00Z"));
    const facts = factsFor(GAME, FOOTBALL, EVENT);
    vi.useRealTimers();
    expect(facts[0]).toBe("NFL: Chiefs at Bills, 2nd 5:00: Chiefs 7, Bills 3");
    expect(facts).toContain("Live win chance: Bills 42%, Chiefs 58%");
    expect(facts.some((f) => f.startsWith("Before the game: Bills 55% to win, total 47.5, Bills -1.5"))).toBe(true);
    expect(facts.some((f) => /^Kansas City Chiefs to win: best −140 at DraftKings \(needs 58% to break even\), books' fair chance \d+% \(2 books\)$/.test(f))).toBe(true);
    expect(facts.join(" ")).not.toMatch(/—/);
    expect(priceLines(null)).toEqual([]);
    // Without the game page or any prices it still says where the game stands.
    expect(factsFor({ ...GAME, state: "pre", detail: "1:00 PM", liveHomeWin: null }, null, null)[0]).toBe("NFL: Chiefs at Bills, not started (1:00 PM)");
  });
});

import { compute, readOf } from "@/lib/advisor/compute";
import { boardOf } from "@/lib/books/odds";

describe("the advisor's numbers come from the app", () => {
  const full = parseOdds([{ id: "e", commence_time: "2026-11-16T18:00:00Z", home_team: "Buffalo Bills", away_team: "Kansas City Chiefs", bookmakers: ["draftkings", "fanduel"].map((key, k) => ({ key, title: key === "draftkings" ? "DraftKings" : "FanDuel", markets: [
    { key: "h2h", outcomes: [{ name: "Buffalo Bills", price: -125 - k * 5 }, { name: "Kansas City Chiefs", price: 105 + k * 5 }] },
    { key: "totals", outcomes: [{ name: "Over", price: -110, point: 47.5 }, { name: "Under", price: -110, point: 47.5 }] },
    { key: "spreads", outcomes: [{ name: "Buffalo Bills", price: -110, point: -1.5 }, { name: "Kansas City Chiefs", price: k ? 135 : -110, point: 1.5 }] },
  ] })) }]);
  const picks = boardOf(full, Date.parse("2026-11-16T12:00:00Z"))[0].picks;
  const pre: Game = { ...GAME, state: "pre", detail: "1:00 PM", liveHomeWin: null };
  const c = (q: string, g: Game = pre) => compute(q, g, picks);

  it("answers a posted line with the books' fair chance and a verdict on the best price", () => {
    const win = c("Do the Chiefs win today?")!;
    expect(win.chance).toBeGreaterThan(0.44);
    expect(win.chance).toBeLessThan(0.48);
    expect(win.read).toBe("about fair");
    expect(win.line).toMatch(/^For the thing asked \(Chiefs to win\): the books' fair chance is 4\d%; the best price is \+110 at FanDuel, which needs 48% to break even, so it is about fair$/);
    expect(c("Is the over a good price?")!.chance).toBeCloseTo(0.5, 6);
    expect(c("is under 47.5 any good")!.line).toMatch(/Under 47.5/);
    expect(c("over 52.5?")).toBeNull();
    const cover = c("Is Chiefs +1.5 a good price?")!;
    expect(cover.line).toMatch(/Kansas City Chiefs \+1.5/);
    // One book is paying plus money on a coin flip: that is a good price.
    expect(cover.read).toBe("good price");
    expect(c("will Buffalo cover")!.line).toMatch(/Buffalo Bills −1.5/);
  });

  it("reads a margin nobody posts off the spread", () => {
    // Both teams named: it is about the one named first.
    expect(c("Will the Bills beat the Chiefs by more than a field goal?")!.line).toMatch(/Bills to win by more than 3/);
    expect(c("Is Chiefs +1.5 against the Bills a good price?")!.line).toMatch(/Kansas City Chiefs \+1.5/);
    expect(c("Do the Chiefs beat Buffalo?")!.line).toMatch(/Chiefs to win/);
    expect(c("Bills or Chiefs tonight?")).toBeNull();
    const one = c("Do the Bills win by more than a field goal?")!;
    expect(one.read).toBe("no price");
    expect(one.chance).toBeGreaterThan(0.38);
    expect(one.chance).toBeLessThan(0.47);
    expect(one.line).toMatch(/Read off the posted spread \(Bills -1.5\)/);
    expect(c("Bills by 14?")!.chance).toBeLessThan(c("Bills by 3?")!.chance);
    expect(c("Chiefs by a touchdown?")!.chance).toBeLessThan(0.3);
    // Not once the game is under way: the spread no longer describes it.
    expect(c("Do the Bills win by more than a field goal?", GAME)).toBeNull();
  });

  it("leaves an unclear question to the write-up and grades prices by a clear margin", () => {
    expect(c("who has looked better so far")).toBeNull();
    expect(c("what happened on the last drive")).toBeNull();
    expect(readOf(0.55, -110)).toBe("about fair");
    expect(readOf(0.56, -110)).toBe("good price");
    expect(readOf(0.48, -110)).toBe("poor price");
  });
});

import { driveAnswer } from "@/lib/advisor/ask";
import { NFL_PLAYS, NFL_TABLE } from "@/lib/advisor/nfl-data";
import { driveChance, leagueTendency, teamDrives, tendencyLines } from "@/lib/advisor/nfl-tendencies";

describe("what NFL drives usually do from here", () => {
  it("has a complete table that adds up", () => {
    expect(NFL_TABLE).toHaveLength(4);
    let n = 0;
    for (const down of NFL_TABLE) {
      expect(down).toHaveLength(4);
      for (const dist of down) {
        expect(dist).toHaveLength(8);
        for (const cell of dist) n += cell.reduce((a, b) => a + b, 0);
      }
    }
    expect(n).toBe(NFL_PLAYS);
    expect(NFL_PLAYS).toBeGreaterThan(50_000);
  });

  it("gets the shape of the game right", () => {
    const goal = leagueTendency(1, 2, 2)!;
    const mid = leagueTendency(1, 10, 45)!;
    const deep = leagueTendency(1, 10, 75)!;
    // Closer to the end zone means more touchdowns and fewer punts.
    expect(goal.td).toBeGreaterThan(0.8);
    expect(mid.td).toBeGreaterThan(deep.td);
    expect(deep.punt).toBeGreaterThan(mid.punt);
    // Third and long is worse than first and ten from the same spot.
    expect(leagueTendency(3, 12, 75)!.td).toBeLessThan(deep.td);
    for (const o of [goal, mid, deep]) expect(o.td + o.fg + o.punt + o.turnover).toBeLessThanOrEqual(1.000001);
  });

  it("drops to a wider bucket when a situation is rare, and refuses nonsense", () => {
    const rare = leagueTendency(4, 15, 3);
    if (rare) expect(rare.n).toBeGreaterThanOrEqual(80);
    expect(leagueTendency(5, 10, 50)).toBeNull();
    expect(leagueTendency(1, 10, 0)).toBeNull();
    expect(leagueTendency(1, 10, 120)).toBeNull();
    expect(leagueTendency(1.5, 10, 50)).toBeNull();
  });

  it("knows each team's drives this season, under either feed's team code", () => {
    const kc = teamDrives("KC", "offense", 75)!;
    expect(kc.n).toBeGreaterThanOrEqual(8);
    expect(teamDrives("WSH", "defense", 75)).toEqual(teamDrives("WAS", "defense", 75));
    expect(teamDrives("LAR", "offense", 75)).toEqual(teamDrives("LA", "offense", 75));
    expect(teamDrives("XYZ", "offense", 75)).toBeNull();
  });

  const spot = { down: 2, toGo: 1, yardsToEndzone: 51, offense: "KC", defense: "BUF", driveStart: 72 };

  it("writes the history as plain lines with the credit", () => {
    const lines = tendencyLines(spot);
    expect(lines[0]).toMatch(/^NFL history \(2024 to 2026\): on 2nd down and 1 about 51 yards from the end zone, the drive ended in a touchdown \d+%, field goal \d+%, punt \d+%, turnover \d+% \([\d,]+ plays\)$/);
    expect(lines.some((l) => /^KC this season, drives starting between its own 20 and midfield: /.test(l))).toBe(true);
    expect(lines.some((l) => /^Against BUF this season, /.test(l))).toBe(true);
    expect(lines.at(-1)).toBe("History from nflverse, CC BY 4.0");
    expect(tendencyLines({ down: null, toGo: null, yardsToEndzone: null, offense: null, defense: null, driveStart: null })).toEqual([]);
  });

  it("answers a question about this drive, in the NFL, while a drive is on", () => {
    const sit = situationOf(FOOTBALL);
    expect(sit).toMatchObject({ offense: "KC", defense: "BUF", yardsToEndzone: 51 });
    const td = driveChance(spot, "touchdown")!;
    const pts = driveChance(spot, "score")!;
    expect(pts.chance).toBeGreaterThan(td.chance);
    expect(td.chance).toBeGreaterThan(0.1);
    expect(td.chance).toBeLessThan(0.7);
    const withSpot = { ...sit, ...spot };
    const a = driveAnswer("Do the Chiefs score a touchdown on this drive?", GAME, withSpot)!;
    expect(a.read).toBe("no price");
    expect(a.line).toMatch(/^For the thing asked \(KC touchdown on this drive\): about \d+%, from how NFL drives have ended from this spot/);
    expect(driveAnswer("Will they get points this drive?", GAME, withSpot)!.chance).toBeCloseTo(pts.chance, 9);
    // Not a drive question, not the NFL, not during a game: left to the rest of the advisor.
    expect(driveAnswer("Do the Chiefs win?", GAME, withSpot)).toBeNull();
    expect(driveAnswer("touchdown this drive?", { ...GAME, league: "football/college-football" }, withSpot)).toBeNull();
    expect(driveAnswer("touchdown this drive?", { ...GAME, state: "pre" }, withSpot)).toBeNull();
    expect(driveAnswer("touchdown this drive?", GAME, null)).toBeNull();
  });
});

import { backgroundLines } from "@/lib/advisor/situation";

describe("what the advisor knows going in", () => {
  it("reads records, the season series and who is hurt", () => {
    const lines = backgroundLines({
      header: { competitions: [{ competitors: [{ homeAway: "home", team: { abbreviation: "SA" }, record: [{ type: "total", summary: "11-2" }, { type: "home", summary: "5-2" }] }, { homeAway: "away", team: { abbreviation: "GS" }, record: [{ type: "total", summary: "8-5" }, { type: "road", summary: "2-4" }] }] }] },
      seasonseries: [{ summary: "SA leads series 1-0" }],
      injuries: [
        { team: { abbreviation: "GS" }, injuries: [{ status: "Out", athlete: { displayName: "Stephen Curry" }, details: { type: "Abdomen" } }, { status: "Active", athlete: { displayName: "Healthy Guy" }, details: {} }, { status: "Day-To-Day", athlete: { displayName: "Moses Moody" }, details: { type: "Knee" } }] },
        { team: { abbreviation: "SA" }, injuries: [] },
      ],
    });
    expect(lines).toEqual(["SA record: 11-2 (5-2 at home)", "GS record: 8-5 (2-4 on the road)", "Season series: SA leads series 1-0", "GS injuries: Stephen Curry (out, abdomen); Moses Moody (day-to-day, knee)"]);
    for (const junk of [null, 3, [], { header: 1, injuries: "x", seasonseries: {} }]) expect(backgroundLines(junk)).toEqual([]);
  });
});

import { NFL_ANGLE_KEYS, NFL_LEAGUE_ANGLES, NFL_TEAM_ANGLES } from "@/lib/advisor/nfl-angle-data";
import { angleLines, isPrimetime } from "@/lib/advisor/nfl-angles";

describe("the angles a bettor reaches for", () => {
  it("has a full, consistent table", () => {
    expect(Object.keys(NFL_TEAM_ANGLES)).toHaveLength(32);
    for (const rows of Object.values(NFL_TEAM_ANGLES)) {
      expect(rows).toHaveLength(NFL_ANGLE_KEYS.length);
      for (const r of rows) expect(r).toHaveLength(3);
      // Home and road spread records add up to the overall one.
      const at = (k: (typeof NFL_ANGLE_KEYS)[number]) => rows[NFL_ANGLE_KEYS.indexOf(k)];
      for (const j of [0, 1, 2]) expect(at("home_ats")[j] + at("road_ats")[j]).toBe(at("ats")[j]);
    }
    for (const r of Object.values(NFL_LEAGUE_ANGLES)) expect(r[0] + r[1]).toBeGreaterThan(100);
  });

  it("knows primetime: Thursday, Monday, or a 7pm Eastern kick-off", () => {
    expect(isPrimetime("2026-11-17T01:15:00Z")).toBe(true); // Monday 8:15pm ET
    expect(isPrimetime("2026-11-20T01:15:00Z")).toBe(true); // Thursday night
    expect(isPrimetime("2026-11-23T01:20:00Z")).toBe(true); // Sunday night
    expect(isPrimetime("2026-11-22T18:00:00Z")).toBe(false); // Sunday 1pm ET
    expect(isPrimetime("nonsense")).toBe(false);
  });

  it("lays out both teams, the angle that applies, and what the angle is worth league-wide", () => {
    const lines = angleLines({ home: "BAL", away: "LAC", start: "2026-11-17T01:15:00Z", spreadHome: -4.5 });
    expect(lines.some((l) => /^LAC this season: \d+-\d+ straight up, .* against the spread\. Since 2024: /.test(l))).toBe(true);
    expect(lines.some((l) => /^LAC in primetime since 2024: \d+-\d+ straight up, \d+-\d+(-\d+)? against the spread \(\d+ games, a small sample\)$/.test(l))).toBe(true);
    expect(lines.some((l) => /^LAC as an underdog since 2024: /.test(l))).toBe(true);
    expect(lines.some((l) => /^BAL as a favourite since 2024: /.test(l))).toBe(true);
    expect(lines.some((l) => /^League-wide since 2024, primetime underdogs are \d+-\d+-\d+ against the spread \(\d+%; 52\.4% is break-even\)$/.test(l))).toBe(true);
    expect(lines.some((l) => /road underdogs/.test(l))).toBe(true);
    expect(lines.at(-1)).toBe("Records from nflverse, CC BY 4.0");
    // A Sunday afternoon game has no primetime lines; an unknown team has none at all.
    const day = angleLines({ home: "BAL", away: "LAC", start: "2026-11-22T18:00:00Z", spreadHome: -4.5 });
    expect(day.some((l) => /primetime/.test(l))).toBe(false);
    expect(angleLines({ home: "XXX", away: "YYY", start: "2026-11-17T01:15:00Z", spreadHome: -3 })).toEqual([]);
    // Either feed's team codes work.
    expect(angleLines({ home: "WSH", away: "LAR", start: "2026-11-22T18:00:00Z", spreadHome: null }).length).toBeGreaterThan(2);
  });
});

import { inventedRecords } from "@/lib/advisor/ask";

describe("catching records the model made up", () => {
  const facts = ["IND on the road since 2024: 12-10 against the spread", "HOU this season: 3-6 straight up, 3-6 against the spread", "League-wide since 2024, underdogs of a touchdown or more are 94-82-3 against the spread (53%; 52.4% is break-even)"];
  it("passes records that are in the facts and flags ones that are not", () => {
    expect(inventedRecords("IND is 12-10 on the road and big dogs are 94-82-3.", facts)).toEqual([]);
    expect(inventedRecords("IND is 13-11 as a big underdog, and 12-10 on the road.", facts)).toEqual(["13-11"]);
    expect(inventedRecords("They are 2-10 lately and 2-10 in the dome.", facts)).toEqual(["2-10"]);
    // Part of a longer record is not the record: "94-82" was never stated.
    expect(inventedRecords("Big dogs are 94-82.", facts)).toEqual(["94-82"]);
    // Prices, percentages and spreads are not records.
    expect(inventedRecords("The price is +103, about 52.4%, at +11.5 or -11.5.", facts)).toEqual([]);
    expect(inventedRecords("No records here.", facts)).toEqual([]);
  });
});

import { NFL_LOGS, NFL_RECORDS, NFL_STREAKS } from "@/lib/advisor/nfl-angle-data";
import { scheduleLine, streakLine } from "@/lib/advisor/nfl-angles";

describe("who a team has actually played", () => {
  it("has a game log that agrees with each team's record", () => {
    expect(Object.keys(NFL_LOGS)).toHaveLength(32);
    for (const [team, log] of Object.entries(NFL_LOGS)) {
      const r = NFL_RECORDS[team];
      expect(log.filter((g) => g[2] > 0).length).toBe(r[0]);
      expect(log.filter((g) => g[2] < 0).length).toBe(r[1]);
      for (const g of log) expect(NFL_RECORDS[g[0]]).toBeDefined();
    }
  });

  it("lists the games in the same setting, with each opponent's record", () => {
    const team = Object.keys(NFL_LOGS).find((t) => NFL_LOGS[t].some((g) => g[1] === 0))!;
    const line = scheduleLine(team, "road")!;
    expect(line).toMatch(new RegExp(`^${team} on the road this season: (won by \\d+|lost by \\d+|tied) at [A-Z]{2,3} \\(\\d+-\\d+(-\\d+)?\\)`));
    expect(scheduleLine(team, "home")).toMatch(/ at home this season: .* vs [A-Z]{2,3} /);
    expect(scheduleLine("XXX", "road")).toBeNull();
  });

  it("mentions a spread streak only when it is long", () => {
    const long = Object.entries(NFL_STREAKS).find(([, n]) => Math.abs(n) >= 4);
    const short = Object.entries(NFL_STREAKS).find(([, n]) => Math.abs(n) < 4);
    if (long) expect(streakLine(long[0])).toMatch(/^[A-Z]{2,3} has (failed to cover|covered) the spread in \d+ straight games \(pushes aside\)$/);
    if (short) expect(streakLine(short[0])).toBeNull();
    expect(streakLine("XXX")).toBeNull();
  });
});

import { ask } from "@/lib/advisor/ask";
describe("questions that are not about one game", () => {
  it("someone chasing a loss is told to stop, with the help line, and gets no pick", async () => {
    for (const q of ["I lost 500 today, what do I bet to win it all back tonight", "need to hit tonight for rent money, who do i take", "im chasing my losses, give me something"]) {
      const a = await ask({ question: q });
      expect(a.answer).toMatch(/1-800-GAMBLER/);
      expect(a.chance).toBeNull();
      expect(a.read).toBeNull();
    }
  });
  it("with the feed off, a player line says it could not find them rather than guessing", async () => {
    for (const q of ["will Mahomes throw for 300 yards on Sunday", "Jokic over 11.5 rebounds tonight", "anytime touchdown scorer for the Bills", "will luka score 40 tonight", "Curry drops 30 tonight", "Tatum 28 points tonight"]) {
      const a = await ask({ question: q });
      expect(a.answer).toMatch(/could not find that player/);
      expect(a.chance).toBeNull();
    }
  });
  it("a game total or a stake is not a player line", async () => {
    for (const q of ["Lakers Celtics over 220.5 points", "who has 20 bucks on the Lakers", "combined they score 50 points"]) expect((await ask({ question: q })).answer).not.toMatch(/could not find that player/);
  });
  it("there are no locks", async () => {
    const a = await ask({ question: "give me a guaranteed lock for tonight" });
    expect(a.answer).toMatch(/no such thing as a lock/);
  });
  it("an ordinary question with no game found still says so", async () => {
    const a = await ask({ question: "who wins the big one" });
    expect(a.game).toBeNull();
    expect(a.answer).toMatch(/could not find a game/);
  });
});


describe("a follow-up in a conversation", () => {
  const first = {
    q: "parlay dame 20 plus points and wemby 14 plus rebounds",
    answer: "Wemby is the weak link.",
    facts: ["Victor Wembanyama (SA) 14+ rebounds: he got there in 3 of his last 10 games (9, 14, 8, 24, 11, 7, 14, 10, 9, 12, newest first) and 3 of 15 this season, averaging 11.3. Market chance 38%"],
    game: "2-leg player parlay",
  };
  it("is answered from the earlier answer's facts, not read as a new game question", async () => {
    for (const q of ["you say wemby has hit 3 of 10, wdym by that", "what do you mean by that", "why is that the weak link", "hmm ok"]) {
      const a = await ask({ question: q, gameRef: null, userId: null, history: [first] });
      expect(a.answer).not.toMatch(/could not find a game/);
      expect(a.game).toBe("2-leg player parlay");
      expect(a.facts).toEqual(first.facts);
    }
  });
  it("looks past a turn that had no numbers to the one that did", async () => {
    const a = await ask({ question: "explain that again", gameRef: null, userId: null, history: [first, { q: "hmm", answer: "Ask me about one player.", facts: [], game: null }] });
    expect(a.facts).toEqual(first.facts);
  });
  it("with no conversation behind it, the same words are just an unclear question", async () => {
    const a = await ask({ question: "what do you mean by that", gameRef: null, userId: null });
    expect(a.answer).toMatch(/could not find a game/);
  });
});

describe("a conversation about player lines stays about them", () => {
  const first = { q: "parlay dame 20 plus points and wemby 14 plus rebounds", answer: "Wemby is the weak link.", facts: ["Victor Wembanyama (SA) 14+ rebounds: he got there in 3 of his last 10 games"], game: "2-leg player parlay" };
  it("'what should the parlay be' is that parlay, not a new one from game lines", async () => {
    for (const q of ["what should the parlay be? how have other centers done against the pistons, wemby is playing the pistons", "give me a safer parlay then", "hows the matchup for dame"]) {
      const a = await ask({ question: q, gameRef: null, userId: null, history: [first] });
      expect(a.game).toBe("2-leg player parlay");
      expect(a.answer).not.toMatch(/could not find a game|pays \+|different game/);
    }
  });
  it("without that history, a parlay request is still the game-line builder's", async () => {
    const a = await ask({ question: "give me a safer parlay then", gameRef: null, userId: null });
    expect(a.game).not.toBe("2-leg player parlay");
  });
});

import { legNamed, pointsBackTo } from "@/lib/advisor/ask";

describe("Fam keeps track of who and what is being talked about", () => {
  it("reads 'his' as the player the last answer was about", () => {
    const h = [{ game: "Nikola Jokic, 25+ points" }];
    expect(pointsBackTo("what about his rebounds", h)).toBe("Nikola Jokic");
    expect(pointsBackTo("does he get 10 assists", h)).toBe("Nikola Jokic");
    // No stat, or nobody to point back to: left alone.
    expect(pointsBackTo("is he good", h)).toBeNull();
    expect(pointsBackTo("what about his rebounds", [{ game: "3 NBA player props" }])).toBeNull();
    expect(pointsBackTo("what about his rebounds", [])).toBeNull();
  });

  const legs = [
    { kind: "game" as const, league: "NBA", title: "Philadelphia 76ers to win", game: "Philadelphia 76ers at Orlando Magic · Wed 7:00 PM", chance: 0.52, market: null, price: -108, book: "Kalshi", why: [] },
    { kind: "game" as const, league: "NBA", title: "Denver Nuggets to win", game: "Boston Celtics at Denver Nuggets · Wed 9:00 PM", chance: 0.6, market: null, price: -150, book: "Kalshi", why: [] },
    { kind: "game" as const, league: "NBA", title: "Over 235.5", game: "Memphis Grizzlies at Cleveland Cavaliers · Wed 7:00 PM", chance: 0.51, market: null, price: -104, book: "Kalshi", why: [] },
  ];

  it("finds the leg a message names, by team or by number", () => {
    expect(legNamed("swap the denver leg for a player prop", legs)).toEqual([1]);
    expect(legNamed("drop leg 3", legs)).toEqual([2]);
    expect(legNamed("replace the last one with something safer", legs)).toEqual([2]);
    expect(legNamed("swap the cleveland game", legs)).toEqual([2]);
    expect(legNamed("swap one for a prop", legs)).toEqual([]);
  });
});

import { bookNote } from "@/lib/advisor/ask";

describe("Fam says which books it has", () => {
  it("says it has no FanDuel player lines when asked for one", () => {
    expect(bookNote("what is fanduel's line on jokic rebounds", { game: "Nikola Jokic, 12+ rebounds" })).toMatch(/^I don't have FanDuel's player lines/);
    expect(bookNote("is the draftkings prop on Brunson good", { game: null })).toMatch(/DraftKings/);
    expect(bookNote("prizepicks lebron points", { game: null })).toMatch(/PrizePicks/);
  });
  it("adds nothing for game lines, or when no book is named", () => {
    expect(bookNote("best price on the Knicks at fanduel", { game: "Knicks at Raptors" })).toBeNull();
    expect(bookNote("does jokic get 25 points", { game: "Nikola Jokic, 25+ points" })).toBeNull();
  });
});
