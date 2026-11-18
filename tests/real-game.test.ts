import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyBookLine, applyGameState, createBet, placePick, postLineUpdate } from "@/lib/bets";
import { MAX_LINE_UPDATES } from "@/lib/live-math";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput, Market } from "@/lib/odds/types";
import { decodeRef, elapsedOf, encodeRef, impliedOf, leaguesFor, matchGame, spoken, parseScoreboard, parseSummary, readingOf, scoreLine, type Game } from "@/lib/sports/game";
import { voiceBetToCreatePayload } from "@/lib/voice/bet";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { findRealGame, ticketForGame } from "@/lib/voice/live-game";
import { zVoiceBetParse } from "@/lib/voice/types";

/**
 * Bets on real games: reading the scores feed, matching what was said to a game on the schedule,
 * building the ticket from the posted line or the live score, and keeping a linked bet moving.
 * No network: the feed's JSON is built here in its real shape.
 */

type T = { name: string; mascot: string; location: string; abbr: string; short?: string; score?: number };
const comp = (home: T, away: T) => [
  { homeAway: "home", score: String(home.score ?? 0), team: { displayName: home.name, shortDisplayName: home.short ?? home.mascot, name: home.mascot, location: home.location, abbreviation: home.abbr } },
  { homeAway: "away", score: String(away.score ?? 0), team: { displayName: away.name, shortDisplayName: away.short ?? away.mascot, name: away.mascot, location: away.location, abbreviation: away.abbr } },
];
type Ev = { id: string; home: T; away: T; state?: "pre" | "in" | "post"; period?: number; clock?: string; detail?: string; date?: string; odds?: Record<string, unknown> | null; prob?: number };
const event = (e: Ev) => ({
  id: e.id,
  date: e.date ?? "2026-11-15T00:00Z",
  status: { period: e.period ?? 0, displayClock: e.clock ?? "0.0", type: { state: e.state ?? "pre", name: "STATUS", shortDetail: e.detail ?? "11/14 - 7:00 PM EST" } },
  competitions: [{ competitors: comp(e.home, e.away), odds: e.odds === null ? undefined : [e.odds ?? {}], ...(e.prob != null ? { situation: { lastPlay: { probability: { homeWinPercentage: e.prob } } } } : {}) }],
});
const ml = (home: string, away: string, extra: Record<string, unknown> = {}) => ({ moneyline: { home: { close: { odds: home } }, away: { close: { odds: away } } }, ...extra });

const SA: T = { name: "San Antonio Spurs", mascot: "Spurs", location: "San Antonio", abbr: "SA" };
const GS: T = { name: "Golden State Warriors", mascot: "Warriors", location: "Golden State", abbr: "GS" };
const MIA: T = { name: "Miami Heat", mascot: "Heat", location: "Miami", abbr: "MIA" };
const DAL: T = { name: "Dallas Mavericks", mascot: "Mavericks", location: "Dallas", abbr: "DAL" };
const UM: T = { name: "Miami Hurricanes", mascot: "Hurricanes", location: "Miami", abbr: "MIA" };
const DUKE: T = { name: "Duke Blue Devils", mascot: "Blue Devils", location: "Duke", abbr: "DUKE" };
const KC: T = { name: "Kansas City Chiefs", mascot: "Chiefs", location: "Kansas City", abbr: "KC" };
const ATL: T = { name: "Atlanta Falcons", mascot: "Falcons", location: "Atlanta", abbr: "ATL" };
const ARS: T = { name: "Arsenal", mascot: "Arsenal", location: "Arsenal", abbr: "ARS", short: "Arsenal" };
const CHE: T = { name: "Chelsea", mascot: "Chelsea", location: "Chelsea", abbr: "CHE", short: "Chelsea" };
const TOR: T = { name: "Toronto Maple Leafs", mascot: "Maple Leafs", location: "Toronto", abbr: "TOR" };
const EDM: T = { name: "Edmonton Oilers", mascot: "Oilers", location: "Edmonton", abbr: "EDM" };

const nbaOdds = ml("-700", "+501", { overUnder: 217.5, spread: 12.5, homeTeamOdds: { favorite: true }, awayTeamOdds: { favorite: false }, pointSpread: { home: { close: { line: "-12.5" } } } });
const nba = (over: Partial<Ev> = {}) => parseScoreboard("basketball/nba", { events: [event({ id: "401909302", home: SA, away: GS, odds: nbaOdds, ...over }), event({ id: "401909981", home: MIA, away: DAL, odds: ml("+110", "-130", { overUnder: 231.5 }) })] });
const cfb = () => parseScoreboard("football/college-football", { events: [event({ id: "401858296", home: UM, away: DUKE, state: "in", period: 2, clock: "8:00", detail: "8:00 - 2nd", odds: null, prob: 0.89 })] });
const nfl = () => parseScoreboard("football/nfl", { events: [event({ id: "401873058", home: ATL, away: KC, odds: ml("+140", "-165", { overUnder: 47.5, spread: 3, homeTeamOdds: { favorite: false }, awayTeamOdds: { favorite: true } }) })] });
const epl = () => parseScoreboard("soccer/eng.1", { events: [event({ id: "700001", home: ARS, away: CHE, odds: { moneyline: { home: { close: { odds: "-120" } }, away: { close: { odds: "+320" } }, draw: { close: { odds: "+270" } } }, overUnder: 2.5 } })] });
const nhl = () => parseScoreboard("hockey/nhl", { events: [event({ id: "800001", home: TOR, away: EDM, odds: ml("-115", "-105", { overUnder: 6.5 }) })] });
const all = () => [...nba(), ...cfb(), ...nfl(), ...epl(), ...nhl()];

const rules = (text: string, me = "Akhil", friends = ["Sam", "Rishi"]) => ({ text, rules: parseVoiceBet(text, { me, friends, plain: true }), me, friends });
/** Find and build in one step, with the game's own state as "now". */
/** The sample games are from the weekend of 14 November 2026: "tonight" and "this weekend" are read from then. */
const FIXED_NOW = Date.parse("2026-11-14T20:00Z");
const ticket = (text: string, games = all(), now?: Game, me?: string, friends?: string[]) => {
  const i = rules(text, me, friends);
  const m = findRealGame(i, games, FIXED_NOW);
  return m ? ticketForGame(i, m, now ?? m.game) : null;
};

