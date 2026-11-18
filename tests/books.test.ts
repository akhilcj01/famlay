import { describe, expect, it } from "vitest";
import { american, consensus, isState, linkFor, localize, matchEvent, parseOdds, pricesFor, withBooks } from "@/lib/books/odds";
import { rowsFor } from "@/lib/books/rows";
import { bookEvents, booksOn } from "@/lib/books/feed";
import type { Game } from "@/lib/sports/game";

const book = (key: string, title: string, home: number, away: number, total: number, spread: number, extra: Record<string, unknown> = {}) => ({
  key,
  title,
  ...extra,
  markets: [
    { key: "h2h", outcomes: [{ name: "San Antonio Spurs", price: home }, { name: "Golden State Warriors", price: away }] },
    { key: "totals", outcomes: [{ name: "Over", price: -110, point: total }, { name: "Under", price: -110, point: total }] },
    { key: "spreads", outcomes: [{ name: "San Antonio Spurs", price: -110, point: spread }, { name: "Golden State Warriors", price: -110, point: -spread }] },
    { key: "player_points", outcomes: [{ name: "Over", price: -115, point: 24.5 }, { name: "Under", price: -105, point: 24.5 }] },
  ],
});
const RAW = [
  {
    id: "e1",
    commence_time: "2026-11-16T01:00:00Z",
    home_team: "San Antonio Spurs",
    away_team: "Golden State Warriors",
    bookmakers: [
      book("draftkings", "DraftKings", -240, 198, 228.5, -6.5, { link: "https://sportsbook.draftkings.com/event/1" }),
      book("fanduel", "FanDuel", -230, 190, 229.5, -6, { link: "javascript:alert(1)" }),
      book("kalshi", "Kalshi", -225, 205, 228.5, -6.5),
      // A broken book: both sides plus money. Ignored by the consensus, still listed as a price.
      book("betrivers", "BetRivers", 150, 400, 240, -1),
      book("bovada", "Bovada", -400, 900, 228.5, -6.5),
      { key: "empty", title: "Empty", markets: [] },
    ],
  },
  { id: "e2", commence_time: "2026-11-16T03:00:00Z", home_team: "Los Angeles Lakers", away_team: "Boston Celtics", bookmakers: [] },
  { id: "", home_team: "x", away_team: "y" },
];

const team = (name: string, location: string, mascot: string) => ({ name, short: mascot, mascot, location, abbr: mascot.slice(0, 3).toUpperCase(), score: 0 });
const game = (over: Partial<Game> = {}): Game => ({
  league: "basketball/nba", id: "401", state: "pre", start: "2026-11-16T01:00Z", detail: "8:00 PM", period: 0, clock: "",
  home: team("San Antonio Spurs", "San Antonio", "Spurs"), away: team("Golden State Warriors", "Golden State", "Warriors"),
  preHomeWin: 0.6, preDraw: null, total: 230, spreadHome: -4.5, liveHomeWin: null, ...over,
});

