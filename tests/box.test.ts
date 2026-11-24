import { describe, expect, it } from "vitest";
import { ladders, rungOf } from "@/lib/books/player-props";
import { parseBox } from "@/lib/sports/box";
import { closestName, comparables, defenceTable, periodLeft, quartersOf, resembles, restFrom, spanValue, valueOf, type Row } from "@/lib/sports/box-read";

const header = (home: string, away: string, completed = true) => ({ id: "401", competitions: [{ date: "2026-11-17T01:00Z", status: { type: { completed } }, competitors: [{ homeAway: "home", team: { abbreviation: home } }, { homeAway: "away", team: { abbreviation: away } }] }] });
const hoop = (id: string, name: string, pos: string, stats: string[]) => ({ athlete: { id, displayName: name, position: { abbreviation: pos } }, starter: true, didNotPlay: false, stats });
const KEYS = ["minutes", "points", "threePointFieldGoalsMade-threePointFieldGoalsAttempted", "rebounds", "assists", "turnovers", "steals", "blocks"];

describe("a basketball box score", () => {
  const score = (period: number, who: string[], worth: number, text = "makes shot") => ({ period: { number: period }, type: { text: "Jump Shot" }, scoringPlay: true, scoreValue: worth, participants: who.map((id) => ({ athlete: { id } })), text });
  const board = (period: number, id: string) => ({ period: { number: period }, type: { text: "Defensive Rebound" }, participants: [{ athlete: { id } }] });
  const json = {
    header: header("MIN", "POR"),
    boxscore: {
      players: [
        { team: { abbreviation: "POR" }, statistics: [{ keys: KEYS, athletes: [hoop("1", "Damian Lillard", "PG", ["30", "8", "1-4", "1", "2", "0", "0", "0"]), hoop("3", "Sat Out", "F", []), { ...hoop("4", "Did Not Play", "C", ["0", "0", "0-0", "0", "0", "0", "0", "0"]), didNotPlay: true }] }] },
        { team: { abbreviation: "MIN" }, statistics: [{ keys: KEYS, athletes: [hoop("2", "Rudy Gobert", "C", ["32", "2", "0-0", "2", "0", "0", "0", "1"])] }] },
      ],
    },
    plays: [score(1, ["1"], 3), score(2, ["1", "2"], 2), score(5, ["1"], 3), score(1, ["2", "1"], 2, "Gobert makes dunk (Damian Lillard assists)"), score(3, ["9", "1"], 2, "Someone makes layup (Damian Lillard assists)"), board(2, "1"), board(1, "2"), board(4, "2"), { period: { number: 1 }, type: { text: "Defensive Rebound" }, participants: [] }],
  };
  const box = parseBox("nba", json)!;
  const dame = box.rows.find((r) => r.playerId === "1")!;

  it("reads each player's line, position group and side", () => {
    expect(box).toMatchObject({ gameId: "401", home: "MIN", away: "POR" });
    expect(box.rows.map((r) => r.name)).toEqual(["Damian Lillard", "Rudy Gobert"]);
    expect(dame).toMatchObject({ team: "POR", opp: "MIN", home: false, pos: "G", minutes: 30, stats: { points: 8, threes: 1, rebounds: 1, assists: 2 } });
    expect(box.rows[1]).toMatchObject({ pos: "C", home: true });
  });

  it("splits by quarter, with overtime on its own, and only keeps what adds up", () => {
    // Points 3 + 2 + 3 (overtime) = 8, rebounds 1, assists 2: all match the box score.
    expect(dame.periods["1"]).toEqual({ points: 3, rebounds: 0, assists: 1 });
    expect(dame.periods["2"]).toMatchObject({ points: 2, rebounds: 1 });
    expect(dame.periods.OT).toMatchObject({ points: 3 });
    // The plays show two threes but the box score says one, so threes by quarter are not kept.
    expect("threes" in dame.periods["1"]).toBe(false);
  });

  it("is nothing for a game still going, or another sport", () => {
    expect(parseBox("nba", { ...json, header: header("MIN", "POR", false) })).toBeNull();
    // Unless asked for the lines so far, which is what a game in progress is read with.
    expect(parseBox("nba", { ...json, header: header("MIN", "POR", false) }, { live: true })!.rows[0].stats.points).toBe(8);
    expect(parseBox("mlb", json)).toBeNull();
    expect(parseBox("nba", {})).toBeNull();
  });
});

