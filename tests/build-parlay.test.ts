import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { cleanRequest, gameReasons, pickGameLegs, propReasons } from "@/lib/advisor/build-parlay";
import { boardOf, parseOdds } from "@/lib/books/odds";

const NOW = Date.parse("2026-11-18T17:00:00Z");
const game = (id: string, home: string, away: string, h: number, a: number, start = "2026-11-19T00:00:00Z") => ({
  id, commence_time: start, home_team: home, away_team: away,
  bookmakers: ["draftkings", "fanduel", "betmgm"].map((key) => ({ key, title: key, markets: [{ key: "h2h", outcomes: [{ name: home, price: h }, { name: away, price: a }] }] })),
});

describe("a parlay built to order", () => {
  it("reads a request safely, whatever comes in", () => {
    expect(cleanRequest({ leagues: ["nhl", "nba", "nhl"], kind: "both", legs: 9, style: "longshot" })).toEqual({ leagues: ["nhl", "nba"], kind: "both", legs: 6, style: "longshot" });
    expect(cleanRequest({ leagues: ["cricket" as never], legs: 1 })).toEqual({ leagues: ["nba"], kind: "games", legs: 2, style: "balanced" });
    expect(cleanRequest(null).legs).toBe(3);
  });

  const board = boardOf(parseOdds([
    game("a", "Cleveland Cavaliers", "Memphis Grizzlies", -178, 160),
    game("b", "Miami Heat", "Milwaukee Bucks", -600, 450),
    game("c", "Orlando Magic", "Philadelphia 76ers", 105, -115),
    game("d", "Brooklyn Nets", "Chicago Bulls", -130, 115),
    game("old", "Toronto Raptors", "New York Knicks", 150, -170, "2026-11-18T00:30:00Z"),
  ]), NOW);

  it("takes one leg a game, never one already played, in the band the risk asks for", () => {
    const safer = pickGameLegs(board, "safer", 3, NOW);
    expect(new Set(safer.map((l) => l.event.id)).size).toBe(safer.length);
    expect(safer.every((l) => l.pick.fair! >= 0.6)).toBe(true);
    const longshot = pickGameLegs(board, "longshot", 3, NOW);
    expect(longshot.every((l) => l.pick.fair! <= 0.42)).toBe(true);
    expect([...safer, ...longshot].some((l) => l.event.id === "old")).toBe(false);
  });

  it("says why each game leg is there", () => {
    const [leg] = pickGameLegs(board, "balanced", 1, NOW);
    const why = gameReasons(leg.event, leg.pick);
    expect(why[0]).toMatch(/books together put it at \d+%/);
    expect(why[1]).toMatch(/needs \d+% to break even/);
  });

  it("says why each player leg is there, with the opponent and who is out", () => {
    const why = propReasons({
      name: "Bam Adebayo", playerId: "1", team: "MIA", opp: "MIL", home: true, league: "nba", stat: "rebounds", line: 7.5, chance: 0.57, estimate: 0.61,
      hit: 8, of: 10, seasonHit: 11, seasonOf: 15, average: 9.4, minutes: 33, day: "20261118", features: { m: 0.57, hit: 8, of: 10, seasonHit: 11, seasonOf: 15, def: 0.1, mates: 0, sit: 0 },
      status: "", note: "", pos: "C", starter: true,
      defence: { perGame: 13.1, league: 11.9, lately: null, rank: 27, of: 30, to: "centers" },
      without: [{ name: "Tyler Herro", status: "out", without: 10.2, with: 9.1, games: 5 }],
    } as never);
    expect(why[0]).toBe("Got there in 8 of his last 10 games and 11 of 15 this season, averaging 9.4 rebounds.");
    expect(why[1]).toMatch(/MIL gives up 13.1 rebounds a game to centers, more than the league's 11.9 \(4th most of 30\)/);
    expect(why[2]).toMatch(/Tyler Herro is out/);
    expect(why.at(-1)).toMatch(/Market 57%, Fam 61%/);
  });
});

import { legFact, legsFromFacts, parlayText } from "@/lib/advisor/build-parlay";

describe("a parlay read back on the next turn", () => {
  const legs = [
    { kind: "game" as const, league: "NBA", title: "Denver Nuggets to win", game: "Boston Celtics at Denver Nuggets · Wed 9:00 PM", chance: 0.63, market: null, price: -178, book: "Kalshi", why: ["The exchange prices it at 63%.", "Best price −178 at Kalshi, which needs 64% to break even: about a fair price."] },
    { kind: "prop" as const, league: "NBA", title: "Bam Adebayo 8+ rebounds", game: "MIA vs MIL", chance: 0.61, market: 0.57, price: -133, book: "Kalshi", why: ["Got there in 8 of his last 10 games and 11 of 15 this season, averaging 9.4 rebounds."] },
  ];

  it("writes each leg so it can be read back exactly", () => {
    const back = legsFromFacts(legs.map(legFact));
    expect(back.map((l) => [l.title, l.league, l.game, l.chance, l.price, l.book, l.kind])).toEqual(legs.map((l) => [l.title, l.league, l.game, l.chance, l.price, l.book, l.kind]));
    expect(back[0].why).toEqual(legs[0].why);
  });

  it("says each leg and what they come to together", () => {
    const out = parlayText(legs, "Two legs:");
    expect(out.answer).toMatch(/^Two legs:\n\n1\. Denver Nuggets to win/);
    expect(out.answer).toMatch(/Together at Kalshi: about \+\d+/);
    expect(out.chance).toBeCloseTo(0.63 * 0.61, 6);
  });
});
