import { describe, expect, it } from "vitest";
import { kalshiQuote, kalshiSeries, parseKalshi, withKalshi } from "@/lib/books/kalshi";
import { consensus, parseOdds, pricesFor, withBooks } from "@/lib/books/odds";
import { gameOf } from "@/lib/books/sports";
import type { Game } from "@/lib/sports/game";

const mk = (ticker: string, title: string, sides: [string, string, string][], status = "active") => ({ event_ticker: ticker, series_ticker: ticker.split("-")[0], title, markets: sides.map(([name, bid, ask]) => ({ yes_sub_title: name, yes_bid_dollars: bid, yes_ask_dollars: ask, status })) });
const RAW = {
  events: [
    mk("KXNFLGAME-26NOV16LACBAL", "Los Angeles C vs Baltimore", [["Baltimore", "0.6700", "0.6800"], ["Los Angeles C", "0.3100", "0.3200"]]),
    mk("KXNFLGAME-26NOV19INDHOU", "Indianapolis vs Houston", [["Houston", "0.8300", "0.8400"], ["Indianapolis", "0.1600", "0.1700"]]),
    mk("KXNFLGAME-26NOV22LARSEA", "Los Angeles R vs Seattle", [["Seattle", "0.5000", "0.5200"], ["Los Angeles R", "0.4800", "0.5000"]]),
    mk("KXNFLGAME-26NOV22DEADXX", "Closed", [["A", "0.5", "0.6"], ["B", "0.4", "0.5"]], "closed"),
    mk("KXNFLGAME-26NOV22ONEYYY", "One sided", [["Dallas", "0.0000", "1.0000"], ["Miami", "0.0000", "1.0000"]]),
    { event_ticker: "bad ticker", markets: [] },
  ],
};
const team = (name: string, location: string, mascot: string) => ({ name, short: mascot, mascot, location, abbr: mascot.slice(0, 3).toUpperCase(), score: 0 });
const game = (over: Partial<Game> = {}): Game => ({
  league: "football/nfl", id: "401", state: "pre", start: "2026-11-17T01:15Z", detail: "8:15 PM", period: 0, clock: "",
  home: team("Baltimore Ravens", "Baltimore", "Ravens"), away: team("Los Angeles Chargers", "Los Angeles", "Chargers"),
  preHomeWin: null, preDraw: null, total: null, spreadHome: null, liveHomeWin: null, ...over,
});