describe("a football box score", () => {
  const man = (id: string, name: string, stats: string[]) => ({ athlete: { id, displayName: name }, stats });
  const play = (period: number, kind: string, text: string) => ({ period: { number: period }, type: { text: kind }, text });
  const json = {
    header: header("DET", "NE"),
    boxscore: {
      players: [
        {
          team: { abbreviation: "DET" },
          statistics: [
            { name: "passing", keys: ["completions/passingAttempts", "passingYards", "passingTouchdowns", "interceptions"], athletes: [man("10", "Jared Goff", ["3/5", "70", "1", "0"])] },
            { name: "rushing", keys: ["rushingAttempts", "rushingYards", "rushingTouchdowns"], athletes: [man("11", "Jahmyr Gibbs", ["3", "12", "1"])] },
            { name: "receiving", keys: ["receptions", "receivingYards", "receivingTouchdowns"], athletes: [man("12", "Amon-Ra St. Brown", ["2", "63", "1"]), man("11", "Jahmyr Gibbs", ["1", "7", "0"])] },
            { name: "defensive", keys: ["totalTackles"], athletes: [man("13", "Aidan Hutchinson", ["5"])] },
          ],
        },
      ],
    },
    drives: {
      previous: [
        {
          plays: [
            play(1, "Pass Reception", "(Shotgun) J.Goff pass short left to A.St. Brown to DET 44 for 7 yards (C.Elliss)."),
            play(1, "Passing Touchdown", "(Shotgun) J.Goff pass short right to A.St. Brown for 56 yards, TOUCHDOWN. J.Bates extra point is GOOD."),
            play(2, "Pass Reception", "J.Goff pass short middle to J.Gibbs to NE 30 for 7 yards (K.Byard)."),
            play(2, "Pass Incompletion", "J.Goff pass incomplete deep left to A.St. Brown."),
            play(2, "Rush", "C.Lomu reported in as eligible.  J.Gibbs right tackle to NE 20 for 10 yards (M.Rodriguez)."),
            play(3, "Rush", "J.Gibbs up the middle to NE 20 for no gain (D.Barnes)."),
            play(4, "Rushing Touchdown", "J.Gibbs left end for 2 yards, TOUCHDOWN."),
            play(4, "Sack", "(Shotgun) J.Goff sacked at NE 40 for -11 yards (D.Moore)."),
            play(4, "Penalty", "J.Goff pass short right to J.Gibbs for 20 yards, TOUCHDOWN NULLIFIED by Penalty."),
          ],
        },
      ],
    },
  };
  const box = parseBox("nfl", json)!;
  const by = (name: string) => box.rows.find((r) => r.name === name)!;

  it("joins a player's passing, rushing and receiving, and skips defenders", () => {
    expect(box.rows.map((r) => r.name).sort()).toEqual(["Amon-Ra St. Brown", "Jahmyr Gibbs", "Jared Goff"]);
    expect(by("Jahmyr Gibbs").stats).toMatchObject({ rushYards: 12, rushAttempts: 3, recYards: 7, receptions: 1, touchdowns: 1 });
    expect(by("Jared Goff").stats).toMatchObject({ passYards: 70, completions: 3, passTds: 1 });
  });

  it("reads yards by quarter from the plays, ignoring sacks, incompletions and wiped-out plays", () => {
    expect([1, 2, 3, 4].map((q) => by("Jared Goff").periods[q].passYards)).toEqual([63, 7, 0, 0]);
    expect([1, 2, 3, 4].map((q) => by("Jahmyr Gibbs").periods[q].rushYards)).toEqual([0, 10, 0, 2]);
    expect(by("Amon-Ra St. Brown").periods["1"]).toEqual({ recYards: 63, receptions: 2 });
    expect(by("Jahmyr Gibbs").periods["2"]).toMatchObject({ recYards: 7, receptions: 1, rushAttempts: 1 });
  });
});