describe("sportsbook odds", () => {
  const events = parseOdds(RAW);

  it("reads the provider's list and drops what is malformed", () => {
    expect(events.map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(events[0].books.map((b) => b.key)).toEqual(["draftkings", "fanduel", "kalshi", "betrivers"]);
    expect(events[0].books[0].markets.map((m) => m.key)).toEqual(["h2h", "totals", "spreads"]);
    expect(parseOdds(null)).toEqual([]);
    expect(parseOdds({ message: "quota" })).toEqual([]);
  });

  it("only keeps https links", () => {
    expect(events[0].books[0].link).toBe("https://sportsbook.draftkings.com/event/1");
    expect(events[0].books[1].link).toBeNull();
    // A link that needs the bettor's state is kept as a template and filled in per person.
    const mgm = parseOdds([{ id: "s", home_team: "A", away_team: "B", bookmakers: [{ key: "betmgm", title: "BetMGM", link: "https://sports.{state}.betmgm.com/en/sports", markets: [{ key: "h2h", outcomes: [{ name: "A", price: -110, link: "https://sports.{state}.betmgm.com/en/sports?options=1" }, { name: "B", price: -110, link: "https://x.test/{other}" }] }] }] }]);
    expect(mgm[0].books[0].link).toBe("https://sports.{state}.betmgm.com/en/sports");
    expect(mgm[0].books[0].markets[0].outcomes[1].link).toBeNull();
    expect(localize(mgm, "NJ")[0].books[0].link).toBe("https://sports.nj.betmgm.com/en/sports");
    expect(localize(mgm, "NJ")[0].books[0].markets[0].outcomes[0].link).toBe("https://sports.nj.betmgm.com/en/sports?options=1");
    // No state, or something that is not one: no link rather than a dead one.
    expect(localize(mgm, null)[0].books[0].link).toBeNull();
    expect(localize(mgm, "evil.com/")[0].books[0].link).toBeNull();
    expect(linkFor("https://sportsbook.draftkings.com/event/1", null)).toBe("https://sportsbook.draftkings.com/event/1");
    expect(isState("NJ")).toBe(true);
    expect(isState("nj")).toBe(false);
  });

  it("finds the game's event by both teams and the start time", () => {
    expect(matchEvent(game(), events)?.id).toBe("e1");
    expect(matchEvent(game({ start: "2026-11-20T01:00Z" }), events)).toBeNull();
    expect(matchEvent(game({ home: team("Golden State Warriors", "Golden State", "Warriors"), away: team("San Antonio Spurs", "San Antonio", "Spurs") }), events)).toBeNull();
    expect(matchEvent(game({ home: team("Los Angeles Lakers", "Los Angeles", "Lakers"), away: team("Boston Celtics", "Boston", "Celtics"), start: "2026-11-16T03:00Z" }), events)?.id).toBe("e2");
  });

  it("takes each book's margin out and uses the middle book", () => {
    const c = consensus(events[0]);
    expect(c.books).toBe(3);
    expect(c.homeWin).toBeGreaterThan(0.66);
    expect(c.homeWin).toBeLessThan(0.69);
    expect(c.total).toBe(228.5);
    expect(c.spreadHome).toBe(-6.5);
    expect(c.totalOverP).toBeCloseTo(0.5, 6);
    expect(c.spreadHomeP).toBeCloseTo(0.5, 6);
  });

  it("lays the books over the game: the posted line before, the live chance during", () => {
    const pre = withBooks(game(), events[0]);
    expect(pre.preHomeWin).toBeCloseTo(consensus(events[0]).homeWin!, 6);
    expect(pre.total).toBe(228.5);
    const live = withBooks(game({ state: "in" }), events[0]);
    expect(live.preHomeWin).toBe(0.6);
    expect(live.liveHomeWin).toBeCloseTo(consensus(events[0]).homeWin!, 6);
    // One book is not a consensus, and no event changes nothing.
    expect(withBooks(game(), events[1])).toEqual(game());
    expect(withBooks(game(), null)).toEqual(game());
  });

  it("lists prices best for the bettor first", () => {
    expect(pricesFor(events[0], { market: "h2h", side: "away" }).map((p) => p.book)).toEqual(["betrivers", "kalshi", "draftkings", "fanduel"]);
    expect(pricesFor(events[0], { market: "h2h", side: "home" })[1].book).toBe("kalshi");
    // The over wants the lowest total, the under the highest.
    expect(pricesFor(events[0], { market: "totals", side: "over" })[0].point).toBe(228.5);
    expect(pricesFor(events[0], { market: "totals", side: "under" })[0].point).toBe(240);
    // A spread wants the most points.
    expect(pricesFor(events[0], { market: "spreads", side: "home" })[0].point).toBe(-1);
    expect(pricesFor(events[0], { market: "spreads", side: "away" })[0].point).toBe(6.5);
    expect(pricesFor(events[0], { market: "h2h", side: "draw" })).toEqual([]);
    expect(pricesFor(events[0], { market: "h2h", side: "home" })[1].link).toBeNull();
  });

  it("builds the bet page rows from the first side's view", () => {
    const rows = rowsFor(game(), events[0], "away");
    expect(rows.map((r) => r.label)).toEqual(["Warriors to win", "Spurs to win", "Over", "Under", "Warriors spread", "Spurs spread"]);
    expect(rowsFor(game(), events[1], "home")).toEqual([]);
  });

  it("writes prices with a real minus sign", () => {
    expect(american(145)).toBe("+145");
    expect(american(-110)).toBe("−110");
  });

  it("does nothing without a key", async () => {
    expect(booksOn()).toBe(false);
    expect(await bookEvents("basketball/nba")).toEqual([]);
  });
});

import { boardOf, decimalToAmerican, fairFor, parlayOf } from "@/lib/books/odds";

describe("the lines board and parlays", () => {
  const second = {
    id: "e9", commence_time: "2026-11-16T03:00:00Z", home_team: "Los Angeles Lakers", away_team: "Boston Celtics",
    bookmakers: [
      { key: "draftkings", title: "DraftKings", markets: [{ key: "h2h", outcomes: [{ name: "Los Angeles Lakers", price: 120 }, { name: "Boston Celtics", price: -140 }] }] },
      { key: "fanduel", title: "FanDuel", markets: [{ key: "h2h", outcomes: [{ name: "Los Angeles Lakers", price: 130 }, { name: "Boston Celtics", price: -150 }] }] },
    ],
  };
  const board = boardOf(parseOdds([RAW[0], second, RAW[1]]), Date.parse("2026-11-16T02:00:00Z"));
  const pick = (id: string) => board.flatMap((e) => e.picks).find((p) => p.id === id)!;

  it("lays out each game with the usual numbers and drops games nobody prices", () => {
    expect(board.map((e) => e.id)).toEqual(["e1", "e9"]);
    expect(board[0].live).toBe(true);
    expect(board[1].live).toBe(false);
    expect(board[0].picks.map((p) => p.label)).toEqual(["Golden State Warriors", "San Antonio Spurs", "Over 228.5", "Under 228.5", "Golden State Warriors +6.5", "San Antonio Spurs −6.5"]);
    // Only the books at that exact number are listed for it.
    expect(pick("e1:totals:over").prices.map((p) => p.book).sort()).toEqual(["draftkings", "kalshi"]);
    expect(pick("e1:h2h:away").prices[0].book).toBe("betrivers");
  });

  it("works out a fair chance with the margin out", () => {
    const e = parseOdds(RAW)[0];
    const home = fairFor(e, { market: "h2h", side: "home" }, null)!;
    const away = fairFor(e, { market: "h2h", side: "away" }, null)!;
    expect(home + away).toBeGreaterThan(0.97);
    expect(home + away).toBeLessThan(1.03);
    expect(fairFor(e, { market: "totals", side: "over" }, 228.5)).toBeCloseTo(0.5, 6);
    expect(fairFor(e, { market: "totals", side: "over" }, 300)).toBeNull();
  });

  it("prices a parlay at every book that has all the legs, best first", () => {
    const p = parlayOf([pick("e1:h2h:away"), pick("e9:h2h:home")]);
    // Only DraftKings and FanDuel price both games.
    expect(p.books.map((b) => b.book)).toEqual(["fanduel", "draftkings"]);
    expect(p.books[0].decimal).toBeCloseTo(2.9 * 2.3, 6);
    expect(p.books[1].decimal).toBeCloseTo(2.98 * 2.2, 6);
    expect(p.books[0].price).toBe(567);
    expect(p.sameGame).toBe(false);
    expect(p.fair).toBeCloseTo(pick("e1:h2h:away").fair! * pick("e9:h2h:home").fair!, 9);
    expect(p.edge).toBeCloseTo(p.books[0].decimal * p.fair! - 1, 9);
    // A parlay cannot be opened pre-filled; a single pick keeps its link.
    expect(p.books[0].link).toBeNull();
    expect(parlayOf([pick("e1:h2h:home")]).books.find((b) => b.book === "draftkings")?.link).toBe("https://sportsbook.draftkings.com/event/1");
  });

  it("flags two legs from one game and handles nothing picked", () => {
    expect(parlayOf([pick("e1:h2h:home"), pick("e1:totals:over")]).sameGame).toBe(true);
    expect(parlayOf([])).toEqual({ books: [], fair: null, sameGame: false, edge: null });
    expect(decimalToAmerican(2.5)).toBe(150);
    expect(decimalToAmerican(1.5)).toBe(-200);
  });
});

import { findRealGame, ticketForGame } from "@/lib/voice/live-game";
import { parseVoiceBet } from "@/lib/voice/fallback";

describe("what real data broke", () => {
  const input = (text: string) => ({ text, rules: parseVoiceBet(text, { me: "aj", friends: [] }), me: "aj", friends: [] });
  const ticket = (text: string, g: Game) => {
    const i = input(text);
    const m = findRealGame(i, [g], Date.parse("2026-11-15T12:00:00Z"))!;
    return ticketForGame(i, m, g)!;
  };

  it("reads a double negative as backing the named team", () => {
    expect(ticket("no way the Spurs lose tonight", game()).sides[0].label).toBe("Spurs");
    expect(ticket("the Spurs won't lose tonight", game()).sides[0].label).toBe("Spurs");
    expect(ticket("no way the Spurs win tonight", game()).sides[0].label).toBe("Warriors");
    expect(ticket("the Spurs lose tonight", game()).sides[0].label).toBe("Warriors");
    expect(ticket("Spurs win tonight", game()).sides[0].label).toBe("Spurs");
  });

  it("reads the winner off the spread when no price to win is posted", () => {
    const t = ticket("Spurs win tonight", game({ preHomeWin: null, spreadHome: -35.5 }));
    expect(t.chance).toBeGreaterThan(0.99 - 0.01);
    expect(t.reasoning).toMatch(/read off the 35.5-point spread/);
    const close = ticket("Spurs win tonight", game({ preHomeWin: null, spreadHome: -3 }));
    expect(close.chance).toBeGreaterThan(0.55);
    expect(close.chance).toBeLessThan(0.65);
    // Nothing posted at all still starts even.
    expect(ticket("Spurs win tonight", game({ preHomeWin: null, spreadHome: null })).chance).toBeCloseTo(0.5, 6);
  });

  it("prices a posted line at the books' chance, not a coin flip, and matches St to State", () => {
    const t = ticket("Spurs win tonight", game({ totalOverP: 0.56, spreadHomeP: 0.31 }));
    const total = t.lines.find((l) => l.market_type === "over_under")!;
    const spread = t.lines.find((l) => l.market_type === "spread")!;
    expect(total.sides[0].chance).toBeCloseTo(0.56, 6);
    expect(spread.sides[0].chance).toBeCloseTo(0.31, 6);
    const away = ticket("Warriors win tonight", game({ spreadHomeP: 0.31 }));
    expect(away.lines.find((l) => l.market_type === "spread")!.sides[0].chance).toBeCloseTo(0.69, 6);
    const ev = parseOdds([{ id: "x", commence_time: "2026-11-16T01:00:00Z", home_team: "Maryland Terrapins", away_team: "Alcorn St Braves", bookmakers: [] }]);
    expect(matchEvent(game({ home: team("Maryland Terrapins", "Maryland", "Terrapins"), away: team("Alcorn State Braves", "Alcorn State", "Braves") }), ev)?.id).toBe("x");
  });
});

import { matchGame } from "@/lib/sports/game";

describe("matching a school by its full name", () => {
  const college = (id: string, home: string, away: string): Game => game({ league: "basketball/mens-college-basketball", id, home: { name: `${home} Team`, short: home, mascot: "Team", location: home, abbr: "", score: 0 }, away: { name: `${away} Squad`, short: away, mascot: "Squad", location: away, abbr: "", score: 0 } });
  const slate = [college("1", "Washington", "Idaho"), college("2", "George Washington", "Franklin"), college("3", "Washington State", "Utah")];
  const now = Date.parse("2026-11-15T12:00:00Z");

  it("takes the longest name that fits, and gives up when two fit equally", () => {
    expect(matchGame("George Washington wins today", slate, now)?.game.id).toBe("2");
    expect(matchGame("Washington State wins today", slate, now)?.game.id).toBe("3");
    expect(matchGame("Idaho wins today", slate, now)?.game.id).toBe("1");
    expect(matchGame("Miami wins today", [college("4", "Miami", "Duke"), college("5", "Miami", "Yale")], now)).toBeNull();
  });
});

import { whenSaid } from "@/lib/sports/game";

describe("time words and second teams", () => {
  // Monday 16 November 2026, 3pm on the east coast.
  const now = Date.parse("2026-11-16T20:00:00Z");
  const nba = (id: string, home: [string, string], away: [string, string], start: string, state: Game["state"] = "pre"): Game => game({ id, state, start, home: team(`${home[0]} ${home[1]}`, home[0], home[1]), away: team(`${away[0]} ${away[1]}`, away[0], away[1]) });
  const slate = [
    nba("1", ["Boston", "Celtics"], ["Orlando", "Magic"], "2026-11-17T00:10Z"),
    nba("2", ["Washington", "Wizards"], ["Memphis", "Grizzlies"], "2026-11-17T00:00Z"),
    nba("3", ["Boston", "Celtics"], ["Chicago", "Bulls"], "2026-11-19T00:30Z"),
    nba("4", ["Denver", "Nuggets"], ["Phoenix", "Suns"], "2026-11-16T19:00Z", "in"),
  ];

  it("reads when the game is said to be", () => {
    expect(whenSaid("Celtics won last night", now)).toEqual({ past: true });
    expect(whenSaid("they beat them yesterday", now)).toEqual({ past: true });
    expect(whenSaid("Celtics win", now)).toBeNull();
    const tonight = whenSaid("Celtics win tonight", now);
    expect(tonight && !tonight.past && tonight.days).toEqual([0]);
    const wed = whenSaid("Celtics win on Wednesday", now);
    expect(wed && !wed.past && wed.days).toEqual([2]);
    const mon = whenSaid("Chargers win Monday night", now);
    expect(mon && !mon.past && mon.days).toEqual([0]);
    const sun = whenSaid("Giants win on Sunday", now);
    expect(sun && !sun.past && sun.days).toEqual([6]);
    const weekend = whenSaid("who wins this weekend", now);
    expect(weekend && !weekend.past && weekend.days).toEqual([5, 6]);
    expect(whenSaid("Celtics win tomorrow", now)).toMatchObject({ past: false, days: [1] });
  });

  it("links the game on the day that was said, not just the next one", () => {
    expect(matchGame("Celtics win tonight", slate, now)?.game.id).toBe("1");
    expect(matchGame("Celtics win on Wednesday", slate, now)?.game.id).toBe("3");
    expect(matchGame("Celtics win", slate, now)?.game.id).toBe("1");
    expect(matchGame("Celtics win on Friday", slate, now)).toBeNull();
    expect(matchGame("Celtics won last night", slate, now)).toBeNull();
    // A game being played counts as tonight.
    expect(matchGame("Nuggets win tonight", slate, now)?.game.id).toBe("4");
    expect(matchGame("Nuggets win tomorrow", slate, now)).toBeNull();
  });

  it("does not link a game when a second team is named that is not in it", () => {
    expect(matchGame("Celtics beat the Lakers tonight", slate, now)).toBeNull();
    expect(matchGame("Celtics beat the Magic tonight", slate, now)?.game.id).toBe("1");
    expect(matchGame("Celtics beat the Bulls", slate, now)?.game.id).toBe("3");
    expect(matchGame("the Celtics cover tonight", slate, now)?.game.id).toBe("1");
  });
});

import { wholePcts } from "@/lib/odds/american";

describe("whole percentages", () => {
  it("always add up to 100 and never show zero", () => {
    expect(wholePcts([0.505, 0.495])).toEqual([51, 49]);
    expect(wholePcts([0.195, 0.805])).toEqual([20, 80]);
    expect(wholePcts([0.5, 0.5])).toEqual([50, 50]);
    expect(wholePcts([0.265, 0.45, 0.285])).toEqual([27, 45, 28]);
    expect(wholePcts([0.999, 0.001])).toEqual([99, 1]);
    expect(wholePcts([0.96, 0.002, 0.038])).toEqual([96, 1, 3]);
    for (const p of [[0.333, 0.333, 0.334], [0.7, 0.3], [0.1234, 0.8766], [0.01, 0.01, 0.98]]) expect(wholePcts(p).reduce((a, b) => a + b, 0)).toBe(100);
    expect(wholePcts([0, 0])).toEqual([0, 0]);
  });
});

import { pctOf } from "@/lib/odds/american";

describe("one side's percentage", () => {
  it("pairs with the other side's to make 100, halves included", () => {
    for (const p of [0.195, 0.505, 0.5, 0.165, 0.235, 0.7, 0.123456, 0.985, 0.015, 0.995]) expect(pctOf(p) + pctOf(1 - p)).toBe(100);
    expect(pctOf(0.195)).toBe(20);
    expect(pctOf(0.805)).toBe(80);
    expect(pctOf(0.999)).toBe(99);
    expect(pctOf(0)).toBe(1);
    expect(pctOf(Number.NaN)).toBe(50);
  });
});

import { buildParlays, parlayAsk } from "@/lib/books/parlay-builder";

describe("building a parlay", () => {
  const ev = (id: string, home: string, away: string, prices: Record<string, [number, number]>, start = "2026-11-17T01:00:00Z") => ({ id, commence_time: start, home_team: home, away_team: away, bookmakers: Object.entries(prices).map(([key, [h, a]]) => ({ key, title: key, markets: [{ key: "h2h", outcomes: [{ name: home, price: h }, { name: away, price: a }] }] })) });
  const now = Date.parse("2026-11-16T20:00:00Z");
  // Three close games. FanDuel is generous on one side of each; DraftKings and BetMGM are standard.
  const board = boardOf(parseOdds([
    ev("a".repeat(32), "Boston Celtics", "Orlando Magic", { draftkings: [-115, -105], betmgm: [-112, -108], fanduel: [-118, 112] }),
    ev("b".repeat(32), "Denver Nuggets", "Phoenix Suns", { draftkings: [-110, -110], betmgm: [-108, -112], fanduel: [110, -130] }),
    ev("c".repeat(32), "Miami Heat", "Houston Rockets", { draftkings: [-105, -115], betmgm: [-108, -112], fanduel: [-125, 115] }),
    ev("d".repeat(32), "Los Angeles Lakers", "Utah Jazz", { draftkings: [-900, 600], betmgm: [-850, 575], fanduel: [-950, 620] }),
    ev("f".repeat(32), "New York Knicks", "Atlanta Hawks", { draftkings: [-250, 200], betmgm: [-240, 195], fanduel: [-235, 190], novig: [-212, 208] }),
    ev("9".repeat(32), "Dallas Mavericks", "Sacramento Kings", { draftkings: [-200, 165], betmgm: [-195, 160], fanduel: [-190, 158], novig: [-172, 168] }),
    ev("e".repeat(32), "Chicago Bulls", "Detroit Pistons", { draftkings: [-110, -110], betmgm: [-110, -110], fanduel: [120, 120] }, "2026-11-16T19:00:00Z"),
  ]), now);

  it("picks one leg per game at one book, where that book pays fair or better", () => {
    const [best] = buildParlays(board, { legs: 3, style: "balanced" });
    expect(best.book).toBe("fanduel");
    expect(best.legs.map((l) => l.pick.label).sort()).toEqual(["Denver Nuggets", "Houston Rockets", "Orlando Magic"]);
    expect(new Set(best.legs.map((l) => l.event.id)).size).toBe(3);
    for (const l of best.legs) expect(l.edge).toBeGreaterThan(0.03);
    // The chance is the product of the legs' fair chances, and the price is what that one book pays.
    expect(best.chance).toBeCloseTo(best.legs.reduce((a, l) => a * l.pick.fair!, 1), 12);
    expect(best.chance).toBeGreaterThan(0.1);
    expect(best.chance).toBeLessThan(0.16);
    expect(best.decimal).toBeCloseTo(2.12 * 2.1 * 2.15, 6);
    expect(best.edge).toBeCloseTo(best.decimal * best.chance - 1, 12);
    expect(best.edge).toBeGreaterThan(0.1);
  });

  it("leaves out games under way, lopsided lines for a balanced ask, and absurd prices", () => {
    const ids = buildParlays(board, { legs: 3, take: 10 }).flatMap((p) => p.legs.map((l) => l.event.id));
    expect(ids).not.toContain("e".repeat(32));
    expect(ids).not.toContain("d".repeat(32));
    // "Safer" draws from favourites, at a book whose price is close to fair (here an exchange), but
    // never a 9-to-1 favourite: every book takes too big a cut on those.
    const safer = buildParlays(board, { legs: 2, style: "safer", take: 10 });
    expect(safer.length).toBeGreaterThan(0);
    expect(safer[0].legs.map((l) => l.pick.label).sort()).toEqual(["Dallas Mavericks", "New York Knicks"]);
    expect(safer[0].chance).toBeGreaterThan(0.4);
    expect(safer.some((p) => p.legs.some((l) => l.pick.label === "Los Angeles Lakers"))).toBe(false);
    expect(buildParlays(board, { legs: 2, style: "longshot", take: 10 }).every((p) => p.legs.every((l) => (l.pick.fair ?? 1) <= 0.42))).toBe(true);
  });

  it("says so when there are not enough legs, and never repeats the same parlay", () => {
    expect(buildParlays(board.slice(0, 1), { legs: 3 })).toEqual([]);
    expect(buildParlays([], { legs: 2 })).toEqual([]);
    const all = buildParlays(board, { legs: 2, take: 10 });
    const keys = all.map((p) => p.legs.map((l) => l.pick.id).sort().join("|"));
    expect(new Set(keys).size).toBe(keys.length);
    for (let k = 1; k < all.length; k++) expect(all[k - 1].edge).toBeGreaterThanOrEqual(all[k].edge);
  });

  it("reads what kind of parlay was asked for", () => {
    expect(parlayAsk("build me a 3 leg parlay for tonight")).toEqual({ legs: 3, style: "balanced" });
    expect(parlayAsk("give me a safe two-leg parlay")).toEqual({ legs: 2, style: "safer" });
    expect(parlayAsk("longshot parlay please")).toEqual({ legs: 3, style: "longshot" });
    expect(parlayAsk("a 9 leg parlay")).toEqual({ legs: 6, style: "balanced" });
    expect(parlayAsk("five leg nba parlay")).toEqual({ legs: 5, style: "balanced" });
    expect(parlayAsk("do the Celtics win tonight?")).toBeNull();
  });
});

describe("parlay legs from exchange-only games", () => {
  it("two different games are not called the same game because their ids share a prefix", () => {
    const leg = (id: string) => ({ id, group: "Winner" as const, label: "A", point: null, fair: 0.6, prices: [{ book: "kalshi", title: "Kalshi", price: -150, point: null, link: null }] });
    expect(parlayOf([leg("kalshi:KXNBAGAME-1:h2h:home"), leg("kalshi:KXNFLGAME-2:h2h:home")] as never).sameGame).toBe(false);
    expect(parlayOf([leg("kalshi:KXNBAGAME-1:h2h:home"), leg("kalshi:KXNBAGAME-1:totals:over")] as never).sameGame).toBe(true);
  });
});

describe("only the books a user has", () => {
  const price = (book: string, p: number) => ({ book, title: book, price: p, point: null, link: null });
  const board = [
    { id: "e1", start: "2026-11-18T00:00:00Z", live: false, home: "A", away: "B", books: 3, picks: [{ id: "e1:h2h:home", group: "Winner" as const, label: "A", point: null, prices: [price("prophetx", 120), price("draftkings", 110), price("fanduel", 105)], fair: 0.48 }, { id: "e1:h2h:away", group: "Winner" as const, label: "B", point: null, prices: [price("prophetx", -130)], fair: 0.52 }] },
    { id: "e2", start: "2026-11-18T00:00:00Z", live: false, home: "C", away: "D", books: 1, picks: [{ id: "e2:h2h:home", group: "Winner" as const, label: "C", point: null, prices: [price("kalshi", 100)], fair: 0.5 }] },
  ];
  it("reads a saved list, and treats empty, unknown or everything as all books", async () => {
    const { bookKeys, LICENSED } = await import("@/lib/books/odds");
    expect([...bookKeys("draftkings, fanduel,bovada")!]).toEqual(["draftkings", "fanduel"]);
    expect(bookKeys(null)).toBeNull();
    expect(bookKeys("bovada")).toBeNull();
    expect(bookKeys([...LICENSED].join(","))).toBeNull();
  });
  it("keeps their prices in order, drops picks and games they cannot bet, and leaves the fair chance alone", async () => {
    const { onlyBooks } = await import("@/lib/books/odds");
    const mine = onlyBooks(board, new Set(["draftkings", "fanduel"]));
    expect(mine).toHaveLength(1);
    expect(mine[0].picks).toHaveLength(1);
    expect(mine[0].picks[0].prices.map((p) => p.book)).toEqual(["draftkings", "fanduel"]);
    expect(mine[0].picks[0].fair).toBe(0.48);
    expect(mine[0].books).toBe(2);
    expect(onlyBooks(board, null)).toBe(board);
    expect(onlyBooks(board, new Set(["betmgm"]))).toEqual([]);
  });
});

describe("a parlay from a board with one book", () => {
  const side = (id: string, label: string, fair: number, price: number) => ({ id, group: "Winner" as const, label, point: null, prices: [{ book: "kalshi", title: "Kalshi", price, point: null, link: null }], fair });
  const game = (k: number) => ({ id: `e${k}`, start: "2099-01-01T00:00:00Z", live: false, home: `H${k}`, away: `A${k}`, books: 1, picks: [side(`e${k}:h2h:home`, `H${k}`, 0.55, -127), side(`e${k}:h2h:away`, `A${k}`, 0.45, 117)] });
  it("is still built, from about-fair legs, and says it is not better than fair", () => {
    const board = [1, 2, 3, 4].map(game);
    const [best] = buildParlays(board, { legs: 3, style: "balanced" });
    expect(best.legs).toHaveLength(3);
    expect(new Set(best.legs.map((l) => l.event.id)).size).toBe(3);
    expect(best.edge).toBeLessThan(0.01);
    expect(best.edge).toBeGreaterThan(-0.15);
    expect(buildParlays(board, { legs: 2, style: "longshot" })).toEqual([]);
    // Asked for three-book consensus outright, a one-book board has nothing.
    expect(buildParlays(board, { legs: 2, minBooks: 3 })).toEqual([]);
  });
});

describe("a board never shows last night", () => {
  const game = (start: string, updated: string) => ({
    id: "old", commence_time: start, home_team: "Toronto Raptors", away_team: "New York Knicks",
    bookmakers: [{ key: "kalshi", title: "Kalshi", last_update: updated, markets: [{ key: "h2h", outcomes: [{ name: "Toronto Raptors", price: 156 }, { name: "New York Knicks", price: -163 }] }] }],
  });
  const now = Date.parse("2026-11-18T16:40:00Z");

  it("drops a game that started more than five hours ago", () => {
    expect(boardOf(parseOdds([game("2026-11-18T00:30:00Z", "2026-11-17T20:45:00Z")]), now)).toEqual([]);
  });

  it("does not pass off an old exchange price as a live one", () => {
    // Started twenty minutes ago; the only price is the exchange's from before the start.
    expect(boardOf(parseOdds([game("2026-11-18T16:20:00Z", "2026-11-18T15:00:00Z")]), now)).toEqual([]);
    // The same price read a minute ago is kept.
    expect(boardOf(parseOdds([game("2026-11-18T16:20:00Z", "2026-11-18T16:39:00Z")]), now)).toHaveLength(1);
  });

  it("keeps a game still to start", () => {
    const b = boardOf(parseOdds([game("2026-11-19T00:00:00Z", "2026-11-18T15:00:00Z")]), now);
    expect(b).toHaveLength(1);
    expect(b[0].live).toBe(false);
  });
});