describe("the free exchange", () => {
  const events = parseKalshi(RAW);

  it("knows which series covers a league", () => {
    expect(kalshiSeries("football/nfl")).toBe("KXNFLGAME");
    expect(kalshiSeries("soccer/eng.1")).toBe("KXEPLGAME");
    expect(kalshiSeries("books/tennis_atp_finals")).toBe("KXATPMATCH");
    expect(kalshiSeries("books/mma_mixed_martial_arts")).toBe("KXUFCFIGHT");
    expect(kalshiSeries("books/handball_germany_bundesliga")).toBeNull();
    expect(kalshiSeries("../etc")).toBeNull();
  });

  it("reads its events and drops what is not trading", () => {
    expect(events.map((e) => e.ticker)).toEqual(["KXNFLGAME-26NOV16LACBAL", "KXNFLGAME-26NOV19INDHOU", "KXNFLGAME-26NOV22LARSEA", "KXNFLGAME-26NOV22ONEYYY"]);
    expect(events[0].day).toBe("2026-11-16");
    expect(parseKalshi(null)).toEqual([]);
    expect(parseKalshi({ events: "no" })).toEqual([]);
  });

  it("finds the game, telling the two Los Angeles teams apart", () => {
    const q = kalshiQuote(game(), events)!;
    expect(q.event.ticker).toBe("KXNFLGAME-26NOV16LACBAL");
    expect(q.home).toBeCloseTo(0.675 / 0.99, 6);
    expect(q.home + q.away).toBeCloseTo(1, 9);
    expect(q.draw).toBeNull();
    // The Rams are "Los Angeles R": not this game, and not the Chargers' either.
    const rams = game({ away: team("Los Angeles Rams", "Los Angeles", "Rams"), home: team("Seattle Seahawks", "Seattle", "Seahawks"), start: "2026-11-22T21:00Z" });
    expect(kalshiQuote(rams, events)?.event.ticker).toBe("KXNFLGAME-26NOV22LARSEA");
    expect(kalshiQuote(game({ away: team("Los Angeles Rams", "Los Angeles", "Rams") }), events)).toBeNull();
    // Right teams, wrong week.
    expect(kalshiQuote(game({ start: "2026-12-20T18:00Z" }), events)).toBeNull();
    // Nobody is quoting it: no price.
    expect(kalshiQuote(game({ home: team("Miami Dolphins", "Miami", "Dolphins"), away: team("Dallas Cowboys", "Dallas", "Cowboys"), start: "2026-11-22T18:00Z" }), events)).toBeNull();
  });

  it("becomes a book with the price to buy, and a link to its market", () => {
    const q = kalshiQuote(game(), events)!;
    expect(q.book.markets[0].outcomes).toEqual([
      { name: "Baltimore Ravens", price: -213, point: null, link: null },
      { name: "Los Angeles Chargers", price: 213, point: null, link: null },
    ]);
    expect(q.book.link).toBe("https://kalshi.com/markets/kxnflgame/game/kxnflgame-26nov16lacbal");
  });

  it("prices a game by itself when no sportsbook is on hand, before and during", () => {
    const g = game();
    const e = withKalshi(g, null, kalshiQuote(g, events))!;
    expect(e.books.map((b) => b.key)).toEqual(["kalshi"]);
    expect(withBooks(g, e).preHomeWin).toBeCloseTo(0.675 / 0.99, 6);
    expect(withBooks({ ...g, state: "in" }, e).liveHomeWin).toBeCloseTo(0.675 / 0.99, 6);
    expect(pricesFor(e, { market: "h2h", side: "away" })[0]).toMatchObject({ book: "kalshi", price: 213 });
    expect(withKalshi(g, null, null)).toBeNull();
  });

  it("replaces a stale copy among the books, keeps their link, and leads during play", () => {
    const g = game();
    const book = (key: string, home: number, away: number, link?: string) => ({ key, title: key, ...(link ? { link } : {}), markets: [{ key: "h2h", outcomes: [{ name: "Baltimore Ravens", price: home }, { name: "Los Angeles Chargers", price: away }] }] });
    const odds = parseOdds([{ id: "o1", commence_time: "2026-11-17T01:15:00Z", home_team: "Baltimore Ravens", away_team: "Los Angeles Chargers", bookmakers: [book("draftkings", -150, 130), book("fanduel", -145, 125), book("kalshi", -110, -110, "https://kalshi.com/markets/KXNFLGAME/pro-football/KXNFLGAME-26NOV16LACBAL")] }])[0];
    const e = withKalshi(g, odds, kalshiQuote(g, events, { home: odds.home, away: odds.away }))!;
    expect(e.books.filter((b) => b.key === "kalshi")).toHaveLength(1);
    expect(e.books.find((b) => b.key === "kalshi")!.markets[0].outcomes[0].price).toBe(-213);
    expect(e.books.find((b) => b.key === "kalshi")!.link).toBe("https://kalshi.com/markets/KXNFLGAME/pro-football/KXNFLGAME-26NOV16LACBAL");
    // Before the game the books' consensus stands; during it the exchange's fresher price leads.
    expect(withBooks(g, e).preHomeWin).toBeCloseTo(consensus(e).homeWin!, 9);
    expect(withBooks({ ...g, state: "in" }, e).liveHomeWin).toBeCloseTo(0.675 / 0.99, 6);
  });

  it("carries a draw, and matches a person by surname", () => {
    const soccer = parseKalshi({ events: [mk("KXUEFANLGAME-26NOV16ESTBUL", "Estonia vs Bulgaria", [["Estonia", "0.7200", "0.7300"], ["Bulgaria", "0.0400", "0.0500"], ["Tie", "0.2300", "0.2400"]])] });
    const g = gameOf("soccer_uefa_nations_league", parseOdds([{ id: "a".repeat(32), commence_time: "2026-11-16T17:00:00Z", home_team: "Estonia", away_team: "Bulgaria", bookmakers: [] }])[0], Date.parse("2026-11-16T18:00:00Z"));
    const q = kalshiQuote(g, soccer)!;
    expect(q.draw).toBeCloseTo(0.235 / 1.005, 6);
    expect(q.book.markets[0].outcomes.map((o) => o.name)).toEqual(["Estonia", "Bulgaria", "Draw"]);
    const tennis = parseKalshi({ events: [mk("KXATPMATCH-26NOV16MEDCOB", "Medvedev vs Cobolli", [["Medvedev", "0.7500", "0.7700"], ["Cobolli", "0.2300", "0.2500"]])] });
    const t = gameOf("tennis_atp_finals", parseOdds([{ id: "b".repeat(32), commence_time: "2026-11-16T19:30:00Z", home_team: "Daniil Medvedev", away_team: "Flavio Cobolli", bookmakers: [] }])[0], Date.parse("2026-11-16T12:00:00Z"));
    expect(kalshiQuote(t, tennis)?.home).toBeCloseTo(0.76, 2);
    // With the exchange's quote the match is priced even though no sportsbook has it.
    const priced = gameOf("tennis_atp_finals", withKalshi(t, parseOdds([{ id: "b".repeat(32), commence_time: "2026-11-16T19:30:00Z", home_team: "Daniil Medvedev", away_team: "Flavio Cobolli", bookmakers: [] }])[0], kalshiQuote(t, tennis))!, Date.parse("2026-11-16T12:00:00Z"));
    expect(priced.preHomeWin).toBeCloseTo(0.76, 2);
  });
});