describe("reading stored games", () => {
  const row = (o: Partial<Row>): Row => ({ gameId: "g1", date: "2026-11-10T00:00:00Z", playerId: "1", name: "A", team: "POR", opp: "MIN", home: false, pos: "G", minutes: 30, stats: {}, periods: {}, ...o });
  it("adds stats and quarters up, and says when it cannot", () => {
    const r = row({ stats: { points: 20, rebounds: 5, assists: 7 }, periods: { "1": { points: 6, rebounds: 1 }, "2": { points: 4, rebounds: 2 }, "3": { points: 10 } } });
    expect(valueOf(r.stats, "pra")).toBe(32);
    expect(valueOf(r.stats, "threes")).toBeNull();
    expect(spanValue(r, "points", "1")).toBe(6);
    expect(spanValue(r, "points", "1H")).toBe(10);
    expect(spanValue(r, "pr", "1H")).toBe(13);
    // The fourth quarter was not kept for this game, so the second half cannot be said.
    expect(spanValue(r, "points", "2H")).toBeNull();
    expect(spanValue(r, "points", "game")).toBe(20);
  });

  it("ranks what defences give up to a position, per game", () => {
    const rows = [
      row({ gameId: "g1", opp: "MIN", stats: { points: 30 } }),
      row({ gameId: "g1", opp: "MIN", playerId: "2", stats: { points: 20 } }),
      row({ gameId: "g2", opp: "MIN", stats: { points: 10 } }),
      row({ gameId: "g3", opp: "LAL", stats: { points: 50 } }),
      row({ gameId: "g4", opp: "BOS", stats: { points: 12 } }),
      row({ gameId: "g4", opp: "BOS", pos: "C", stats: { points: 40 } }),
    ];
    const t = defenceTable(rows, "points", "G");
    // Minnesota: 50 and 10 over two games.
    expect(t.get("MIN")).toEqual({ perGame: 30, rank: 2, of: 3, games: 2 });
    expect(t.get("BOS")).toMatchObject({ perGame: 12, rank: 1 });
    expect(t.get("LAL")).toMatchObject({ rank: 3 });
    expect(defenceTable(rows, "points", "").get("BOS")).toMatchObject({ perGame: 52, rank: 3 });
  });

  it("finds the player a typo means, and refuses to guess between two", () => {
    const names = ["Nikola Jokic", "Jock Landale", "LeBron James", "Patrick Mahomes", "Jayson Tatum", "Giannis Antetokounmpo", "Jalen Williams", "Jaylin Williams", "Travis Kelce"];
    expect(closestName(names, "jokc")).toBe("Nikola Jokic");
    expect(closestName(names, "mahomse")).toBe("Patrick Mahomes");
    expect(closestName(names, "lebron jmaes")).toBe("LeBron James");
    expect(closestName(names, "tatmu")).toBe("Jayson Tatum");
    expect(closestName(names, "gianis")).toBe("Giannis Antetokounmpo");
    expect(closestName(names, "wiliams")).toBeNull();
    expect(closestName(names, "zzzz qqqq")).toBeNull();
    expect(closestName(names, "abc")).toBeNull();
  });

  it("only accepts a search hit that looks like what was typed", () => {
    expect(resembles("jokc", "Tinho")).toBe(false);
    expect(resembles("saquon", "Saquon Barkley")).toBe(true);
    expect(resembles("lebrn james", "LeBron James")).toBe(true);
    expect(resembles("Amon-Ra St. Brown", "Amon-Ra St. Brown")).toBe(true);
    expect(resembles("Zarion Bartholomew", "Gavin Bartholomew")).toBe(false);
    expect(resembles("luca doncic", "Luka Doncic")).toBe(true);
    expect(resembles("steph curry", "Stephen Curry")).toBe(true);
  });
});

