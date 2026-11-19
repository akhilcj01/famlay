import { describe, expect, it } from "vitest";
import { exchangeFee, fairOf, noVig, parsePropEvent, pickemPicks, propEdges, type PropQuote } from "@/lib/books/prop-edges";

const book = (key: string, rows: [string, string, number, number, number][]) => ({
  key,
  title: key === "betmgm" ? "BetMGM" : key,
  markets: [...new Set(rows.map((r) => r[1]))].map((m) => ({
    key: m,
    outcomes: rows.filter((r) => r[1] === m).flatMap(([name, , point, over, under]) => [
      { name: "Over", description: name, price: over, point },
      { name: "Under", description: name, price: under, point },
    ]),
  })),
});
const event = (books: ReturnType<typeof book>[]) => ({ id: "e1", commence_time: "2026-11-20T01:10:00Z", home_team: "Milwaukee Bucks", away_team: "Portland Trail Blazers", bookmakers: books });

describe("player prop price gaps", () => {
  it("takes each book's margin out", () => {
    expect(noVig(-110, -110)).toBeCloseTo(0.5, 5);
    expect(noVig(-150, 120)).toBeGreaterThan(0.55);
  });

  it("leans on Pinnacle and needs three books without it", () => {
    const q = (book: string, over: number, under: number): PropQuote => ({ name: "A", stat: "threes", line: 3.5, book, title: book, over, under, link: null });
    const sharp = fairOf([q("pinnacle", 150, -190), q("fanduel", 120, -150), q("draftkings", 125, -155)])!;
    expect(sharp.sharp).toBe(true);
    expect(sharp.p).toBeLessThan(0.43);
    expect(fairOf([q("fanduel", 120, -150), q("draftkings", 125, -155)])).toBeNull();
    // A pick'em app's numbers never set the fair chance.
    expect(fairOf([q("prizepicks", -500, 300), q("fanduel", 120, -150), q("draftkings", 125, -155), q("betmgm", 120, -150)])!.sharp).toBe(false);
  });

  it("finds a licensed book paying more than the line is worth, and never points at an offshore one", () => {
    const e = parsePropEvent(
      event([
        book("pinnacle", [["Damian Lillard", "player_threes", 3.5, 140, -175]]),
        book("fanduel", [["Damian Lillard", "player_threes", 3.5, 125, -160]]),
        book("draftkings", [["Damian Lillard", "player_threes", 3.5, 130, -165]]),
        book("betmgm", [["Damian Lillard", "player_threes", 3.5, 100, -120]]),
        book("bovada", [["Damian Lillard", "player_threes", 3.5, 200, -110]]),
      ]),
      "basketball/nba",
    )!;
    expect(e.quotes).toHaveLength(5);
    const edges = propEdges([e]);
    expect(edges.map((x) => [x.book, x.under])).toEqual([["betmgm", true]]);
    expect(edges[0].ev).toBeGreaterThan(0.025);
    expect(edges[0].sharp).toBe(true);
    // Only the asker's books.
    expect(propEdges([e], { books: new Set(["fanduel"]) })).toEqual([]);
  });

  it("counts the exchange's fee, and leaves out gaps too big to be real", () => {
    const e = parsePropEvent(
      event([
        book("pinnacle", [["Sidy Cissoko", "player_assists", 1.5, -150, 120]]),
        book("fanduel", [["Sidy Cissoko", "player_assists", 1.5, -145, 115]]),
        book("draftkings", [["Sidy Cissoko", "player_assists", 1.5, -150, 118]]),
      ]),
      "basketball/nba",
    )!;
    const cheap = propEdges([e], { exchange: () => ({ bid: 0.48, ask: 0.5 }) });
    expect(cheap[0]).toMatchObject({ book: "kalshi", under: false, price: 50 });
    expect(cheap[0].ev).toBeCloseTo(cheap[0].fair / (0.5 + exchangeFee(0.5)) - 1, 6);
    expect(propEdges([e], { exchange: () => ({ bid: 0.1, ask: 0.12 }) })).toEqual([]);
  });

  it("names pick'em lines likely enough for a flex entry", () => {
    const e = parsePropEvent(
      event([
        book("pinnacle", [["OG Anunoby", "player_threes", 1.5, -190, 150]]),
        book("fanduel", [["OG Anunoby", "player_threes", 1.5, -185, 145]]),
        book("prizepicks", [["OG Anunoby", "player_threes", 1.5, -137, -137]]),
      ]),
      "basketball/nba",
    )!;
    expect(pickemPicks([e])).toMatchObject([{ name: "OG Anunoby", under: false, app: "prizepicks" }]);
  });
});