describe("reading the feed", () => {
  it("takes the margin out of the moneyline and signs the spread for the home team", () => {
    const g = nba()[0];
    expect(g.home.short).toBe("Spurs");
    expect(impliedOf("-700")).toBeCloseTo(0.875, 3);
    expect(impliedOf("+501")).toBeCloseTo(0.1664, 3);
    expect(g.preHomeWin).toBeCloseTo(0.875 / (0.875 + 0.1664), 3);
    expect(g.total).toBe(217.5);
    expect(g.spreadHome).toBe(-12.5);
    // An unsigned spread is signed from who the favorite is.
    expect(nfl()[0].spreadHome).toBe(3);
    expect(epl()[0].preDraw).toBeGreaterThan(0.2);
    expect(epl()[0].preHomeWin! + epl()[0].preDraw!).toBeLessThan(1);
  });

  it("survives junk and skips postponed games", () => {
    expect(parseScoreboard("basketball/nba", null)).toEqual([]);
    expect(parseScoreboard("basketball/nba", { events: [{ id: "x" }, 7, { id: "12", competitions: [] }] })).toEqual([]);
    const e = event({ id: "55", home: SA, away: GS });
    e.status.type.name = "STATUS_POSTPONED";
    expect(parseScoreboard("basketball/nba", { events: [e] })).toEqual([]);
    expect(impliedOf("abc")).toBeNull();
    expect(impliedOf(0)).toBeNull();
  });

  it("reads one game's page: score, clock, the pre-game line and the live win chance", () => {
    const g = parseSummary("football/college-football", {
      header: { id: "401858301", competitions: [{ date: "2026-11-14T17:00Z", status: { period: 1, displayClock: "0:47", type: { state: "in", shortDetail: "0:47 - 1st" } }, competitors: comp({ ...UM, score: 0 }, { ...DUKE, score: 14 }) }] },
      pickcenter: [{ overUnder: 60.5, spread: -2.5, homeTeamOdds: { moneyLine: -142, favorite: true }, awayTeamOdds: { moneyLine: 120 } }],
      winprobability: [{ homeWinPercentage: 0.5 }, { homeWinPercentage: 0.1455 }],
    })!;
    expect(g).toMatchObject({ state: "in", period: 1, clock: "0:47", total: 60.5, spreadHome: -2.5, liveHomeWin: 0.1455 });
    expect(g.away.score).toBe(14);
    expect(g.preHomeWin).toBeCloseTo(0.5868 / (0.5868 + 0.4545), 2);
    expect(parseSummary("basketball/nba", {})).toBeNull();
  });

  it("knows how far along each sport is", () => {
    const g = (league: string, period: number, clock: string, detail = "") => elapsedOf({ ...nba()[0], league, state: "in", period, clock, detail });
    expect(g("basketball/nba", 3, "6:00")).toBeCloseTo(30 / 48, 3);
    expect(g("basketball/nba", 2, "0.0", "Halftime")).toBeCloseTo(0.5, 3);
    expect(g("basketball/nba", 4, "47.3")).toBeGreaterThan(0.98);
    expect(g("basketball/nba", 5, "3:00")).toBe(0.97); // overtime
    expect(g("basketball/mens-college-basketball", 2, "10:00")).toBeCloseTo(0.75, 3);
    expect(g("football/nfl", 4, "2:00")).toBeCloseTo(58 / 60, 3);
    expect(g("hockey/nhl", 2, "10:00")).toBeCloseTo(0.5, 3);
    expect(g("soccer/eng.1", 2, "67'")).toBeCloseTo(67 / 90, 3);
    expect(g("soccer/eng.1", 1, "45'+2'", "HT")).toBe(0.5);
    expect(g("baseball/mlb", 7, "")).toBeCloseTo(6.5 / 9, 3);
    expect(elapsedOf({ ...nba()[0], state: "post" })).toBe(1);
    expect(elapsedOf(nba()[0])).toBe(0);
  });

  it("round-trips a bet's reference and rejects anything else", () => {
    const ref = encodeRef({ league: "basketball/nba", id: "401909302", first: "away" });
    expect(ref).toBe("basketball/nba:401909302:away");
    expect(decodeRef(ref)).toEqual({ league: "basketball/nba", id: "401909302", first: "away" });
    for (const bad of ["", null, "nba:1:home", "basketball/nba:abc:home", "basketball/nba:1:left", "curling/olympics:1:home", "basketball/nba:1:home; drop table", "https://evil.test/x:1:home"]) expect(decodeRef(bad)).toBeNull();
  });
});

describe("matching what was said to a game", () => {
  const find = (said: string, games = all()) => matchGame(said, games, FIXED_NOW)?.game.id ?? null;
  it("finds a game from both teams, one nickname, a city pair or a full name", () => {
    expect(find("Warriors come back and beat the Spurs")).toBe("401909302");
    expect(find("warriors will win tonight")).toBe("401909302");
    expect(find("golden state at san antonio, who wins")).toBe("401909302");
    expect(find("I got the Chiefs, Sam has the Falcons")).toBe("401873058");
    expect(find("Blue Devils upset the Canes? no. Duke over the Hurricanes")).toBe("401858296");
    expect(find("Arsenal beat Chelsea this weekend")).toBe("700001");
    expect(find("oilers leafs tonight")).toBe("800001"); // "leafs" is not the feed's name; one nickname is enough
    expect(find("the Oilers win tonight")).toBe("800001");
    expect(find("Dallas over the Heat")).toBe("401909981");
  });

  it("does not guess when a city could be more than one team, and never matches a finished game", () => {
    expect(find("Miami wins tonight")).toBeNull(); // Heat or Hurricanes
    expect(find("Miami beats Duke")).toBe("401858296"); // both named: clear
    expect(find("Miami and Dallas tonight")).toBe("401909981");
    expect(find("Warriors beat the Spurs", nba({ state: "post", detail: "Final" }))).toBeNull();
    expect(find("me and Sam, first to 11, loser buys lunch")).toBeNull();
    expect(find("")).toBeNull();
  });

  it("prefers the game being played, then the next one to start", () => {
    const now = Date.parse("2026-11-14T20:00Z");
    const later = event({ id: "2", home: SA, away: GS, date: "2026-11-17T00:00Z" });
    const soon = event({ id: "1", home: GS, away: SA, date: "2026-11-15T00:00Z" });
    const live = event({ id: "3", home: SA, away: GS, state: "in", period: 3, clock: "5:12", date: "2026-11-14T18:00Z" });
    expect(matchGame("warriors spurs", parseScoreboard("basketball/nba", { events: [later, soon] }), now)?.game.id).toBe("1");
    expect(matchGame("warriors spurs", parseScoreboard("basketball/nba", { events: [later, soon, live] }), now)?.game.id).toBe("3");
  });
});

describe("is it the real game?", () => {
  const linked = (text: string, me?: string, friends?: string[]) => Boolean(findRealGame(rules(text, me, friends), all(), FIXED_NOW));
  it("links plain bets on a fixture", () => {
    for (const t of ["Warriors will win tonight", "Warriors vs Spurs tonight, loser buys dinner", "I've got the Warriors, Sam has the Spurs tonight", "over 220 points in the Warriors Spurs game", "Chiefs win by 7 or more against the Falcons", "no way the Spurs lose to Golden State", "Arsenal beat Chelsea this weekend, loser owes 2 meals"]) expect(linked(t), t).toBe(true);
  });

  it("leaves video games, other activities, namesakes and passing mentions alone", () => {
    for (const t of [
      "Me and Sam are playing FIFA, I'm Arsenal and he's Chelsea",
      "2v2 in NBA 2K, we're playing as the Warriors against the Spurs",
      "Madden tonight, I'm the Chiefs, Rishi is the Falcons",
      "Sam beats me at chess wearing his Warriors jersey", // one team, nothing that reads like its result... "beats" does, so the activity must save it
      "me vs Sam at beer pong, loser buys Warriors tickets",
      "Rishi eats 20 wings before the Spurs",
    ])
      expect(linked(t), t).toBe(false);
    // A friend called Chelsea is the Chelsea meant.
    expect(linked("Chelsea will win tonight", "Akhil", ["Chelsea", "Sam"])).toBe(false);
    // With no such friend it is the club (the ticket says so and offers "Not this game").
    expect(linked("Chelsea will win tonight", "Akhil", ["Sam"])).toBe(true);
  });
});

