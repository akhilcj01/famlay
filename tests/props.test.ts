import { describe, expect, it } from "vitest";
import { parseLog, propAsk, propLabel, readProp, type LogGame } from "@/lib/advisor/props";

describe("reading a player line from the words", () => {
  it("nicknames, plus lines, over and under", () => {
    expect(propAsk("Dame 20 plus points")).toMatchObject({ name: "Damian Lillard", stat: "points", line: 20, inclusive: true, under: false });
    expect(propAsk("will luka score 40 tonight")).toMatchObject({ name: "Luka Doncic", stat: "points", line: 40, inclusive: true });
    expect(propAsk("does Jokic get over 11.5 rebounds against the lakers")).toMatchObject({ name: "Nikola Jokic", stat: "rebounds", line: 11.5, inclusive: false, versus: "lakers" });
    expect(propAsk("is wemby under 3.5 blocks a good bet")).toMatchObject({ name: "Victor Wembanyama", stat: "blocks", under: true });
    expect(propAsk("mahomes 300 passing yards sunday")).toMatchObject({ name: "Patrick Mahomes", stat: "passYards", line: 300 });
    expect(propAsk("josh allen 2 passing tds")).toMatchObject({ name: "josh allen", stat: "passTds", line: 2 });
    expect(propAsk("ant 5 threes tonight")).toMatchObject({ name: "Anthony Edwards", stat: "threes" });
    expect(propAsk("Tatum at least 25 points")).toMatchObject({ name: "Jayson Tatum", line: 25, versus: null });
    expect(propAsk("jalen brunson points rebounds and assists over 38.5")).toMatchObject({ stat: "pra", line: 38.5 });
  });
  it("is not fooled by game questions", () => {
    for (const q of ["do the Colts cover against the Texans", "Lakers Celtics total over 220.5 points", "give me a 3 leg parlay", "who wins tonight", "combined they score 50 points"]) expect(propAsk(q)).toBeNull();
  });
  it("says the line back plainly", () => {
    expect(propLabel(propAsk("Dame 20 plus points")!)).toBe("20+ points");
    expect(propLabel(propAsk("jokic over 11.5 rebounds")!)).toBe("over 11.5 rebounds");
  });
});

describe("reading a game log", () => {
  const json = {
    names: ["minutes", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "totalRebounds", "assists", "points"],
    events: {
      a: { atVs: "@", gameDate: "2026-11-16T00:00Z", opponent: { displayName: "Minnesota Timberwolves", abbreviation: "MIN" } },
      b: { atVs: "vs", gameDate: "2026-11-14T00:00Z", opponent: { displayName: "Utah Jazz", abbreviation: "UTA" } },
      c: { atVs: "@", gameDate: "2026-11-12T00:00Z", opponent: { displayName: "Denver Nuggets", abbreviation: "DEN" } },
    },
    seasonTypes: [
      { displayName: "2026-27 Regular Season", categories: [{ type: "event", events: [{ eventId: "b", stats: ["30", "3-9", "4", "7", "25"] }, { eventId: "a", stats: ["24", "2-8", "2", "4", "9"] }, { eventId: "c", stats: ["35", "5-11", "6", "9", "31"] }] }] },
      { displayName: "2026-27 Preseason", categories: [{ type: "event", events: [{ eventId: "a", stats: ["10", "0-1", "1", "1", "50"] }] }] },
    ],
  };
  it("regular season only, newest first, made shots from made-attempted", () => {
    const log = parseLog(json, "points") as LogGame[];
    expect(log.map((g) => g.value)).toEqual([9, 25, 31]);
    expect(log[0]).toMatchObject({ home: false, opponentAbbr: "MIN", minutes: 24 });
    expect((parseLog(json, "threes") as LogGame[]).map((g) => g.value)).toEqual([2, 3, 5]);
    expect((parseLog(json, "pra") as LogGame[])[0].value).toBe(15);
    expect(parseLog(json, "passYards")).toBeNull();
  });
  it("counts hits, splits by venue, and names the next opponent", () => {
    const ask = propAsk("Dame 20 plus points")!;
    const r = readProp("Damian Lillard", ask, parseLog(json, "points") as LogGame[], { opponent: "Minnesota Timberwolves", opponentAbbr: "MIN", home: false, day: "Tuesday, November 17" });
    expect(r.recent).toBeCloseTo(2 / 3);
    expect(r.facts.join(" | ")).toMatch(/20\+ points: 2 of 3 \(67%\) of the last 3/);
    expect(r.facts.join(" | ")).toMatch(/At home 1 of 1 \(100%\), on the road 1 of 2 \(50%\)/);
    expect(r.facts.join(" | ")).toMatch(/Against Minnesota Timberwolves this season: 9/);
    expect(r.facts.join(" | ")).toMatch(/small sample/);
  });
});
