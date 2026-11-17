import { describe, expect, it } from "vitest";
import { parseOdds } from "@/lib/books/odds";
import { booksNow, gameOf, parseSports, sportsFor } from "@/lib/books/sports";
import { decodeRef, encodeRef, leagueOf, matchup } from "@/lib/sports/game";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { findRealGame, ticketForGame } from "@/lib/voice/live-game";

const SPORTS = parseSports([
  { key: "basketball_nba", group: "Basketball", title: "NBA", active: true, has_outrights: false },
  { key: "basketball_nba_championship_winner", group: "Basketball", title: "NBA Championship Winner", active: true, has_outrights: true },
  { key: "tennis_atp_paris_masters", group: "Tennis", title: "ATP Paris Masters", active: true, has_outrights: false },
  { key: "tennis_wta_finals", group: "Tennis", title: "WTA Finals", active: true, has_outrights: false },
  { key: "mma_mixed_martial_arts", group: "Mixed Martial Arts", title: "MMA", active: true, has_outrights: false },
  { key: "boxing_boxing", group: "Boxing", title: "Boxing", active: true, has_outrights: false },
  { key: "cricket_ipl", group: "Cricket", title: "IPL", active: false, has_outrights: false },
  { key: "cricket_test_match", group: "Cricket", title: "Test Matches", active: true, has_outrights: false },
  { key: "soccer_netherlands_eredivisie", group: "Soccer", title: "Dutch Eredivisie", active: true, has_outrights: false },
  { key: "rugbyleague_nrl", group: "Rugby League", title: "NRL", active: true, has_outrights: false },
  { key: "BAD KEY", group: "x", title: "x" },
]);
const keys = (said: string) => sportsFor(said, SPORTS).map((s) => s.key);

const two = (a: string, b: string, pa: number, pb: number, total = 22.5) => ["draftkings", "fanduel", "betmgm"].map((key, k) => ({
  key, title: key, link: `https://${key}.example/slip`,
  markets: [
    { key: "h2h", outcomes: [{ name: a, price: pa - k * 5 }, { name: b, price: pb + k * 5 }] },
    { key: "totals", outcomes: [{ name: "Over", price: -110, point: total }, { name: "Under", price: -110, point: total }] },
  ],
}));
const EVENTS = parseOdds([
  { id: "a1b2c3d4e5f60718293a4b5c6d7e8f90", commence_time: "2026-11-16T20:00:00Z", home_team: "Carlos Alcaraz", away_team: "Jannik Sinner", bookmakers: two("Carlos Alcaraz", "Jannik Sinner", -150, 125) },
  { id: "00ff00ff00ff00ff00ff00ff00ff00ff", commence_time: "2026-11-16T22:00:00Z", home_team: "Taylor Fritz", away_team: "Alexander Zverev", bookmakers: [] },
]);
const BEFORE = Date.parse("2026-11-16T12:00:00Z");
const DURING = Date.parse("2026-11-16T20:30:00Z");
const games = (now: number) => EVENTS.map((e) => gameOf("tennis_atp_paris_masters", e, now));
const input = (text: string, friends: string[] = []) => ({ text, rules: parseVoiceBet(text, { me: "aj", friends }), me: "aj", friends });