describe("the ticket for a real game", () => {
  it("before the start: the posted line, the posted total and spread, and a reference to follow", () => {
    const p = ticket("Warriors will win tonight")!;
    expect(zVoiceBetParse.safeParse(p).success).toBe(true);
    expect(p.sides.map((s) => s.label)).toEqual(["Warriors", "Spurs"]);
    expect(p.lines[0]).toMatchObject({ market_type: "moneyline", label: "Winner" });
    expect(p.chanceSource).toBe("live");
    expect(p.chance).toBeCloseTo(0.16, 2); // the long shot, as posted
    expect(p.lines[0].sides[0].chance + p.lines[0].sides[1].chance).toBeCloseTo(1, 6);
    expect(p.lines.map((l) => l.label)).toEqual(["Winner", "Total points", "Spread"]);
    expect(p.lines[2].sides.map((s) => s.label)).toEqual(["Warriors +12.5", "Spurs −12.5"]);
    expect(p.lines[1].sides.map((s) => s.chance)).toEqual([0.5, 0.5]);
    expect(p.event).toEqual({ ref: "basketball/nba:401909302:away", label: "Warriors at Spurs", live: false });
    expect(p.followUp).toBeNull();
    expect(p.reasoning).toMatch(/posted line: Warriors 16%, Spurs 84%/);
    // It posts as a bet whose markets the live math can follow.
    const built = voiceBetToCreatePayload(p, { transcript: "Warriors will win tonight" });
    expect(built.ok).toBe(true);
    if (built.ok) expect(built.payload.markets.map((m) => [m.kind, m.oddsSource])).toEqual([["moneyline", "live"], ["total", "live"], ["moneyline", "live"]]);
  });

  it("keeps the stake that was said", () => {
    const p = ticket("Arsenal beat Chelsea this weekend, loser owes 2 meals")!;
    expect(p.stake).toMatchObject({ type: "MEALS", amount: 2 });
  });

  it("the first side is the team the bet is about, also when the sentence has the other team losing", () => {
    expect(ticket("Spurs beat the Warriors")!.sides[0].label).toBe("Spurs");
    expect(ticket("no way the Spurs win tonight")!.sides[0].label).toBe("Warriors");
    expect(ticket("the Spurs blow it tonight")!.event!.ref).toMatch(/:away$/);
    expect(ticket("I've got the Chiefs, Sam has the Falcons")!.sides.map((s) => s.label)).toEqual(["Chiefs", "Falcons"]);
  });

  it("prices a number the user asked for off the posted lines", () => {
    const by = ticket("Chiefs win by 7 or more against the Falcons")!;
    const line = by.lines.find((l) => l.label === "Chiefs by 7 or more")!;
    expect(line.sides[0].label).toBe("Chiefs −6.5");
    expect(line.suggested).toBeUndefined();
    // Favored by 3: giving 6.5 is under even, but not hopeless.
    expect(line.sides[0].chance).toBeGreaterThan(0.3);
    expect(line.sides[0].chance).toBeLessThan(0.5);
    const ou = ticket("over 230 points in the Warriors Spurs game")!;
    const over = ou.lines.find((l) => l.market_type === "over_under" && l.line === 230)!;
    expect(over.sides[0].chance).toBeLessThan(0.4); // posted at 217.5
    expect(over.sides[0].chance).toBeGreaterThan(0.1);
    // Asking for the posted number does not list it twice.
    expect(ticket("over 217.5 in the Warriors Spurs game")!.lines.filter((l) => l.market_type === "over_under")).toHaveLength(1);
  });

  it("reads 'by more than' as one more than 'by at least'", () => {
    const more = ticket("Chiefs beat the Falcons by more than 7")!;
    expect(more.lines.find((l) => l.label === "Chiefs by more than 7")!.sides[0].label).toBe("Chiefs −7.5");
    const least = ticket("Chiefs beat the Falcons by at least 7")!;
    expect(least.lines.find((l) => l.label === "Chiefs by 7 or more")!.sides[0].label).toBe("Chiefs −6.5");
  });

  it("soccer has a draw, hockey and baseball score like soccer", () => {
    const p = ticket("Arsenal beat Chelsea this weekend")!;
    expect(p.lines[0].market_type).toBe("multi_way");
    expect(p.lines[0].sides.map((s) => s.label)).toEqual(["Arsenal", "Draw", "Chelsea"]);
    expect(p.lines[0].sides.reduce((a, s) => a + s.chance, 0)).toBeCloseTo(1, 4);
    expect(p.lines[0].sides[0].chance).toBeGreaterThan(p.lines[0].sides[2].chance);
    expect(p.lines.some((l) => l.market_type === "spread")).toBe(false);
    expect(zVoiceBetParse.safeParse(p).success).toBe(true);
    const h = ticket("the Oilers win tonight")!;
    expect(h.lines.map((l) => l.label)).toEqual(["Winner", "Total goals"]);
  });

  it("live: down 30 in the third is priced as down 30 in the third", () => {
    const live: Game = { ...nba()[0], state: "in", period: 3, clock: "5:12", detail: "5:12 - 3rd", home: { ...nba()[0].home, score: 88 }, away: { ...nba()[0].away, score: 58 } };
    const p = ticket("Warriors come back and beat the Spurs", all(), live)!;
    expect(p.event).toMatchObject({ live: true });
    expect(p.chance).toBeLessThan(0.02);
    expect(p.lines[0].sides[1].chance).toBeGreaterThan(0.98);
    expect(p.reasoning).toMatch(/^Live right now: 3rd 5:12: Spurs 88, Warriors 58\./);
    expect(p.understanding).toBe("NBA: Warriors at Spurs. In progress");
    // The spread (+12.5) is lost too, and 146 points with 17 minutes left clears 217.5 more often than not.
    const spread = p.lines.find((l) => l.label === "Spread")!;
    expect(spread.sides[0].chance).toBeLessThan(0.1);
    const total = p.lines.find((l) => l.label === "Total points")!;
    expect(total.sides[0].chance).toBeGreaterThan(0.5);
  });

  it("live: a close game late, and the feed's own win chance when it has one", () => {
    const base = nba()[0];
    const close: Game = { ...base, state: "in", period: 4, clock: "2:00", detail: "2:00 - 4th", home: { ...base.home, score: 101 }, away: { ...base.away, score: 103 } };
    const p = ticket("Warriors will win tonight", all(), close)!;
    expect(p.chance).toBeGreaterThan(0.55);
    expect(p.chance).toBeLessThan(0.85);
    const fed = ticket("Warriors will win tonight", all(), { ...close, liveHomeWin: 0.41 })!;
    expect(fed.chance).toBeCloseTo(0.59, 2);
    // Football: 14-0 down early is a hole, not a burial.
    const g = cfb()[0];
    const duke = ticket("Duke beats Miami", all(), { ...g, liveHomeWin: null, period: 1, clock: "0:47", home: { ...g.home, score: 0 }, away: { ...g.away, score: 14 } })!;
    expect(duke.sides[0].label).toBe("Blue Devils");
    expect(duke.chance).toBeGreaterThan(0.6);
    expect(duke.chance).toBeLessThan(0.93);
  });

  it("describes the score for the Live section", () => {
    const g = nba()[0];
    expect(scoreLine({ ...g, state: "in", detail: "5:12 - 3rd", home: { ...g.home, score: 88 }, away: { ...g.away, score: 58 } })).toBe("3rd 5:12: Spurs 88, Warriors 58");
    expect(scoreLine({ ...g, state: "post", detail: "Final", home: { ...g.home, score: 123 }, away: { ...g.away, score: 85 } })).toBe("Final: Spurs 123, Warriors 85");
    expect(scoreLine({ ...g, state: "in", detail: "Halftime", home: { ...g.home, score: 50 }, away: { ...g.away, score: 61 } })).toBe("Halftime: Warriors 61, Spurs 50");
    expect(readingOf({ ...g, state: "in", period: 3, clock: "6:00", home: { ...g.home, score: 88 }, away: { ...g.away, score: 58 }, liveHomeWin: 0.99 }, "away")).toMatchObject({ bySide: [58, 88], scoring: "normal", sigma: 12.5, final: false });
    expect(readingOf({ ...g, state: "in", liveHomeWin: 0.99 }, "away").win0).toBeCloseTo(0.01, 6);
  });
});

// ---------------- a linked bet against the DB ----------------

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `rg${Date.now().toString(36)}`;
let akhil: string, sam: string;
const input: AnyInput = { template: "ANY", prompt: "Warriors will win tonight", participants: ["Warriors", "Spurs"], category: "sports" };
const lines = (): Market[] => [
  buildMarket("moneyline_0", "moneyline", "Winner", [{ key: "a", label: "Warriors", prob: 0.16 }, { key: "b", label: "Spurs", prob: 0.84 }], 0, { fixed: true }),
  buildMarket("over_under_1", "total", "Total points", [{ key: "over", label: "Over 217.5", prob: 0.5 }, { key: "under", label: "Under 217.5", prob: 0.5 }], 0, { line: 217.5, fixed: true }),
  buildMarket("spread_2", "moneyline", "Spread", [{ key: "a", label: "Warriors +12.5", prob: 0.5 }, { key: "b", label: "Spurs −12.5", prob: 0.5 }], 0, { line: 12.5, fixed: true }),
];
const mk = (gameRef: string | null = "basketball/nba:401909302:away") => createBet(db, { creatorId: akhil, title: "Warriors vs Spurs", input, markets: lines(), why: [], stakeType: "POINTS", stakeAmount: 10, gameRef });
const load = (betId: string) => db.bet.findUniqueOrThrow({ where: { id: betId }, include: { updates: { orderBy: { createdAt: "asc" } }, markets: { orderBy: { sort: "asc" }, include: { outcomes: { orderBy: { sort: "asc" }, include: { ticks: true } }, picks: true } } } });
const prob = (bet: Awaited<ReturnType<typeof load>>, key: string, outcome: string) => bet.markets.find((m) => m.key === key)!.outcomes.find((x) => x.key === outcome)!.prob;
const state = (a: number, b: number, elapsed: number, when: string, final = false) => ({ bySide: [a, b] as [number, number], elapsed, final, when, scoring: "normal" as const, sigma: 12.5 });

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: `${tag}${n}`, usernameKey: `${tag}${n}`, email: `${tag}${n}@live.test` } });
  [akhil, sam] = (await Promise.all([u("akhil"), u("sam")])).map((x) => x.id);
});
afterAll(() => db.$disconnect());