describe("a line part-way through a game", () => {
  it("knows how much of a quarter is left", () => {
    expect(periodLeft("nba", "12:00")).toBe(1);
    expect(periodLeft("nba", "6:00")).toBe(0.5);
    expect(periodLeft("nba", "45.3")).toBeCloseTo(45 / 720);
    expect(periodLeft("nfl", "7:30")).toBe(0.5);
    expect(periodLeft("nba", "0.0")).toBe(0);
    expect(periodLeft("nba", "Halftime")).toBe(0);
    expect(periodLeft("mlb", "6:00")).toBe(0);
  });
  it("counts what was still to come from a point in a past game", () => {
    const q = [4, 6, 8, 2];
    // At halftime: the third and fourth quarters.
    expect(restFrom(q, 2, 0)).toBe(10);
    // Midway through the second: half of it, then the rest.
    expect(restFrom(q, 2, 0.5)).toBe(13);
    expect(restFrom(q, 1, 1)).toBe(20);
    expect(restFrom(q, 4, 0)).toBe(0);
    expect(restFrom(q, 3, 0)).toBe(2);
  });
  it("uses only games with all four quarters", () => {
    const row = (periods: Row["periods"]): Row => ({ gameId: "g", date: "2026-11-10T00:00:00Z", playerId: "1", name: "A", team: "POR", opp: "MIN", home: false, pos: "G", minutes: 30, stats: {}, periods });
    const full = { "1": { points: 4, rebounds: 1 }, "2": { points: 6, rebounds: 0 }, "3": { points: 8, rebounds: 2 }, "4": { points: 2, rebounds: 1 } };
    const rows = [row(full), row({ "1": { points: 5 }, "2": { points: 5 } }), row({})];
    expect(quartersOf(rows, "points")).toEqual([[4, 6, 8, 2]]);
    expect(quartersOf(rows, "pr")).toEqual([[5, 6, 10, 3]]);
    expect(quartersOf(rows, "assists")).toEqual([]);
  });
});

describe("prop prices from the exchange", () => {
  const m = (title: string, strike: number | null, bid: string, ask: string, event = "KXNBAPTS-26NOV17NYKTOR", close = "2026-11-18T00:30:00Z") => ({ title, floor_strike: strike, yes_bid_dollars: bid, yes_ask_dollars: ask, event_ticker: event, close_time: close });
  it("turns a market into a line and a chance, and drops ones with no real price", () => {
    expect(rungOf(m("Mikal Bridges: 20+ points", 19.5, "0.4000", "0.4400"))).toMatchObject({ name: "Mikal Bridges", event: "26NOV17NYKTOR", rung: { line: 19.5, chance: 0.42 } });
    expect(rungOf(m("Mikal Bridges: 20+ points", 19.5, "0.0000", "0.0500"))).toBeNull();
    expect(rungOf(m("Mikal Bridges: 20+ points", 19.5, "0.2000", "0.7000"))).toBeNull();
    expect(rungOf(m("Mikal Bridges: 20+ points", 19.5, "0.9000", "1.0000"))).toBeNull();
    expect(rungOf(m("Who wins", 19.5, "0.4", "0.44"))).toBeNull();
    expect(rungOf(m("Saquon Barkley: Anytime Touchdown", null, "0.5", "0.54"))).toMatchObject({ rung: { line: 0.5 } });
  });
  it("builds each player's ladder for their soonest game", () => {
    const l = ladders([m("Luka Doncic: 30+ points", 29.5, "0.7", "0.74"), m("Luka Doncic: 40+ points", 39.5, "0.4", "0.42"), m("Luka Dončić: 35+ points", 34.5, "0.55", "0.6"), m("Luka Doncic: 30+ points", 29.5, "0.6", "0.64", "KXNBAPTS-26NOV19LALBOS", "2026-11-20T00:30:00Z"), m("Dead Market: 5+ points", 4.5, "0", "1")]);
    expect([...l.keys()]).toEqual(["luka doncic"]);
    expect(l.get("luka doncic")!.rungs.map((r) => [r.line, r.chance])).toEqual([[29.5, 0.72], [34.5, 0.575], [39.5, 0.41]]);
  });
});

