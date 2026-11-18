import { describe, expect, it } from "vitest";
import { propLegs, fullName, mainStat, parseLog, previousSeason, propAsk, propLabel, propSplits, readProp, startLine, statsIn, type LogGame, type StatLog } from "@/lib/advisor/props";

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

describe("the props page", () => {
  const g = (value: number, home: boolean, opponentAbbr: string, i: number): LogGame => ({ date: new Date(Date.UTC(2026, 10, 30 - i)).toISOString(), opponent: opponentAbbr, opponentAbbr, home, minutes: 30, value });
  // Newest first: twelve games.
  const games = [9, 29, 18, 25, 12, 22, 25, 20, 22, 9, 31, 14].map((v, i) => g(v, i % 2 === 0, i === 3 ? "MIN" : "LAL", i));
  const next = { opponent: "Minnesota Timberwolves", opponentAbbr: "MIN", home: false, day: "Tuesday" };

  it("starts on a half-point line near the middle of the last ten", () => {
    expect(startLine(games)).toBe(20.5);
    expect(startLine([g(0, true, "LAL", 0), g(0, true, "LAL", 1), g(1, true, "LAL", 2)])).toBe(0.5);
    expect(startLine([])).toBe(0.5);
    // A middle that is a whole number goes under it, so the line is never the number itself.
    expect(startLine([g(20, true, "A", 0), g(20, true, "A", 1), g(20, true, "A", 2)])).toBe(19.5);
  });

  it("counts every slice, for the venue and opponent of the next game", () => {
    const by = Object.fromEntries(propSplits(games, 20.5, false, next, [g(30, true, "MIN", 400), g(10, false, "BOS", 401)]).map((s) => [s.label, `${s.hit}/${s.of}`]));
    expect(by).toEqual({ "Last 5": "2/5", "Last 10": "5/10", "This season": "6/12", "On the road": "3/6", "vs MIN": "2/2", "Last season": "1/2" });
  });

  it("under is the mirror on a half-point line, and empty slices are left out", () => {
    const over = propSplits(games, 20.5, false, null);
    const under = propSplits(games, 20.5, true, null);
    for (const o of over) expect(under.find((u) => u.label === o.label)).toMatchObject({ hit: o.of - o.hit, of: o.of });
    expect(over.map((s) => s.label)).toEqual(["Last 5", "Last 10", "This season", "At home", "On the road"]);
    // Four games: "last 5" and "last 10" would only repeat the season.
    expect(propSplits(games.slice(0, 4), 20.5, false, next).map((s) => s.label)).toEqual(["This season", "On the road", "vs MIN"]);
    expect(propSplits([], 20.5, false, next)).toEqual([]);
  });

  it("opens on the stat the position is bet on", () => {
    const has = (...keys: string[]) => keys.map((key) => ({ key, label: key, games })) as StatLog[];
    expect(mainStat("TE", has("rushYards", "recYards", "receptions"))).toBe("recYards");
    expect(mainStat("QB", has("passYards", "rushYards"))).toBe("passYards");
    expect(mainStat("RB", has("rushYards", "recYards"))).toBe("rushYards");
    expect(mainStat("G", has("points", "rebounds"))).toBe("points");
    expect(mainStat("K", has("touchdowns"))).toBe("touchdowns");
  });

  it("reads which stats a log holds and the season before it", () => {
    const log = {
      names: ["minutes", "totalRebounds", "assists", "points", "steals"],
      filters: [{ name: "league", options: [{ value: "nba" }] }, { name: "season", options: [{ value: "2027" }, { value: "2026" }] }],
      events: { e1: { gameDate: "2026-11-10T00:00:00Z", atVs: "@", opponent: { displayName: "Utah Jazz", abbreviation: "UTAH" } }, e2: { gameDate: "2026-11-12T00:00:00Z", atVs: "vs", opponent: { displayName: "Los Angeles Lakers", abbreviation: "LAL" } } },
      seasonTypes: [
        { displayName: "2026-27 Regular Season", categories: [{ type: "event", events: [{ eventId: "e1", stats: ["31", "4", "7", "22", "0"] }, { eventId: "e2", stats: ["29", "6", "9", "25", "0"] }] }] },
        { displayName: "2026-27 Preseason", categories: [{ type: "event", events: [{ eventId: "e1", stats: ["10", "1", "1", "50", "3"] }] }] },
      ],
    };
    const stats = statsIn(log);
    // Steals are all zero, so they are not offered; threes are not in this log at all.
    expect(stats.map((s) => s.key)).toEqual(["points", "rebounds", "assists", "pra", "pr", "pa", "ra"]);
    expect(stats[0].games.map((x) => [x.value, x.home, x.opponentAbbr])).toEqual([[25, true, "LAL"], [22, false, "UTAH"]]);
    expect(stats.find((s) => s.key === "pra")!.games[0].value).toBe(40);
    expect(previousSeason(log)).toBe("2026");
    expect(previousSeason({})).toBeNull();
    expect(statsIn({})).toEqual([]);
  });

  it("nicknames go to full names, anything else is passed through", () => {
    expect(fullName(" Dame ")).toBe("Damian Lillard");
    expect(fullName("Josh Allen")).toBe("Josh Allen");
  });
});