describe("a bet that follows a game", () => {
  it("stores a valid reference and drops an invalid one", async () => {
    expect((await db.bet.findUniqueOrThrow({ where: { id: (await mk()).id } })).gameRef).toBe("basketball/nba:401909302:away");
    expect((await db.bet.findUniqueOrThrow({ where: { id: (await mk("https://evil.test:1:home")).id } })).gameRef).toBeNull();
  });

  it("moves with the score, keeps one rolling row, and leaves locked picks alone", async () => {
    const bet0 = await mk();
    let bet = await load(bet0.id);
    const mine = await placePick(db, { userId: akhil, outcomeId: bet.markets[0].outcomes[0].id });
    // Not started: nothing happens.
    expect(await applyGameState(db, { betId: bet0.id, game: state(0, 0, 0, "7:00 PM"), text: "7:00 PM: Spurs 0, Warriors 0" })).toEqual({ moved: 0, changed: false });
    // Halftime, Warriors down 19.
    const r1 = await applyGameState(db, { betId: bet0.id, game: state(33, 63, 0.5, "Halftime"), text: "Halftime: Spurs 63, Warriors 33" });
    expect(r1.changed).toBe(true);
    expect(r1.moved).toBe(3);
    bet = await load(bet0.id);
    expect(prob(bet, "moneyline_0", "a")).toBeLessThan(0.02);
    expect(prob(bet, "spread_2", "a")).toBeLessThan(0.2);
    expect(bet.updates).toHaveLength(1);
    expect(bet.updates[0]).toMatchObject({ source: "feed", text: "Halftime: Spurs 63, Warriors 33" });
    expect(bet.updates[0].summary).toMatch(/^Halftime, 63-33: /);
    // The same score again: no write.
    expect((await applyGameState(db, { betId: bet0.id, game: state(33, 63, 0.5, "Halftime"), text: "Halftime: Spurs 63, Warriors 33" })).changed).toBe(false);
    // The next score replaces the row instead of adding one.
    await applyGameState(db, { betId: bet0.id, game: state(60, 97, 0.75, "End of 3rd"), text: "End of 3rd: Spurs 97, Warriors 60" });
    bet = await load(bet0.id);
    expect(bet.updates).toHaveLength(1);
    expect(bet.updates[0].text).toBe("End of 3rd: Spurs 97, Warriors 60");
    // The pick placed before the game keeps its price.
    const pick = bet.markets[0].picks.find((p) => p.id === mine.id)!;
    expect(pick.odds).toBe(mine.odds);
    // A new pick gets the live price.
    const late = await placePick(db, { userId: sam, outcomeId: bet.markets[0].outcomes[0].id });
    expect(late.odds).toBeGreaterThan(mine.odds);
  });

  it("the feed's win chance leads the winner line; a person's update starts a new feed row after it", async () => {
    const bet0 = await mk();
    await applyGameState(db, { betId: bet0.id, game: { ...state(50, 52, 0.5, "Halftime"), win0: 0.33 }, text: "Halftime: Spurs 52, Warriors 50" });
    let bet = await load(bet0.id);
    expect(prob(bet, "moneyline_0", "a")).toBeCloseTo(0.33, 6);
    await postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "Curry just tweaked his ankle" });
    await applyGameState(db, { betId: bet0.id, game: { ...state(60, 70, 0.6, "3rd 7:00"), win0: 0.2 }, text: "3rd 7:00: Spurs 70, Warriors 60" });
    bet = await load(bet0.id);
    expect(bet.updates.map((u) => u.source)).toEqual(["feed", "math", "feed"]);
    expect(prob(bet, "moneyline_0", "a")).toBeCloseTo(0.2, 6);
  });

  it("feed rows never use up the updates people can post", async () => {
    const bet0 = await mk();
    for (let k = 1; k <= MAX_LINE_UPDATES + 2; k++) {
      await applyGameState(db, { betId: bet0.id, game: state(k, k + 1, Math.min(0.9, k / 40), `Q ${k}`), text: `Q ${k}: Spurs ${k + 1}, Warriors ${k}` });
      if (k % 2 === 0 && k <= 8) await postLineUpdate(db, { userId: akhil, betId: bet0.id, text: `timeout number ${k}` });
    }
    const bet = await load(bet0.id);
    expect(bet.updates.filter((u) => u.source !== "feed")).toHaveLength(4);
    await expect(postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "one more from me" })).resolves.toBeTruthy();
  });

  it("the final score decides every line it can", async () => {
    const bet0 = await mk();
    const r = await applyGameState(db, { betId: bet0.id, game: state(85, 123, 1, "Final", true), text: "Final: Spurs 123, Warriors 85" });
    expect(r.moved).toBe(3);
    const bet = await load(bet0.id);
    expect(prob(bet, "moneyline_0", "b")).toBeCloseTo(0.995, 6);
    expect(prob(bet, "over_under_1", "under")).toBeCloseTo(0.995, 6); // 208 < 217.5
    expect(prob(bet, "spread_2", "b")).toBeCloseTo(0.995, 6); // won by 38
    expect(await db.activity.count({ where: { betId: bet0.id, type: "LINE_UPDATE" } })).toBe(1);
  });

  it("a bet made mid-game is not moved again by the score it was made at", async () => {
    // Made at halftime, Warriors down 19: the ticket's prices are already the live ones.
    const g = { ...nba()[0], state: "in" as const, period: 2, clock: "0.0", detail: "Halftime", home: { ...nba()[0].home, score: 63 }, away: { ...nba()[0].away, score: 33 } };
    const p = ticket("Warriors come back and beat the Spurs", all(), g)!;
    const built = voiceBetToCreatePayload(p, { transcript: "Warriors come back" });
    if (!built.ok) throw new Error("payload");
    const bet0 = await createBet(db, { creatorId: akhil, title: "Warriors vs Spurs", input, markets: built.payload.markets.map((m) => ({ ...m, line: m.line ?? undefined, outcomes: m.outcomes.map((o) => ({ ...o, odds: 0 })) })) as Market[], why: [], stakeType: "POINTS", stakeAmount: 10, gameRef: p.event!.ref });
    const before = await load(bet0.id);
    const { preOf } = await import("@/lib/sports/game");
    const r = await applyGameState(db, { betId: bet0.id, game: readingOf(g, "away"), pre: preOf(g, "away"), text: scoreLine(g) });
    expect(r.moved).toBe(0);
    const after = await load(bet0.id);
    for (const m of after.markets) for (const o of m.outcomes) expect(o.prob).toBeCloseTo(before.markets.find((x) => x.key === m.key)!.outcomes.find((x) => x.key === o.key)!.prob, 2);
  });

  it("a bet with no game, or a closed one, is left alone", async () => {
    const plainBet = await mk(null);
    expect(await applyGameState(db, { betId: plainBet.id, game: state(10, 20, 0.3, "2nd"), text: "2nd: Spurs 20, Warriors 10" })).toEqual({ moved: 0, changed: false });
    expect(await applyGameState(db, { betId: "nope", game: state(10, 20, 0.3, "2nd"), text: "x y" })).toEqual({ moved: 0, changed: false });
  });
});

describe("which leagues to ask", () => {
  it("asks one or two leagues, and none for bets between people", async () => {
    const { leaguesFor } = await import("@/lib/sports/game");
    expect(leaguesFor("Warriors will win tonight")).toEqual(["basketball/nba"]);
    expect(leaguesFor("Chiefs beat the Falcons")).toEqual(["football/nfl"]);
    expect(leaguesFor("Red Sox beat the Yankees")).toEqual(["baseball/mlb"]);
    expect(leaguesFor("Leafs Oilers tonight")).toEqual(["hockey/nhl"]);
    expect(leaguesFor("Arsenal beat Chelsea")).toEqual(["soccer/eng.1", "soccer/uefa.champions"]);
    expect(leaguesFor("the Giants win")).toEqual(["football/nfl", "baseball/mlb"]);
    expect(leaguesFor("Alabama beats Vanderbilt")).toEqual(["football/college-football", "basketball/mens-college-basketball"]);
    expect(leaguesFor("I've got Alabama, Sam has Vanderbilt")).toHaveLength(2);
    for (const t of ["me vs Sam 1v1 to 11, I won 3 of the last 5", "Rishi eats 20 wings", "I bet Sam can't do 30 pushups against the clock", "2K: I'm the Lakers, he's the Celtics", "loser washes my car", ""]) expect(leaguesFor(t), t).toEqual([]);
  });
});