describe("sports known only from the sportsbooks", () => {
  it("reads the provider's sport list: in season, two-sided, well-formed", () => {
    expect(SPORTS.map((s) => s.key)).not.toContain("basketball_nba_championship_winner");
    expect(SPORTS.map((s) => s.key)).not.toContain("cricket_ipl");
    expect(SPORTS).toHaveLength(8);
  });

  it("looks only where the words point", () => {
    expect(keys("Alcaraz beats Sinner in straight sets")).toEqual(["tennis_atp_paris_masters", "tennis_wta_finals"]);
    expect(keys("Jones knocks out Aspinall")).toEqual(["mma_mixed_martial_arts", "boxing_boxing"]);
    expect(keys("UFC main event, Jones wins")).toEqual(["mma_mixed_martial_arts"]);
    expect(keys("India wins the test match")).toEqual(["cricket_test_match"]);
    expect(keys("Ajax win in the Dutch Eredivisie this weekend")).toEqual(["soccer_netherlands_eredivisie"]);
    expect(keys("Storm beat the Panthers in the NRL")).toEqual(["rugbyleague_nrl"]);
    // The NBA is the scores feed's job, so it is never asked about here.
    expect(keys("Warriors beat the Spurs tonight")).not.toContain("basketball_nba");
    // No sport named: only the one-on-one sports are checked.
    expect(keys("Alcaraz beats Sinner tonight")).toEqual(["tennis_atp_paris_masters", "tennis_wta_finals", "mma_mixed_martial_arts", "boxing_boxing"]);
    expect(keys("I beat Sam at FIFA")).toEqual([]);
    // A competition is named by its short name too.
    const more = parseSports([{ key: "soccer_uefa_nations_league", group: "Soccer", title: "UEFA Nations League", active: true, has_outrights: false }, { key: "soccer_france_ligue_two", group: "Soccer", title: "Ligue 2 - France", active: true, has_outrights: false }]);
    expect(sportsFor("Iceland beats Luxembourg in the Nations League", more).map((x) => x.key)).toEqual(["soccer_uefa_nations_league"]);
    expect(sportsFor("Metz win in Ligue 2 this weekend", more).map((x) => x.key)).toEqual(["soccer_france_ligue_two"]);
    expect(sportsFor("Iceland beats Luxembourg", more)).toEqual([]);
  });

  it("turns an event into a game with no score", () => {
    const [g] = games(BEFORE);
    expect(g.league).toBe("books/tennis_atp_paris_masters");
    expect(g.state).toBe("pre");
    expect(g.noScore).toBe(true);
    expect(g.home.mascot).toBe("Alcaraz");
    expect(g.preHomeWin).toBeGreaterThan(0.55);
    expect(g.liveHomeWin).toBeNull();
    expect(games(DURING)[0].state).toBe("in");
    expect(games(DURING)[0].liveHomeWin).toBeCloseTo(g.preHomeWin!, 6);
    expect(games(BEFORE)[1].preHomeWin).toBeNull();
    expect(matchup(g)).toBe("Carlos Alcaraz vs Jannik Sinner");
    expect(leagueOf(g.league)?.name).toBe("Tennis");
    expect(leagueOf("books/BAD")).toBeUndefined();
  });

  it("stores and reads back a reference to it", () => {
    const ref = { league: "books/tennis_atp_paris_masters", id: "a1b2c3d4e5f60718293a4b5c6d7e8f90", first: "away" as const };
    expect(decodeRef(encodeRef(ref))).toEqual(ref);
    expect(decodeRef("books/tennis_atp_paris_masters:zzzz:home")).toBeNull();
    expect(decodeRef("books/../etc:12:home")).toBeNull();
  });

  it("matches by surname and builds the ticket from the books", () => {
    const i = input("Sinner beats Alcaraz tonight, loser buys dinner");
    const m = findRealGame(i, games(BEFORE), BEFORE);
    expect(m?.game.id).toBe("a1b2c3d4e5f60718293a4b5c6d7e8f90");
    const t = ticketForGame(i, m!, m!.game)!;
    expect(t.sides.map((s) => s.label)).toEqual(["Jannik Sinner", "Carlos Alcaraz"]);
    expect(t.chance).toBeGreaterThan(0.38);
    expect(t.chance).toBeLessThan(0.45);
    expect(t.lines[0].sides[0].chance + t.lines[0].sides[1].chance).toBeCloseTo(1, 5);
    expect(t.lines.find((l) => l.market_type === "over_under")?.label).toBe("Total games");
    expect(t.event?.ref).toBe("books/tennis_atp_paris_masters:a1b2c3d4e5f60718293a4b5c6d7e8f90:away");
    expect(t.reasoning).toMatch(/follows the books/);
    expect(t.reasoning).not.toMatch(/—/);
  });

  it("puts the draw on the ticket when the books price one", () => {
    const ev = parseOdds([{ id: "c".repeat(32), commence_time: "2026-11-17T04:30:00Z", home_team: "Pakistan", away_team: "Sri Lanka", bookmakers: ["draftkings", "fanduel"].map((key) => ({ key, title: key, markets: [{ key: "h2h", outcomes: [{ name: "Pakistan", price: 140 }, { name: "Sri Lanka", price: 170 }, { name: "Draw", price: 330 }] }] })) }]);
    const g = gameOf("cricket_test_match", ev[0], BEFORE);
    const i = input("Pakistan beats Sri Lanka in the test match");
    const t = ticketForGame(i, findRealGame(i, [g], BEFORE)!, g)!;
    expect(t.sides.map((s) => s.label)).toEqual(["Pakistan", "Draw", "Sri Lanka"]);
    expect(t.lines[0].sides.reduce((a, s) => a + s.chance, 0)).toBeCloseTo(1, 5);
    expect(t.lines[0].sides[1].chance).toBeGreaterThan(0.15);
  });

  it("does not take a friend or another activity for the match", () => {
    expect(findRealGame(input("Sinner beats Alcaraz at ping pong"), games(BEFORE), BEFORE)).toBeNull();
    expect(findRealGame(input("Sinner will beat me at chess", ["Sinner"]), games(BEFORE), BEFORE)).toBeNull();
    expect(findRealGame(input("Carlos beats Jannik tonight"), games(BEFORE), BEFORE)).toBeNull();
  });

  it("says what the books say now, draw included", () => {
    const [g] = games(DURING);
    expect(booksNow({ ...g, preHomeWin: 0.8 }, "home")?.text).toBe("Sportsbooks now: Carlos Alcaraz 80%, Jannik Sinner 20%");
    expect(booksNow({ ...g, preHomeWin: 0.8 }, "away")).toMatchObject({ first: expect.closeTo(0.2, 6), other: 0.8, draw: null });
    expect(booksNow({ ...g, preHomeWin: 0.26, preDraw: 0.45 }, "home")?.text).toBe("Sportsbooks now: Carlos Alcaraz 26%, Draw 45%, Jannik Sinner 29%");
    expect(booksNow({ ...g, preHomeWin: null }, "home")).toBeNull();
  });
});
