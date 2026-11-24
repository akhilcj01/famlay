import { describe, expect, it } from "vitest";
import { propAsk, propLegs, regularLegs } from "@/lib/advisor/props";
import { defenceAsk, positionsSaid } from "@/lib/advisor/defence";
import { nameAmong } from "@/lib/advisor/review";
import { isPropTitle, legFact, legsFromFacts, playerOfTitle } from "@/lib/advisor/build-parlay";
import { teamIn } from "@/lib/advisor/slate-scope";

describe("a team said is that team", () => {
  it("does not take one Los Angeles team for the other", () => {
    const clippers = ["LA Clippers", "Los Angeles", "Clippers", "LAC"];
    const lakers = ["Los Angeles Lakers", "Los Angeles", "Lakers", "LAL"];
    expect(teamIn("los angeles lakers", clippers)).toBe(false);
    expect(teamIn("lakers", clippers)).toBe(false);
    expect(teamIn("los angeles lakers", lakers)).toBe(true);
    expect(teamIn("memphis", ["Memphis Grizzlies", "Memphis", "Grizzlies"])).toBe(true);
    expect(teamIn("utah jazz", ["Utah Jazz", "Utah", "Jazz"])).toBe(true);
  });
});

describe("a slip read as people say it", () => {
  it("reads every leg of a spoken slip, double-doubles and spelt-out numbers included", () => {
    const legs = propLegs(
      "the parlay i placed is:Jason Tatum 20 plus points damonta sabonis to get a double double checks to hit 4 threes keonte George to get six assists and Walker Kessler ticket a double-double, tell me how they matchup",
    );
    expect(legs.map((l) => [l.name, l.stat, l.line])).toEqual([
      ["jason tatum", "points", 20],
      ["damonta sabonis", "doubleDouble", 1],
      ["checks", "threes", 4],
      ["keonte george", "assists", 6],
      ["walker kessler", "doubleDouble", 1],
    ]);
  });

  it("turns number words into digits only before a stat", () => {
    expect(regularLegs("luka twenty five points and two threes")).toContain("25 points");
    expect(regularLegs("luka twenty five points and two threes")).toContain("2 threes");
    expect(regularLegs("give me two props")).toContain("two props");
    expect(regularLegs("one player per game")).toContain("one player");
  });

  it("reads a single double-double ask with a name", () => {
    const a = propAsk("should i place walker kessler double double");
    expect(a).toMatchObject({ name: "walker kessler", stat: "doubleDouble", line: 1 });
  });

  it("leaves ordinary parlay asks alone", () => {
    expect(propLegs("give me a 4 leg parlay of nba player props")).toEqual([]);
    expect(propLegs("tell me for the 7 o clock and 7:30 games give me a line for each game")).toEqual([]);
  });
});

describe("names matched among tonight's players", () => {
  const names = ["Jayson Tatum", "Domantas Sabonis", "Keyonte George", "Walker Kessler", "Paul George", "Zach LaVine"];
  it("forgives typos, speech and stray words either side", () => {
    expect(nameAmong(names, "jason tatum")).toBe("Jayson Tatum");
    expect(nameAmong(names, "placed jason tatum")).toBe("Jayson Tatum");
    expect(nameAmong(names, "damonta sabonis")).toBe("Domantas Sabonis");
    expect(nameAmong(names, "keonte george")).toBe("Keyonte George");
    expect(nameAmong(names, "walker kessler ticket")).toBe("Walker Kessler");
    expect(nameAmong(names, "sabonis")).toBe("Domantas Sabonis");
    expect(nameAmong(names, "thoughts on zach lavine")).toBe("Zach LaVine");
  });
  it("does not guess between two or at nothing", () => {
    expect(nameAmong(names, "george")).toBeNull();
    expect(nameAmong(names, "checks")).toBeNull();
  });
  it("never takes one word of a full name for someone else", () => {
    const nfl = ["Daniel Bellinger", "Zay Jones", "Foster Moreau", "Jayson Tatum"];
    expect(nameAmong(nfl, "daniel jones")).toBeNull();
    expect(nameAmong(nfl, "aaron jones")).toBeNull();
    expect(nameAmong(nfl, "zay jones")).toBe("Zay Jones");
    expect(nameAmong(nfl, "placed tatum")).toBe("Jayson Tatum");
    expect(nameAmong(nfl, "foster")).toBe("Foster Moreau");
  });
});