describe("a bet that follows the sportsbooks (no score feed)", () => {
  const REF = "books/soccer_uefa_nations_league:0123456789abcdef0123456789abcdef:home";
  const three = (): Market[] => [
    buildMarket("multi_way_0", "winner", "Result", [{ key: "a", label: "Estonia", prob: 0.26 }, { key: "d", label: "Draw", prob: 0.45 }, { key: "b", label: "Bulgaria", prob: 0.29 }], 0, { fixed: true }),
    buildMarket("over_under_1", "total", "Total goals", [{ key: "over", label: "Over 3.5", prob: 0.35 }, { key: "under", label: "Under 3.5", prob: 0.65 }], 0, { line: 3.5, fixed: true }),
  ];
  const mk3 = () => createBet(db, { creatorId: akhil, title: "Estonia vs Bulgaria", input, markets: three(), why: [], stakeType: "POINTS", stakeAmount: 10, gameRef: REF });

  it("sets the result line to the books' chances and touches nothing else", async () => {
    const bet0 = await mk3();
    // Same prices as when it was made: a row appears, nothing moves.
    const r0 = await applyBookLine(db, { betId: bet0.id, first: 0.26, draw: 0.45, other: 0.29, text: "Sportsbooks now: Estonia 26%, Draw 45%, Bulgaria 29%" });
    expect(r0).toEqual({ moved: 0, changed: true });
    let bet = await load(bet0.id);
    expect(prob(bet, "multi_way_0", "b")).toBeCloseTo(0.29, 6);
    expect(bet.updates.at(-1)?.summary).toBe("No line moved: the price already reflects this.");
    const mine = await placePick(db, { userId: sam, outcomeId: bet.markets[0].outcomes[2].id });

    // Bulgaria scores: the books move, the bet follows, the locked pick keeps its odds.
    const r1 = await applyBookLine(db, { betId: bet0.id, first: 0.08, draw: 0.22, other: 0.7, text: "Sportsbooks now: Estonia 8%, Draw 22%, Bulgaria 70%" });
    expect(r1).toEqual({ moved: 1, changed: true });
    bet = await load(bet0.id);
    expect(prob(bet, "multi_way_0", "a")).toBeCloseTo(0.08, 6);
    expect(prob(bet, "multi_way_0", "d")).toBeCloseTo(0.22, 6);
    expect(prob(bet, "multi_way_0", "b")).toBeCloseTo(0.7, 6);
    expect(prob(bet, "over_under_1", "under")).toBeCloseTo(0.65, 6);
    expect(bet.updates.filter((u) => u.source === "feed")).toHaveLength(1);
    expect(bet.updates.at(-1)?.summary).toBe("Bulgaria 29% to 70%, Draw 45% to 22%.");
    expect((await db.pick.findUniqueOrThrow({ where: { id: mine.id } })).odds).toBe(mine.odds);
    // The same text again changes nothing.
    expect(await applyBookLine(db, { betId: bet0.id, first: 0.08, draw: 0.22, other: 0.7, text: "Sportsbooks now: Estonia 8%, Draw 22%, Bulgaria 70%" })).toEqual({ moved: 0, changed: false });
  });

  it("shares a draw out on a two-way line and ignores junk", async () => {
    const two = await createBet(db, { creatorId: akhil, title: "Alcaraz vs Sinner", input, markets: [buildMarket("moneyline_0", "moneyline", "Winner", [{ key: "a", label: "Alcaraz", prob: 0.5 }, { key: "b", label: "Sinner", prob: 0.5 }], 0, { fixed: true })], why: [], stakeType: "POINTS", stakeAmount: 10, gameRef: "books/tennis_atp_finals:0123456789abcdef0123456789abcdef:home" });
    await applyBookLine(db, { betId: two.id, first: 0.3, draw: 0.4, other: 0.3, text: "Sportsbooks now: a" });
    expect(prob(await load(two.id), "moneyline_0", "a")).toBeCloseTo(0.5, 6);
    await applyBookLine(db, { betId: two.id, first: 0.8, draw: null, other: 0.2, text: "Sportsbooks now: b" });
    expect(prob(await load(two.id), "moneyline_0", "a")).toBeCloseTo(0.8, 6);
    expect(await applyBookLine(db, { betId: two.id, first: 1.2, draw: null, other: -0.2, text: "x" })).toEqual({ moved: 0, changed: false });
    expect(await applyBookLine(db, { betId: (await mk(null)).id, first: 0.8, draw: null, other: 0.2, text: "x" })).toEqual({ moved: 0, changed: false });
  });
});

import { settleFromScore } from "@/lib/bets";
import { resultsFromScore, type ScoreMarket } from "@/lib/sports/settle-score";

describe("settling from the final score", () => {
  const M = (id: string, kind: string, label: string, line: number | null, outcomes: [string, string][], parlay = false): ScoreMarket => ({ id, kind, label, line, parlay, outcomes: outcomes.map(([key, l]) => ({ key, label: l })) });
  const winner = M("w", "moneyline", "Winner", null, [["a", "Warriors"], ["b", "Spurs"]]);
  const total = M("t", "total", "Total points", 217.5, [["over", "Over 217.5"], ["under", "Under 217.5"]]);
  const spread = M("s", "moneyline", "Spread", 12.5, [["a", "Warriors +12.5"], ["b", "Spurs −12.5"]]);

  it("decides the winner, the total and the spread", () => {
    expect(resultsFromScore([winner, total, spread], [85, 123])).toEqual({ w: "b", t: "under", s: "b" });
    expect(resultsFromScore([winner, total, spread], [112, 120])).toEqual({ w: "b", t: "over", s: "a" });
    expect(resultsFromScore([winner, total, spread], [121, 120])).toEqual({ w: "a", t: "over", s: "a" });
  });

  it("pushes a number that lands exactly, and uses the draw when there is one", () => {
    const whole = [winner, M("t", "total", "Total points", 220, [["over", "Over 220"], ["under", "Under 220"]]), M("s", "moneyline", "Spread", 7, [["a", "Warriors +7"], ["b", "Spurs −7"]])];
    expect(resultsFromScore(whole, [106, 114])).toEqual({ w: "b", t: "PUSH", s: "b" });
    expect(resultsFromScore(whole, [107, 114])).toEqual({ w: "b", t: "over", s: "PUSH" });
    const soccer = M("r", "winner", "Result", null, [["a", "Estonia"], ["d", "Draw"], ["b", "Bulgaria"]]);
    expect(resultsFromScore([soccer], [1, 1])).toEqual({ r: "d" });
    expect(resultsFromScore([soccer], [0, 2])).toEqual({ r: "b" });
    expect(resultsFromScore([winner], [3, 3])).toEqual({ w: "PUSH" });
  });

  it("leaves parlays to their legs and refuses a bet with a line the score cannot decide", () => {
    expect(resultsFromScore([winner, M("p", "custom", "Parlay", null, [["yes", "Yes"], ["no", "No"]], true)], [1, 2])).toEqual({ w: "b" });
    expect(resultsFromScore([winner, M("x", "custom", "Curry scores 30", null, [["yes", "Yes"], ["no", "No"]])], [1, 2])).toBeNull();
    expect(resultsFromScore([winner, M("x", "total", "Curry points", 29.5, [["over", "Over 29.5"], ["under", "Under 29.5"]])], [1, 2])).toBeNull();
    // A spread that names other sides, or whose numbers do not mirror, is not ours to decide.
    expect(resultsFromScore([winner, M("s", "moneyline", "Spread", 3, [["a", "Lakers +3"], ["b", "Celtics −3"]])], [1, 2])).toBeNull();
    expect(resultsFromScore([winner, M("s", "moneyline", "Spread", 3, [["a", "Warriors +3"], ["b", "Spurs −4"]])], [1, 2])).toBeNull();
    expect(resultsFromScore([total], [1, 2])).toBeNull();
    expect(resultsFromScore([winner], [Number.NaN, 2])).toBeNull();
  });

  it("settles the bet once, pays the right way, and leaves undecidable bets open", async () => {
    const bet0 = await mk();
    let bet = await load(bet0.id);
    await placePick(db, { userId: akhil, outcomeId: bet.markets[0].outcomes[0].id });
    await placePick(db, { userId: sam, outcomeId: bet.markets[0].outcomes[1].id });
    expect(await settleFromScore(db, { betId: bet0.id, bySide: [85, 123] })).toBe(true);
    bet = await load(bet0.id);
    expect(bet.status).toBe("SETTLED");
    expect(bet.markets.map((m) => m.result)).toEqual(["b", "under", "b"]);
    const transfers = await db.transfer.findMany({ where: { betId: bet0.id } });
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({ fromId: akhil, toId: sam });
    // A second final changes nothing.
    expect(await settleFromScore(db, { betId: bet0.id, bySide: [85, 123] })).toBe(false);
    expect(await db.transfer.count({ where: { betId: bet0.id } })).toBe(1);

    // A bet with a line the score cannot decide stays open, untouched.
    const odd = await createBet(db, { creatorId: akhil, title: "Warriors vs Spurs", input, markets: [...lines(), buildMarket("yes_no_3", "custom", "Curry scores 30", [{ key: "yes", label: "Yes", prob: 0.4 }, { key: "no", label: "No", prob: 0.6 }], 0, { fixed: true })], why: [], stakeType: "POINTS", stakeAmount: 10, gameRef: "basketball/nba:401909302:away" });
    expect(await settleFromScore(db, { betId: odd.id, bySide: [85, 123] })).toBe(false);
    expect((await load(odd.id)).status).toBe("OPEN");
    // And a bet that follows no game is never settled this way.
    const free = await mk(null);
    expect(await settleFromScore(db, { betId: free.id, bySide: [85, 123] })).toBe(false);
    expect((await load(free.id)).status).toBe("OPEN");
  });
});