import { kalshiGameOf, kalshiOutcome, kalshiSeriesFor, sameSide } from "@/lib/books/kalshi";
import { decodeRef, encodeRef, leagueOf, matchup } from "@/lib/sports/game";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { findRealGame, ticketForGame } from "@/lib/voice/live-game";

describe("sports only the exchange lists", () => {
  const keys = (said: string) => kalshiSeriesFor(said).map((s) => s.ticker);
  const NOW = Date.parse("2026-11-16T12:00:00Z");
  const darts = parseKalshi({
    events: [mk("KXDARTSMATCH-26NOV16LITHUM", "Littler vs Humphries", [["Luke Littler", "0.6200", "0.6400"], ["Luke Humphries", "0.3600", "0.3800"]])],
    milestones: [{ start_date: "2026-11-16T20:00:00Z", primary_event_tickers: ["KXDARTSMATCH-26NOV16LITHUM"] }],
  });
  const input = (text: string, friends: string[] = []) => ({ text, rules: parseVoiceBet(text, { me: "aj", friends }), me: "aj", friends });

  it("looks in the series the words point at, and never in leagues the scores feed covers", () => {
    expect(keys("Littler beats Humphries at darts tonight")).toEqual(["KXDARTSMATCH"]);
    expect(keys("Team Liquid wins their Valorant match")).toContain("KXVALORANTGAME");
    expect(keys("Alcaraz beats Sinner").sort()).toEqual(["KXATPMATCH", "KXBOXINGFIGHT", "KXUFCFIGHT", "KXWTAMATCH"]);
    expect(keys("Ireland beat France in the Six Nations")[0]).toBe("KXSIXNATIONSMATCH");
    expect(keys("Warriors beat the Spurs")).not.toContain("KXNBAGAME");
    expect(keys("I beat Sam at FIFA")).toEqual([]);
    expect(keys("G2 beat Vitality in Rocket League")).toContain("KXROCKETLEAGUEGAME");
    expect(keys("")).toEqual([]);
    for (const said of ["Littler beats Humphries at darts", "some esports match", "cricket tonight"]) expect(keys(said).length).toBeLessThanOrEqual(8);
  });

  it("reads start times and turns an event into a game with no score", () => {
    const g = kalshiGameOf(darts[0], NOW)!;
    expect(g.league).toBe("kalshi/kxdartsmatch");
    expect(g.id).toBe("kxdartsmatch-26nov16lithum");
    expect(g.state).toBe("pre");
    expect(g.noScore).toBe(true);
    expect(g.home.mascot).toBe("Littler");
    expect(g.preHomeWin).toBeCloseTo(0.63, 2);
    expect(kalshiGameOf(darts[0], Date.parse("2026-11-16T21:00:00Z"))!.state).toBe("in");
    expect(leagueOf(g.league)?.name).toBe("Darts");
    expect(matchup(g)).toBe("Luke Littler vs Luke Humphries");
    const ref = { league: g.league, id: g.id, first: "away" as const };
    expect(decodeRef(encodeRef(ref))).toEqual(ref);
    expect(decodeRef("kalshi/kxnotaseries:kxnotaseries-26nov16ab:home")).toBeNull();
    expect(decodeRef("kalshi/kxdartsmatch:12345:home")).toBeNull();
  });

  it("prices a tournament match whose ticker carries the tournament's first day", () => {
    const late = parseKalshi({
      events: [mk("KXDARTSMATCH-26NOV150800NASPKSED", "Aspinall vs Sedlacek", [["Nathan Aspinall", "0.5900", "0.7200"], ["Karel Sedlacek", "0.2800", "0.4200"]])],
      milestones: [{ start_date: "2026-11-17T22:45:00Z", primary_event_tickers: ["KXDARTSMATCH-26NOV150800NASPKSED"] }],
    });
    const g = kalshiGameOf(late[0], NOW)!;
    expect(late[0].day).toBe("2026-11-15");
    expect(g.start).toBe("2026-11-17T22:45:00Z");
    expect(kalshiQuote(g, late)?.book.markets[0].outcomes.map((o) => o.name)).toEqual(["Nathan Aspinall", "Karel Sedlacek"]);
  });

  it("builds a ticket by surname, and leaves a friendly game alone", () => {
    const games = darts.flatMap((e) => kalshiGameOf(e, NOW) ?? []);
    const i = input("Humphries beats Littler at darts tonight, loser buys a round");
    const m = findRealGame(i, games, NOW)!;
    const t = ticketForGame(i, m, m.game)!;
    expect(t.sides.map((s) => s.label)).toEqual(["Luke Humphries", "Luke Littler"]);
    expect(t.chance).toBeCloseTo(0.37, 2);
    expect(t.lines).toHaveLength(1);
    expect(t.event?.ref).toBe("kalshi/kxdartsmatch:kxdartsmatch-26nov16lithum:away");
    expect(findRealGame(input("Sam beats Rishi at darts tonight"), games, NOW)).toBeNull();
    expect(findRealGame(input("Littler beats me at pool", ["Littler"]), games, NOW)).toBeNull();
  });

  it("reads a decided event and says who won", () => {
    const done = (results: [string, string][]) => parseKalshi({ event: { event_ticker: "KXDARTSMATCH-26NOV16LITHUM", series_ticker: "KXDARTSMATCH", title: "x" }, markets: results.map(([name, result]) => ({ yes_sub_title: name, status: "finalized", result })) })[0];
    const e = done([["Luke Littler", "yes"], ["Luke Humphries", "no"]]);
    expect(e.decided).toBe(true);
    expect(kalshiOutcome(e)).toEqual({ winner: "Luke Littler", draw: false });
    expect(kalshiGameOf(e, NOW)).toBeNull();
    expect(kalshiOutcome(done([["Estonia", "no"], ["Bulgaria", "no"], ["Tie", "yes"]]))).toEqual({ winner: null, draw: true });
    // Two winners, or none: not a result to act on.
    expect(kalshiOutcome(done([["A", "yes"], ["B", "yes"]]))).toBeNull();
    expect(kalshiOutcome(done([["A", "no"], ["B", "no"]]))).toBeNull();
    expect(kalshiOutcome(darts[0])).toBeNull();
  });

  it("matches a result's name to the name on the bet", () => {
    expect(sameSide("Medvedev", "Daniil Medvedev")).toBe(true);
    expect(sameSide("Daniil Medvedev", "Daniil Medvedev")).toBe(true);
    expect(sameSide("Los Angeles C", "Los Angeles Chargers")).toBe(false);
    expect(sameSide("Luke Littler", "Luke Humphries")).toBe(false);
    expect(sameSide("", "x")).toBe(false);
  });
});