describe("questions about what a team gives up", () => {
  it("reads the team, the position and the stats, however against is typed", () => {
    expect(defenceAsk("how many rebounds do centers get agaisnt the jazz")).toEqual({ team: "jazz", positions: ["C"], stats: ["rebounds"] });
    expect(defenceAsk("does phoenix allow centers to get alot of points? and rebounds?")).toEqual({ team: "phoenix", positions: ["C"], stats: ["points", "rebounds"] });
    expect(defenceAsk("what do guards score against the lakers")).toMatchObject({ team: "lakers", positions: ["PG", "SG"] });
    expect(defenceAsk("how do bigs do aginst the suns")).toMatchObject({ team: "suns", positions: ["C"] });
    expect(defenceAsk("do the knicks let centers grab a lot of boards")).toMatchObject({ team: "knicks", positions: ["C"], stats: ["rebounds"] });
    expect(defenceAsk("how bad is utah defending bigs")).toMatchObject({ team: "utah", positions: ["C"] });
    expect(defenceAsk("rebounds allowed to centers by the jazz")).toMatchObject({ team: "jazz", stats: ["rebounds"] });
    expect(defenceAsk("are the suns bad at guarding centers")).toMatchObject({ team: "suns", positions: ["C"] });
    expect(defenceAsk("how many points do small forwards score against denver")).toMatchObject({ team: "denver", positions: ["SF"], stats: ["points"] });
    expect(defenceAsk("is okc tough on guards")).toMatchObject({ team: "okc", positions: ["PG", "SG"] });
  });
  it("is not a player's own line or talk without a position", () => {
    expect(defenceAsk("kessler 10 rebounds against the jazz")).toBeNull();
    expect(defenceAsk("are the agents out")).toBeNull();
    expect(defenceAsk("give me props against the jazz")).toBeNull();
  });
  it("knows the position words", () => {
    expect(positionsSaid("point guards")).toEqual(["PG"]);
    expect(positionsSaid("power forwards")).toEqual(["PF"]);
    expect(positionsSaid("wings")).toEqual(["SF"]);
  });
});

describe("player lines read back from what Fam wrote", () => {
  it("knows a double-double leg is a player's and whose", () => {
    expect(isPropTitle("Domantas Sabonis a double-double")).toBe(true);
    expect(isPropTitle("Cedric Coward 6+ rebounds")).toBe(true);
    expect(isPropTitle("Denver +2.5")).toBe(false);
    expect(isPropTitle("Over 229.5")).toBe(false);
    expect(playerOfTitle("Domantas Sabonis a double-double")).toBe("Domantas Sabonis");
    expect(playerOfTitle("Darius Acuff Jr. 3+ threes")).toBe("Darius Acuff Jr.");
    const back = legsFromFacts([legFact({ kind: "prop", league: "NBA", title: "Walker Kessler a double-double", game: "LAL vs UTAH · Wed 10:00 PM", chance: 0.6, market: 0.55, price: -122, book: "Kalshi", why: ["Had a double-double in 8 of his last 10 games."] }, 0)]);
    expect(back[0]).toMatchObject({ kind: "prop", title: "Walker Kessler a double-double" });
  });
});

describe("a made-up full name is not swapped for a real one", () => {
  it("needs the first name to fit too", () => {
    const names = ["Gavin Bartholomew", "Luka Doncic", "LeBron James", "Stephen Curry"];
    expect(nameAmong(names, "Zarion Bartholomew")).toBeNull();
    expect(nameAmong(names, "luca don chick")).toBe("Luka Doncic");
    expect(nameAmong(names, "lebrn jmaes")).toBe("LeBron James");
    expect(nameAmong(names, "steph curry")).toBe("Stephen Curry");
  });
});