import { settleFromWinner } from "@/lib/bets";

describe("settling from an official result (no score)", () => {
  const one = (labels: [string, string], extra: Market[] = []) => createBet(db, { creatorId: akhil, title: "Littler vs Humphries", input, markets: [buildMarket("moneyline_0", "moneyline", "Winner", [{ key: "a", label: labels[0], prob: 0.63 }, { key: "b", label: labels[1], prob: 0.37 }], 0, { fixed: true }), ...extra], why: [], stakeType: "POINTS", stakeAmount: 10, gameRef: "kalshi/kxdartsmatch:kxdartsmatch-26nov16lithum:home" });

  it("settles a winner-only bet once and pays the right way", async () => {
    const bet0 = await one(["Luke Littler", "Luke Humphries"]);
    const bet = await load(bet0.id);
    await placePick(db, { userId: akhil, outcomeId: bet.markets[0].outcomes[0].id });
    await placePick(db, { userId: sam, outcomeId: bet.markets[0].outcomes[1].id });
    expect(await settleFromWinner(db, { betId: bet0.id, winner: "other" })).toBe(true);
    expect((await load(bet0.id)).markets[0].result).toBe("b");
    expect((await db.transfer.findMany({ where: { betId: bet0.id } }))[0]).toMatchObject({ fromId: akhil, toId: sam });
    expect(await settleFromWinner(db, { betId: bet0.id, winner: "first" })).toBe(false);
  });

  it("pushes a draw on a two-way line and leaves a bet with any other line open", async () => {
    const tie = await one(["A", "B"]);
    expect(await settleFromWinner(db, { betId: tie.id, winner: "draw" })).toBe(true);
    expect((await load(tie.id)).markets[0].result).toBe("PUSH");
    const more = await one(["A", "B"], [buildMarket("over_under_1", "total", "Total legs", [{ key: "over", label: "Over 9.5", prob: 0.5 }, { key: "under", label: "Under 9.5", prob: 0.5 }], 0, { line: 9.5, fixed: true })]);
    expect(await settleFromWinner(db, { betId: more.id, winner: "first" })).toBe(false);
    expect((await load(more.id)).status).toBe("OPEN");
  });
});

import { SWING, gameNote, sweepGames } from "@/lib/sports/sweep";

describe("the background sweep", () => {
  const snap = (over: Record<string, unknown> = {}) => ({ status: "OPEN", slug: "abc", title: "Warriors vs Spurs", side: "Warriors", prob: 0.16, people: ["u1"], ...over });

  it("leaves a note for a big swing and for a settle, and nothing for small moves", () => {
    expect(gameNote(snap(), snap({ prob: 0.45 }), "2026-11-16T20")).toEqual({ key: "swing:2026-11-16T20", title: "The line moved", body: "Warriors went from 16% to 45% on “Warriors vs Spurs”." });
    expect(gameNote(snap(), snap({ prob: 0.16 + SWING - 0.01 }), "h")).toBeNull();
    expect(gameNote(snap({ prob: 0.6 }), snap({ prob: 0.4 }), "h")?.title).toBe("The line moved");
    expect(gameNote(snap(), snap({ status: "SETTLED", prob: 0.01 }), "h")).toMatchObject({ key: "settled", title: "Bet settled" });
    // Already settled before, or nothing to compare: no note.
    expect(gameNote(snap({ status: "SETTLED" }), snap({ status: "SETTLED" }), "h")).toBeNull();
    expect(gameNote(snap({ prob: null }), snap({ prob: 0.9 }), "h")).toBeNull();
    expect(gameNote(snap(), snap({ prob: 0.9, title: "x".repeat(300) }), "h")!.body.length).toBeLessThanOrEqual(110);
  });

  it("looks at open game bets only, within its limits, and changes nothing when the feeds are off", async () => {
    const open = await db.bet.count({ where: { status: "OPEN", gameRef: { not: null } } });
    expect(open).toBeGreaterThan(0);
    const all = await sweepGames(db, { limit: 500, budgetMs: 20_000 });
    expect(all).toEqual({ looked: open, changed: 0, settled: 0, alerts: 0 });
    expect((await sweepGames(db, { limit: 2, budgetMs: 20_000 })).looked).toBe(Math.min(2, open));
    expect((await sweepGames(db, { limit: 500, budgetMs: -1 })).looked).toBe(0);
    expect(await db.notification.count({ where: { type: "game_update" } })).toBe(0);
  });
});

import { MAX_ALERTS, checkAlerts, createAlert } from "@/lib/books/alerts";
import { alertHit, boardOf, parseOdds, validTarget, valuePicks } from "@/lib/books/odds";