import { above, curvesFor, evenLine, kalshiLadderSeries, marginCurve, parseLadders, totalCurve } from "@/lib/books/kalshi";
import { compute } from "@/lib/advisor/compute";

describe("the exchange's spread and total ladders", () => {
  const rung = (sub: string, strike: number, bid: string, ask: string, status = "active") => ({ yes_sub_title: sub, floor_strike: strike, strike_type: "greater", yes_bid_dollars: bid, yes_ask_dollars: ask, status });
  const TOTALS = parseLadders({ events: [{ event_ticker: "KXNFLTOTAL-26NOV16LACBAL", markets: [rung("Over 36.5 points", 36.5, "0.6400", "0.6600"), rung("Over 38.5 points", 38.5, "0.5200", "0.5400"), rung("Over 40.5 points", 40.5, "0.4000", "0.4200"), rung("Over 42.5 points", 42.5, "0.3000", "0.3200"), rung("Over 60.5 points", 60.5, "0.0000", "0.9000"), rung("Over 44.5 points", 44.5, "0.2", "0.22", "closed")] }] });
  const SPREADS = parseLadders({ events: [{ event_ticker: "KXNFLSPREAD-26NOV16LACBAL", markets: [
    rung("Baltimore wins by over 1.5 points", 1.5, "0.6000", "0.6200"), rung("Baltimore wins by over 4.5 points", 4.5, "0.4900", "0.5100"), rung("Baltimore wins by over 7.5 points", 7.5, "0.3500", "0.3700"),
    rung("Los Angeles C wins by over 1.5 points", 1.5, "0.2900", "0.3100"), rung("Los Angeles C wins by over 4.5 points", 4.5, "0.2000", "0.2200"),
  ] }, { event_ticker: "KXNFLSPREAD-26NOV19INDHOU", markets: [rung("Houston wins by over 1.5 points", 1.5, "0.5", "0.52"), rung("Houston wins by over 3.5 points", 3.5, "0.4", "0.42"), rung("Houston wins by over 6.5 points", 6.5, "0.3", "0.32")] }] });

  it("knows which leagues have ladders", () => {
    expect(kalshiLadderSeries("football/nfl")).toEqual({ spread: "KXNFLSPREAD", total: "KXNFLTOTAL" });
    expect(kalshiLadderSeries("books/basketball_nba")?.total).toBe("KXNBATOTAL");
    expect(kalshiLadderSeries("books/tennis_atp_finals")).toBeNull();
  });

  it("reads a total ladder as a curve and prices any number on it", () => {
    const c = totalCurve(TOTALS[0]);
    // The rung nobody is quoting and the closed one are gone.
    expect(c.map((r) => r.x)).toEqual([36.5, 38.5, 40.5, 42.5]);
    expect(above(c, 38.5)).toBeCloseTo(0.53, 6);
    expect(above(c, 39.5)).toBeCloseTo(0.47, 6);
    expect(above(c, 30)).toBeNull();
    expect(above(c, 50)).toBeNull();
    expect(above(null, 40)).toBeNull();
    expect(evenLine(c)).toEqual({ x: 38.5, p: expect.closeTo(0.53, 6) });
  });

  it("reads both teams' spread rungs as one margin curve from the home side", () => {
    const home = (n: string) => n === "Baltimore";
    const away = (n: string) => n === "Los Angeles C";
    const m = marginCurve(SPREADS[0], home, away);
    expect(m.map((r) => r.x)).toEqual([-4.5, -1.5, 1.5, 4.5, 7.5]);
    // The Chargers winning by over 4.5 at 21% is the Ravens' margin above -4.5 at 79%.
    expect(above(m, -4.5)).toBeCloseTo(0.79, 6);
    expect(above(m, 4.5)).toBeCloseTo(0.5, 6);
    expect(evenLine(m)?.x).toBe(4.5);
  });

  it("lays the ladders over a game: a spread, a total, Kalshi's own prices, and any asked number", () => {
    const g = game();
    const q = kalshiQuote(g, parseKalshi(RAW))!;
    const curves = curvesFor(g, q, SPREADS, TOTALS);
    expect(curves.total?.length).toBe(4);
    expect(curves.margin?.length).toBe(5);
    const e = withKalshi(g, null, q, curves)!;
    const kalshi = e.books[0];
    expect(kalshi.markets.map((m) => m.key)).toEqual(["h2h", "totals", "spreads"]);
    expect(kalshi.markets[1].outcomes.map((o) => `${o.name} ${o.point} ${o.price}`)).toEqual(["Over 38.5 -117", "Under 38.5 108"]);
    expect(kalshi.markets[2].outcomes.map((o) => `${o.name} ${o.point}`)).toEqual(["Baltimore Ravens -4.5", "Los Angeles Chargers 4.5"]);
    const priced = withBooks(g, e);
    expect(priced.total).toBe(38.5);
    expect(priced.totalOverP).toBeCloseTo(0.53, 2);
    expect(priced.spreadHome).toBe(-4.5);
    expect(priced.curves?.margin?.length).toBe(5);

    // A ticket with numbers the user asked for is priced off the ladder, from either side.
    const input = (text: string) => ({ text, rules: parseVoiceBet(text, { me: "aj", friends: [] }), me: "aj", friends: [] });
    const ticket = (text: string) => { const i = input(text); return ticketForGame(i, findRealGame(i, [priced], Date.parse("2026-11-16T12:00:00Z"))!, priced)!; };
    const ravens = ticket("Ravens beat the Chargers by 8 or more tonight");
    expect(ravens.lines.find((l) => l.market_type === "spread" && !l.suggested)!.sides[0].chance).toBeCloseTo(0.36, 6);
    const chargers = ticket("Chargers beat the Ravens by 2 or more tonight");
    expect(chargers.lines.find((l) => l.market_type === "spread" && !l.suggested)!.sides[0].chance).toBeCloseTo(0.3, 6);
    const over = ticket("over 40.5 in the Ravens Chargers game tonight");
    expect(over.lines.find((l) => l.market_type === "over_under" && !l.suggested)!.sides[0].chance).toBeCloseTo(0.41, 6);

    // The advisor reads the same ladder.
    expect(compute("Do the Ravens win by more than a touchdown?", priced, [])!.chance).toBeCloseTo(0.36, 6);
    expect(compute("over 40.5?", priced, [])!.line).toMatch(/Kalshi's ladder for this game puts it at about 41%/);
    expect(compute("over 55?", priced, [])).toBeNull();
  });

  it("does not take another game's ladder", () => {
    const g = game();
    const q = kalshiQuote(g, parseKalshi(RAW))!;
    expect(curvesFor(g, q, [SPREADS[1]], [])).toEqual({ total: null, margin: null });
  });
});

import { boardOf } from "@/lib/books/odds";

describe("fair price while a game is being played", () => {
  it("is the exchange's fresh price for who wins, and the books' before the start", () => {
    const g = game();
    const book = (key: string) => ({ key, title: key, markets: [{ key: "h2h", outcomes: [{ name: "Baltimore Ravens", price: -150 }, { name: "Los Angeles Chargers", price: 130 }] }] });
    const odds = parseOdds([{ id: "o1", commence_time: "2026-11-17T01:15:00Z", home_team: "Baltimore Ravens", away_team: "Los Angeles Chargers", bookmakers: [book("draftkings"), book("fanduel"), book("betmgm")] }])[0];
    const e = withKalshi(g, odds, kalshiQuote(g, parseKalshi(RAW), { home: odds.home, away: odds.away }))!;
    const fair = (now: string) => boardOf([e], Date.parse(now))[0].picks.find((p) => p.id === "o1:h2h:home")!.fair!;
    expect(fair("2026-11-16T20:00:00Z")).toBeGreaterThan(0.57);
    expect(fair("2026-11-16T20:00:00Z")).toBeLessThan(0.62);
    expect(fair("2026-11-17T02:00:00Z")).toBeCloseTo(0.675 / 0.99, 6);
  });
});

describe("stale prices during a live game", () => {
  it("compares only books that just changed their prices, and the exchange", () => {
    const g = game();
    const at = Date.parse("2026-11-17T02:00:00Z");
    const book = (key: string, home: number, away: number, ago: number) => ({ key, title: key, last_update: new Date(at - ago).toISOString(), markets: [{ key: "h2h", outcomes: [{ name: "Baltimore Ravens", price: home }, { name: "Los Angeles Chargers", price: away }] }] });
    // DraftKings changed 30 seconds ago; FanDuel and BetMGM still show their pre-game prices from ten minutes back.
    const odds = parseOdds([{ id: "o1", commence_time: "2026-11-17T01:15:00Z", home_team: "Baltimore Ravens", away_team: "Los Angeles Chargers", bookmakers: [book("draftkings", -240, 190, 30_000), book("fanduel", -150, 400, 600_000), book("betmgm", -150, 380, 600_000)] }])[0];
    const e = withKalshi(g, odds, kalshiQuote(g, parseKalshi(RAW), { home: odds.home, away: odds.away }))!;
    const live = boardOf([e], at)[0];
    const away = live.picks.find((p) => p.id === "o1:h2h:away")!;
    expect(away.prices.map((p) => p.book).sort()).toEqual(["draftkings", "kalshi"]);
    expect(away.prices[0].price).toBeLessThan(300);
    expect(live.books).toBe(2);
    // Before the start every book counts.
    const pre = boardOf([e], Date.parse("2026-11-16T20:00:00Z"))[0];
    expect(pre.picks.find((p) => p.id === "o1:h2h:away")!.prices[0].book).toBe("fanduel");
    expect(pre.books).toBe(4);
  });
});