describe("similar players against a team", () => {
  let n = 0;
  const g = (playerId: string, opp: string, points: number, pos = "G"): Row => ({ gameId: `g${n++}`, date: `2026-11-${String(10 + (n % 15)).padStart(2, "0")}T00:00:00Z`, playerId, name: `P${playerId}`, team: `T${playerId}`, opp, home: true, pos, minutes: 30, stats: { points }, periods: {} });
  const season = (id: string, pts: number[], pos = "G") => pts.map((p) => g(id, "LAL", p, pos));
  const rows = [
    ...season("me", [20, 22, 18, 20]), // averages 20
    ...season("a", [19, 21, 20, 20]), g("a", "MIN", 12), // similar guard, held to 12
    ...season("b", [22, 21, 22, 23]), g("b", "MIN", 30), // similar guard, went off
    ...season("c", [8, 9, 7, 8]), g("c", "MIN", 25), // a role player: not like him
    ...season("d", [20, 20, 20, 20], "C"), g("d", "MIN", 40, "C"), // a centre: other position
    ...season("e", [21]), g("e", "MIN", 21), // two games: no real average yet
    g("me", "MIN", 9),
  ];
  it("keeps the same position and a similar average, and leaves himself out", () => {
    const c = comparables(rows, "me", "MIN", "points", "G")!;
    expect(c.games.map((x) => [x.name, x.value]).sort()).toEqual([["Pa", 12], ["Pb", 30]]);
    expect(c).toMatchObject({ of: 2, beat: 1, got: 21 });
    // His own average is 17.8 with the Minnesota game in: the band is a quarter either side.
    expect(c.from).toBeCloseTo(13.4, 1);
    expect(c.to).toBeCloseTo(22.3, 1);
  });
  it("with no positions (football) it goes by the average alone", () => {
    expect(comparables(rows, "me", "MIN", "points", "")!.games.map((x) => x.name).sort()).toEqual(["Pa", "Pb", "Pd"]);
  });
  it("says nothing when there is not enough to go on", () => {
    expect(comparables(rows, "me", "BOS", "points", "G")).toBeNull();
    expect(comparables(rows, "nobody", "MIN", "points", "G")).toBeNull();
    expect(comparables(rows, "me", "MIN", "rebounds", "G")).toBeNull();
  });
});

describe("what a defence has given up lately", () => {
  it("counts only the team's most recent games", async () => {
    const { allowedLately } = await import("@/lib/sports/box-read");
    // Twelve games against BOS, newest first: 30 points allowed in the newest ten, 10 in the two oldest.
    const rows = Array.from({ length: 12 }, (_, i) => ({ gameId: `g${i}`, date: "", playerId: "p", name: "P", team: "NYK", opp: "BOS", home: true, pos: "G", minutes: 30, stats: { points: i < 10 ? 30 : 10 }, periods: {} }));
    expect(allowedLately(rows, "BOS", "points", "G")).toEqual({ perGame: 30, games: 10 });
    expect(allowedLately(rows.slice(0, 2), "BOS", "points", "G")).toBeNull();
    expect(allowedLately(rows, "LAL", "points", "G")).toBeNull();
  });
});

describe("injury notes", () => {
  it("end in exactly one period", async () => {
    const { noteOf } = await import("@/lib/sports/roster");
    expect(noteOf("Cunningham (knee) is probable for Tuesday's game against the Orlando..")).toBe("Cunningham (knee) is probable for Tuesday's game against the Orlando.");
    expect(noteOf("Out for the season")).toBe("Out for the season.");
    expect(noteOf("")).toBe("");
  });
});