describe("best value and price alerts", () => {
  const EID = "0123456789abcdef0123456789abcdef";
  const bk = (key: string, home: number, away: number) => ({ key, title: key, markets: [{ key: "h2h", outcomes: [{ name: "Boston Celtics", price: home }, { name: "Orlando Magic", price: away }] }] });
  const payload = (magic: number) => [{ id: EID, commence_time: new Date(Date.now() + 3 * 3_600_000).toISOString(), home_team: "Boston Celtics", away_team: "Orlando Magic", bookmakers: [bk("draftkings", -360, 287), bk("fanduel", -340, 275), bk("betmgm", -350, 280), bk("betrivers", -375, magic)] }];
  const seed = (magic: number, at = new Date()) => db.bookOdds.upsert({ where: { sport: "basketball_nba" }, create: { sport: "basketball_nba", fetchedAt: at, payload: JSON.stringify(payload(magic)) }, update: { fetchedAt: at, payload: JSON.stringify(payload(magic)) } });
  const ask = { sport: "basketball_nba", pickId: `${EID}:h2h:away`, point: null, label: "Orlando Magic to win · Orlando Magic at Boston Celtics", target: 320 };

  it("finds the price that beats fair, and ignores thin or absurd ones", () => {
    const board = boardOf(parseOdds(payload(330)));
    const v = valuePicks(board);
    expect(v[0].pick.id).toBe(`${EID}:h2h:away`);
    expect(v[0].pick.prices[0].book).toBe("betrivers");
    expect(v[0].edge).toBeGreaterThan(0.05);
    // Nothing stands out when the books agree, a huge gap is treated as a mistake, and two books are not a market.
    expect(valuePicks(boardOf(parseOdds(payload(285))), { min: 0.03 })).toEqual([]);
    expect(valuePicks(boardOf(parseOdds(payload(900))))).toEqual([]);
    expect(valuePicks(board, { minBooks: 5 })).toEqual([]);
  });

  it("knows when a price has reached the target", () => {
    const prices = boardOf(parseOdds(payload(330)))[0].picks.find((p) => p.id.endsWith(":away"))!.prices;
    expect(alertHit(prices, 320)?.book).toBe("betrivers");
    expect(alertHit(prices, 330)?.price).toBe(330);
    expect(alertHit(prices, 340)).toBeNull();
    expect(alertHit([], 100)).toBeNull();
    expect([150, -110, 100].every(validTarget)).toBe(true);
    expect([50, 0, 1.5, 20000, Number.NaN, "150"].some(validTarget)).toBe(false);
  });

  it("saves an alert, fires it once when the price gets there, and never buys odds to check", async () => {
    await seed(285);
    expect(await createAlert(db, sam, { ...ask, target: 50 })).toMatchObject({ ok: false });
    expect(await createAlert(db, sam, { ...ask, pickId: "nope" })).toMatchObject({ ok: false });
    expect(await createAlert(db, sam, ask)).toEqual({ ok: true });
    // Asking again for the same line replaces the target rather than stacking alerts.
    expect(await createAlert(db, sam, { ...ask, target: 310 })).toEqual({ ok: true });
    expect(await db.priceAlert.count({ where: { userId: sam, firedAt: null } })).toBe(1);

    expect(await checkAlerts(db)).toBe(0);
    await seed(315);
    expect(await checkAlerts(db)).toBe(1);
    expect(await checkAlerts(db)).toBe(0);
    const note = await db.notification.findFirstOrThrow({ where: { userId: sam, type: "price_alert" } });
    expect(JSON.parse(note.data)).toMatchObject({ title: "Price alert", body: "Orlando Magic to win is +315 at betrivers. You asked for +310.", link: "/lines?s=basketball_nba" });
    expect(await db.notification.count({ where: { userId: sam, type: "price_alert" } })).toBe(1);
  });

  it("does not fire on prices that are no longer current, and caps how many can wait", async () => {
    await db.priceAlert.deleteMany({ where: { userId: akhil } });
    expect(await createAlert(db, akhil, { ...ask, target: 300 })).toEqual({ ok: true });
    // The same good price, but read an hour ago: not trusted.
    await seed(330, new Date(Date.now() - 3_600_000));
    expect(await checkAlerts(db)).toBe(0);
    await seed(330);
    expect(await checkAlerts(db)).toBe(1);
    for (let k = 0; k < MAX_ALERTS; k++) expect(await createAlert(db, akhil, { ...ask, pickId: `${String(k).padStart(32, "a")}:h2h:home`, label: `x${k}` })).toEqual({ ok: true });
    expect(await createAlert(db, akhil, { ...ask, pickId: `${"b".repeat(32)}:h2h:home` })).toMatchObject({ ok: false });
  });
});

import { LineMovedError } from "@/lib/bets";

describe("locking a pick while the line is moving", () => {
  it("refuses a price that got worse since the tap, takes one that got better, and never needs the price", async () => {
    const bet0 = await mk();
    let bet = await load(bet0.id);
    const [warriors, spurs] = bet.markets[0].outcomes;
    // The game swings toward the Warriors: their price shortens, the Spurs' lengthens.
    await applyGameState(db, { betId: bet0.id, game: state(70, 50, 0.5, "Halftime"), text: "Halftime: Warriors 70, Spurs 50" });
    bet = await load(bet0.id);
    const now = bet.markets[0].outcomes;
    expect(now[0].odds).not.toBe(warriors.odds);

    // Akhil tapped the Warriors at the old, longer price: refused, with the new price in the message.
    await expect(placePick(db, { userId: akhil, outcomeId: warriors.id, seenOdds: warriors.odds })).rejects.toBeInstanceOf(LineMovedError);
    await expect(placePick(db, { userId: akhil, outcomeId: warriors.id, seenOdds: warriors.odds })).rejects.toThrow(/The line just moved to /);
    expect(await db.pick.count({ where: { betId: bet0.id } })).toBe(0);
    // Tapping again at the price now showing works.
    expect((await placePick(db, { userId: akhil, outcomeId: warriors.id, seenOdds: now[0].odds })).odds).toBe(now[0].odds);
    // Sam tapped the Spurs at the old, shorter price: the line moved his way, so he just gets the better one.
    expect((await placePick(db, { userId: sam, outcomeId: spurs.id, seenOdds: spurs.odds })).odds).toBe(now[1].odds);
  });
});

import { checkSlips, createSlip, legFromScore, milestone, slipLegs, slipWorth } from "@/lib/books/slips";

describe("tracking a slip placed at a sportsbook", () => {
  it("is worth the stake times what it pays times the chance of what is left", () => {
    const legs = [{ price: 100 }, { price: -200 }, { price: 300 }];
    const open = (chance: number | null) => ({ state: "open" as const, chance });
    // Pays 10 x 2 x 1.5 x 4 = 120.
    expect(slipWorth(10, legs, [open(0.5), open(0.6), open(0.25)])).toEqual({ status: "OPEN", pays: 120, value: expect.closeTo(9, 9), left: 3 });
    expect(slipWorth(10, legs, [{ state: "won" }, { state: "won" }, open(0.25)])).toMatchObject({ status: "OPEN", value: 30, left: 1 });
    expect(slipWorth(10, legs, [{ state: "won" }, { state: "won" }, { state: "won" }])).toMatchObject({ status: "WON", value: 120 });
    expect(slipWorth(10, legs, [{ state: "won" }, { state: "lost" }, open(0.9)])).toMatchObject({ status: "LOST", value: 0 });
    // A pushed leg drops out: the slip pays as if it were never there.
    expect(slipWorth(10, legs, [{ state: "push" }, { state: "won" }, open(0.25)])).toMatchObject({ status: "OPEN", pays: 60, value: 15 });
    expect(slipWorth(10, legs, [{ state: "push" }, { state: "push" }, { state: "push" }])).toMatchObject({ status: "VOID", value: 10 });
    // A leg with no current price: followed, not valued.
    expect(slipWorth(10, legs, [open(0.5), open(null), open(0.25)])).toMatchObject({ status: "OPEN", value: null });
  });

  it("decides a leg from a final score", () => {
    expect(legFromScore({ market: "h2h", side: "home", point: null }, 110, 100)).toBe("won");
    expect(legFromScore({ market: "h2h", side: "away", point: null }, 110, 100)).toBe("lost");
    expect(legFromScore({ market: "h2h", side: "home", point: null }, 1, 1)).toBe("push");
    expect(legFromScore({ market: "h2h", side: "draw", point: null }, 1, 1)).toBe("won");
    expect(legFromScore({ market: "totals", side: "over", point: 209.5 }, 110, 100)).toBe("won");
    expect(legFromScore({ market: "totals", side: "under", point: 209.5 }, 110, 100)).toBe("lost");
    expect(legFromScore({ market: "totals", side: "over", point: 210 }, 110, 100)).toBe("push");
    expect(legFromScore({ market: "spreads", side: "home", point: -9.5 }, 110, 100)).toBe("won");
    expect(legFromScore({ market: "spreads", side: "home", point: -10.5 }, 110, 100)).toBe("lost");
    expect(legFromScore({ market: "spreads", side: "away", point: 10 }, 110, 100)).toBe("push");
    expect(legFromScore({ market: "spreads", side: "away", point: 10.5 }, 110, 100)).toBe("won");
  });

  it("notes a slip once per step up, never twice", async () => {
    expect([milestone(10, 14), milestone(10, 15), milestone(10, 31), milestone(10, 200)]).toEqual([0, 1.5, 3, 12]);
    const EID = "5".repeat(32);
    const bk = (key: string, home: number, away: number) => ({ key, title: key === "fanduel" ? "FanDuel" : key, markets: [{ key: "h2h", outcomes: [{ name: "Denver Nuggets", price: home }, { name: "Phoenix Suns", price: away }] }] });
    const seed = (home: number, away: number) => {
      const payload = JSON.stringify([{ id: EID, commence_time: new Date(Date.now() + 3 * 3_600_000).toISOString(), home_team: "Denver Nuggets", away_team: "Phoenix Suns", bookmakers: [bk("draftkings", home, away), bk("fanduel", home, away), bk("betmgm", home, away)] }]);
      return db.bookOdds.upsert({ where: { sport: "basketball_wnba" }, create: { sport: "basketball_wnba", fetchedAt: new Date(), payload }, update: { fetchedAt: new Date(), payload } });
    };
    await seed(-110, -110);
    expect(await createSlip(db, sam, { sport: "basketball_wnba", pickIds: [`${EID}:h2h:away`], book: "fanduel", stake: 0 })).toMatchObject({ ok: false });
    expect(await createSlip(db, sam, { sport: "basketball_wnba", pickIds: [`${EID}:h2h:away`], book: "nobook", stake: 20 })).toMatchObject({ ok: false });
    expect(await createSlip(db, sam, { sport: "basketball_wnba", pickIds: [`${EID}:h2h:away`], book: "fanduel", stake: 20 })).toEqual({ ok: true });
    const slip = await db.slip.findFirstOrThrow({ where: { userId: sam } });
    expect(slip.book).toBe("FanDuel");
    expect(slipLegs(slip.legs)[0]).toMatchObject({ label: "Phoenix Suns to win", price: -110, side: "away", home: "Denver Nuggets" });

    // Even money: worth about the stake. No note.
    expect(await checkSlips(db)).toBe(0);
    expect((await db.slip.findUniqueOrThrow({ where: { id: slip.id } })).value).toBeCloseTo(20 * (210 / 110) * 0.5, 4);
    // The Suns become big favourites: the slip is now worth well over 1.5 times the stake.
    await seed(400, -600);
    expect(await checkSlips(db)).toBe(1);
    expect(await checkSlips(db)).toBe(0);
    const note = await db.notification.findFirstOrThrow({ where: { userId: sam, type: "slip_update" } });
    expect(JSON.parse(note.data).body).toMatch(/^Your \$20\.00 slip at FanDuel is worth about \$3\d\.\d\d with 1 leg to go\. If FanDuel offers more than that to cash out, that beats holding\.$/);
    expect((await db.slip.findUniqueOrThrow({ where: { id: slip.id } })).notedAt).toBe(1.5);
  });
});