describe("several player lines in one message", () => {
  const said = (q: string) => propLegs(q).map((l) => `${l.name}|${l.under ? "under" : l.inclusive ? "least" : "over"}|${l.line}|${l.stat}`);
  it("reads a spoken parlay, chatter and misheard names included", () => {
    expect(said("yo fam I'm trying to create this player proper parlay right now I got Damian Lillard 20 plus points Scotty Barnes 22 plus points Victor wimpanyama 14 plus rebounds and Luca Don chick 40 plus points what do you think")).toEqual(["damian lillard|least|20|points", "scotty barnes|least|22|points", "victor wimpanyama|least|14|rebounds", "luca don chick|least|40|points"]);
  });
  it("nicknames, over and under, and football", () => {
    expect(said("parlay dame over 19.5 points, jokic 10+ assists and ant under 3.5 threes")).toEqual(["Damian Lillard|over|19.5|points", "Nikola Jokic|least|10|assists", "Anthony Edwards|under|3.5|threes"]);
    expect(said("4 leg parlay: mahomes 250 passing yards, kelce 5 catches, st brown 6 receptions")).toEqual(["Patrick Mahomes|least|250|passYards", "Travis Kelce|least|5|receptions", "Amon-Ra St. Brown|least|6|receptions"]);
  });
  it("a second line with no name is the same player, and money is not a name", () => {
    expect(said("is lebron 25 points and 8 rebounds a good parlay")).toEqual(["LeBron James|least|25|points", "LeBron James|least|8|rebounds"]);
    expect(said("put 20 bucks on a parlay tatum 30 points brunson 8 assists")).toEqual(["Jayson Tatum|least|30|points", "Jalen Brunson|least|8|assists"]);
  });
  it("a number with no stat after it is not a leg", () => {
    expect(said("give me a 3 leg parlay")).toEqual([]);
    expect(said("who wins tonight")).toEqual([]);
    expect(said("Dame 20 plus points")).toHaveLength(1);
  });
});

describe("props asked for with no player named", () => {
  it("reads how many, the league, the stat and the style", async () => {
    const { picksAsk } = await import("@/lib/advisor/props");
    expect(picksAsk("give me 4 nba player props to bet on")).toMatchObject({ count: 4, league: "nba", stat: null, parlay: false });
    expect(picksAsk("best props tonight")).toMatchObject({ count: 3, league: null });
    expect(picksAsk("give me a prop")).toMatchObject({ count: 1 });
    expect(picksAsk("build me a player prop parlay")).toMatchObject({ count: 3, parlay: true });
    expect(picksAsk("3 leg player parlay nfl safe")).toMatchObject({ count: 3, league: "nfl", style: "safer", parlay: true });
    expect(picksAsk("any good rebounds props?")).toMatchObject({ stat: "rebounds" });
    expect(picksAsk("give me two points props")).toMatchObject({ count: 2, stat: "points" });
    expect(picksAsk("longshot nba props")).toMatchObject({ style: "longshot" });
    expect(picksAsk("give me 5 more props")).toMatchObject({ count: 5, fresh: true });
    expect(picksAsk("who are some players to bet on tonight")).toMatchObject({ count: 3 });
    expect(picksAsk("top 3 player props nba")).toMatchObject({ count: 3, stat: null });
  });
  it("leaves alone what is not a request for props", async () => {
    const { picksAsk } = await import("@/lib/advisor/props");
    for (const q of ["what are player props", "how do props work", "Dame 20 plus points", "should i take the chiefs", "what should i bet tonight", "lakers celtics who wins", "give me a 3 leg parlay"]) expect(picksAsk(q), q).toBeNull();
  });
});

describe("a stat named with no number, and double-doubles", () => {
  it("reads the stat a sentence names", async () => {
    const { statSaid } = await import("@/lib/advisor/props");
    expect(statSaid("how's luka points + reb")).toBe("pr");
    expect(statSaid("what about rudy gobert and clingan double double")).toBe("doubleDouble");
    expect(statSaid("jokic triple-double tonight")).toBe("tripleDouble");
    expect(statSaid("kat rebounds")).toBe("rebounds");
    expect(statSaid("ant points and assists")).toBe("pa");
    expect(statSaid("how about wemby")).toBeNull();
  });
  it("counts a double-double as yes or no", async () => {
    const { valueOf } = await import("@/lib/sports/box-read");
    expect(valueOf({ points: 14, rebounds: 12, assists: 3, steals: 1, blocks: 2 }, "doubleDouble")).toBe(1);
    expect(valueOf({ points: 22, rebounds: 9, assists: 9, steals: 0, blocks: 0 }, "doubleDouble")).toBe(0);
    expect(valueOf({ points: 22, rebounds: 11, assists: 10, steals: 0, blocks: 0 }, "tripleDouble")).toBe(1);
    expect(valueOf({ passYards: 250 }, "doubleDouble")).toBeNull();
    expect(propLabel({ name: "Rudy Gobert", stat: "doubleDouble", line: 1, under: false, inclusive: true, versus: null })).toBe("a double-double");
  });
});