import { LEAN_MIN_CALLS, clampLean, logPrediction, recordSummary, scoreRecord, settlePredictions, trustLean } from "@/lib/advisor/record";

describe("the advisor's track record", () => {
  const row = (market: number, lean: number | null, won: boolean, read: string | null = null, decimal = 2) => ({ market, lean, won, read, decimal });

  it("scores the market's number and the lean against what happened", () => {
    const s = scoreRecord([row(0.6, 0.65, true, "good price", 1.8), row(0.6, 0.55, false), row(0.3, null, false, "good price", 3.5), row(0.5, 0.56, true)]);
    expect(s.settled).toBe(4);
    expect(s.hitRate).toBe(0.5);
    expect(s.marketBrier).toBeCloseTo((0.16 + 0.36 + 0.09 + 0.25) / 4, 9);
    expect(s.leanCalls).toBe(3);
    expect(s.leanBrier).toBeCloseTo((0.35 ** 2 + 0.55 ** 2 + 0.44 ** 2) / 3, 9);
    expect(s.marketBrierOnLeanCalls).toBeCloseTo((0.16 + 0.36 + 0.25) / 3, 9);
    // Two "good price" calls: one won at 1.8, one lost. Return per bet = (0.8 - 1) / 2.
    expect([s.goodCalls, s.goodWon]).toEqual([2, 1]);
    expect(s.goodReturn).toBeCloseTo(-0.1, 9);
    expect(scoreRecord([])).toMatchObject({ settled: 0, hitRate: null, marketBrier: null, goodReturn: null });
  });

  it("keeps the lean near the market and only trusts it once it has earned it", () => {
    expect(clampLean(0.9, 0.5)).toBeCloseTo(0.56, 9);
    expect(clampLean(0.1, 0.5)).toBeCloseTo(0.44, 9);
    expect(clampLean(0.52, 0.5)).toBe(0.52);
    expect(clampLean(null, 0.5)).toBeNull();
    expect(clampLean(Number.NaN, 0.5)).toBeNull();
    const base = scoreRecord([]);
    expect(trustLean({ ...base, leanCalls: LEAN_MIN_CALLS, leanBrier: 0.2, marketBrierOnLeanCalls: 0.21 })).toBe(true);
    expect(trustLean({ ...base, leanCalls: LEAN_MIN_CALLS - 1, leanBrier: 0.1, marketBrierOnLeanCalls: 0.21 })).toBe(false);
    expect(trustLean({ ...base, leanCalls: 5000, leanBrier: 0.21, marketBrierOnLeanCalls: 0.21 })).toBe(false);
    expect(trustLean({ ...base, leanCalls: 5000, leanBrier: 0.22, marketBrierOnLeanCalls: 0.21 })).toBe(false);
  });

  it("writes a call down once, leaves it open until the game starts, and reads the record back", async () => {
    await db.prediction.deleteMany({});
    const leg = (start: string) => ({ sport: "basketball_wnba", eventId: "7".repeat(32), pickId: `${"7".repeat(32)}:h2h:home`, market: "h2h" as const, side: "home" as const, point: null, label: "Lynx to win", home: "Minnesota Lynx", away: "Seattle Storm", start, price: -120 });
    const soon = new Date(Date.now() + 3 * 3_600_000).toISOString();
    await logPrediction(db, { kind: "advice", legs: [leg(soon)], label: "Lynx to win", market: 0.55, lean: 0.58, read: "about fair" });
    await logPrediction(db, { kind: "advice", legs: [leg(soon)], label: "Lynx to win", market: 0.56, lean: null, read: "about fair" });
    await logPrediction(db, { kind: "advice", legs: [], label: "nothing", market: 0.5 });
    await logPrediction(db, { kind: "advice", legs: [leg(soon)], label: "bad", market: 1.2 });
    expect(await db.prediction.count()).toBe(1);
    // Not started: nothing to settle.
    expect(await settlePredictions(db)).toBe(0);
    expect((await db.prediction.findFirstOrThrow()).status).toBe("OPEN");
    // Settled rows are what the record is built from.
    await db.prediction.updateMany({ data: { status: "WON", closedAt: new Date() } });
    const s = await recordSummary(db);
    expect(s).toMatchObject({ settled: 1, hitRate: 1, leanCalls: 1 });
    expect(s.marketBrier).toBeCloseTo(0.45 ** 2, 9);
    expect(s.leanBrier).toBeCloseTo(0.42 ** 2, 9);
    // A call whose game never resolves stops counting after ten days.
    await db.prediction.deleteMany({});
    const past = new Date(Date.now() - 11 * 86_400_000);
    await logPrediction(db, { kind: "advice", legs: [leg(past.toISOString())], label: "old", market: 0.5 }, past);
    expect(await settlePredictions(db)).toBe(0);
    expect((await db.prediction.findFirstOrThrow()).status).toBe("VOID");
  });
});

describe("how people actually say it", () => {
  const find = (said: string, opts?: { anyDay?: boolean }) => matchGame(said, all(), FIXED_NOW, opts)?.game ?? null;
  const some = all().find((g) => g.state !== "post" && g.home.mascot.length >= 4) as Game;
  it("money is not Milwaukee: a stake in bucks does not name a second team", () => {
    expect(spoken("is it worth putting 20 bucks on the colts")).toBe("is it worth putting on the colts");
    expect(spoken("a few bucks on the bucks")).toBe("on the bucks");
    expect(find(`20 bucks on the ${some.home.mascot}`)?.id).toBe(some.id);
  });
  it("short names are the team", () => {
    expect(spoken("niners or the pats")).toBe("49ers or the patriots");
    expect(spoken("okc and the sixers cavs mavs")).toBe("thunder and the 76ers cavaliers mavericks");
    expect(leaguesFor("the niners game")).toContain("football/nfl");
  });
  it("any day: a day the words name is ignored when asked to", () => {
    expect(find(`the ${some.home.mascot} last night`)).toBeNull();
    expect(find(`the ${some.home.mascot} last night`, { anyDay: true })?.id).toBe(some.id);
  });
});
