import { describe, expect, it } from "vitest";
import { exactScope, marketsSaid, matcher, sideSaid, slotsByDay, scopeSaid, startsSaid, withoutTimes } from "@/lib/advisor/slate-scope";

// Wednesday 18 November 2026, Eastern (UTC−5): 7:00 PM is 00:00Z the next day.
const ET = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(2026, 10, 18, h + 5, m)).toISOString();
};
const SLATE = ["19:00", "19:00", "19:10", "19:30", "19:30", "20:00", "21:00", "22:00", "22:30"].map(ET);
const NOON = Date.parse(ET("12:00"));
const picked = (said: string, tz?: string, slate = SLATE) => {
  const s = scopeSaid(said);
  const ok = matcher(s, slate, tz, NOON);
  return slate.filter((x) => ok(x)).map((iso) => new Date(iso).toISOString().slice(11, 16));
};

describe("which games a request means", () => {
  it("reads the times people say, however they say them", () => {
    for (const [said, want] of [
      ["tell me for the 7 o clock and 7:30 games give me a line for each game", "the 7:00 and 7:30 PM games"],
      ["props for the 7pm games", "the 7:00 PM games"],
      ["anything tipping at 10", "the 10:00 PM games"],
      ["seven thirty games", "the 7:30 PM games"],
      ["the 10 and 10:30 games", "the 10:00 and 10:30 PM games"],
      ["8:30 et game", "the 8:30 PM games"],
      ["sunday 1 o'clock games", "the 1:00 PM games on Sunday"],
      ["props for tomorrow's 7:30 games", "the 7:30 PM games tomorrow"],
      ["tonight's late games", "the late games tonight"],
      ["a prop for each game tomorrow", "the games tomorrow"],
      ["the 4:05 and 4:25 games", "the 4:05 and 4:25 PM games"],
      ["noon kickoffs", "the 12:00 PM games"],
      ["after 9", "games after 9:00 PM"],
      ["best bets before 8pm", "games before 8:00 PM"],
      ["early games parlay", "the early games"],
      ["give me the late games", "the late games"],
      ["primetime", "games after 7:30 PM"],
    ] as const)
      expect(scopeSaid(said)?.said, said).toBe(want);
  });

  it("never takes a count, a line or a stat for a time", () => {
    for (const said of ["give me 4 props", "over at 7.5 rebounds", "jokic 25+ points", "the 3 games tonight", "3 leg parlay", "the 7 games", "what did jokic average per game", "has he hit 20 every game", "give me 2 picks", "at 3 points a game is he worth it"])
      expect(scopeSaid(said), said).toBeNull();
  });

  it("knows when one pick from each game is wanted, and only then", () => {
    for (const said of ["give me a line for each game", "a pick from every nba game tonight", "one from each game", "a prop in all the 7pm games", "one a game", "give me a spread for each of the 7 o'clock games", "an over in every one of the late games"]) expect(scopeSaid(said)?.perGame, said).toBe(true);
    for (const said of ["props for the 7:30 games", "what did he average per game", "did he score every game"]) expect(scopeSaid(said)?.perGame ?? false, said).toBe(false);
  });

  it("matches the games on the slate: a slot takes the odd start just after it, and nothing else", () => {
    expect(picked("the 7 o clock and 7:30 games")).toEqual(["00:00", "00:00", "00:10", "00:30", "00:30"]);
    expect(picked("the 7:30 games")).toEqual(["00:30", "00:30"]);
    expect(picked("after 9")).toEqual(["03:00", "03:30"]);
    expect(picked("before 8pm")).toEqual(["00:00", "00:00", "00:10", "00:30", "00:30"]);
    expect(picked("the early games")).toEqual(["00:00", "00:00", "00:10", "00:30", "00:30", "01:00"]);
    expect(picked("the late games")).toEqual(["03:00", "03:30"]);
    expect(picked("a line for each game")).toHaveLength(SLATE.length);
  });

  it("means the next games at that time, not the same time on later days, unless a day is said", () => {
    const week = [...SLATE, ...["19:00", "19:30"].map((t) => new Date(Date.parse(ET(t)) + 86_400_000).toISOString())];
    expect(picked("the 7 o'clock games", undefined, week)).toEqual(["00:00", "00:00", "00:10"]);
    expect(picked("tomorrow's 7 o'clock games", undefined, week)).toHaveLength(1);
    expect(picked("the late games", undefined, week)).toEqual(["03:00", "03:30"]);
  });

  it("knows which kind of game line is asked for", () => {
    expect(marketsSaid("give me a spread for each of the 7 o'clock games")).toEqual(["Spread"]);
    expect(marketsSaid("overs for the late games")).toEqual(["Total"]);
    expect(marketsSaid("moneyline parlay")).toEqual(["Winner"]);
    expect(marketsSaid("best bets tonight")).toEqual([]);
    expect(marketsSaid("jokic over 25 points")).toEqual([]);
    expect(sideSaid("overs for the late games")).toBe("over");
    expect(sideSaid("give me the unders")).toBe("under");
    expect(sideSaid("any dogs tonight")).toBe("dog");
    expect(sideSaid("safest favorites")).toBe("favourite");
    expect(sideSaid("over 220.5 in the knicks game")).toBeNull();
  });

  it("matches start times picked from a list, a few minutes either side, on any day", () => {
    const ok = matcher(exactScope([ET("19:30"), ET("22:00")]), SLATE, undefined, NOON);
    expect(SLATE.filter((x) => ok(x)).map((iso) => new Date(iso).toISOString().slice(11, 16))).toEqual(["00:30", "00:30", "03:00"]);
    expect(ok(new Date(Date.parse(ET("19:30")) + 8 * 60_000).toISOString())).toBe(true);
    expect(ok(new Date(Date.parse(ET("19:30")) + 15 * 60_000).toISOString())).toBe(false);
  });

  it("groups start times into days and slots, counting games once, two feeds' minute apart as one", () => {
    const tomorrow = (hhmm: string) => new Date(Date.parse(ET(hhmm)) + 86_400_000).toISOString();
    const items = [
      { start: ET("19:00"), game: "a" },
      { start: ET("19:00"), game: "a" },
      { start: new Date(Date.parse(ET("19:00")) + 60_000).toISOString(), game: "b" },
      { start: ET("19:30"), game: "c" },
      { start: ET("22:00"), game: "d" },
      { start: tomorrow("20:00"), game: "e" },
      { start: "not a time", game: "f" },
    ];
    expect(slotsByDay(items, undefined, Date.parse(ET("18:00")))).toEqual([
      { day: "Tonight", slots: [{ at: ET("19:00"), time: "7:00 PM", games: 2 }, { at: ET("19:30"), time: "7:30 PM", games: 1 }, { at: ET("22:00"), time: "10:00 PM", games: 1 }] },
      { day: "Tomorrow, Thursday", slots: [{ at: tomorrow("20:00"), time: "8:00 PM", games: 1 }] },
    ]);
    // Before 4 PM it is "Today", and on a West Coast clock the same games are three hours earlier.
    expect(slotsByDay(items, undefined, NOON)[0].day).toBe("Today");
    expect(slotsByDay(items, "America/Los_Angeles", Date.parse(ET("21:00")))[0].slots[0].time).toBe("4:00 PM");
  });

  it("reads the games meant by the teams named, and never a player for a team", () => {
    for (const [q, teams, each] of [
      ["give me multiple props for the grizzlies game", ["grizzlies"], false],
      ["give me a different line for the memphis game and the washington game", ["memphis", "washington"], true],
      ["props for the knicks and nets games", ["knicks", "nets"], true],
      ["3 props for the knicks and nets games", ["knicks", "nets"], false],
      ["lakers vs celtics props", ["lakers", "celtics"], true],
      ["spread for the denver game tomorrow", ["denver"], false],
      ["props for the grizzlies", ["grizzlies"], false],
    ] as const) {
      const s = scopeSaid(q);
      expect(s?.teams, q).toEqual(teams);
      expect(s?.perGame, q).toBe(each);
    }
    for (const q of ["tonight's big game", "the late games", "a line for each of the 7 o'clock games", "what team is pj washington on"]) expect(scopeSaid(q)?.teams, q).toBeUndefined();
  });

  it("keeps to the named teams' games, and finds nothing for a team that is not playing", () => {
    const games = [
      { start: ET("19:00"), names: ["Cleveland Cavaliers", "Cleveland", "Memphis Grizzlies", "Memphis", "Grizzlies"] },
      { start: ET("19:30"), names: ["Toronto", "Washington"] },
      { start: ET("22:00"), names: ["LA Lakers", "Utah"] },
    ];
    const pick = (q: string) => {
      const ok = matcher(scopeSaid(q), games, undefined, NOON);
      return games.filter((g) => ok(g.start, g.names)).map((g) => g.names.at(-1));
    };
    expect(pick("props for the grizzlies game")).toEqual(["Grizzlies"]);
    expect(pick("the memphis game and the washington game")).toEqual(["Grizzlies", "Washington"]);
    expect(pick("the lakers game")).toEqual(["Utah"]);
    // A team whose game is not on offer (already under way, or not playing) matches nothing, so the
    // answer says so instead of handing over picks from other games.
    expect(pick("the knicks game")).toEqual([]);
    expect(pick("props for the hawks game")).toEqual([]);
    // A word that is no team is not a filter.
    expect(pick("props for the big game")).toHaveLength(3);
  });

  it("reads the time on the asker's own clock", () => {
    // 7:00 PM Pacific is 10:00 PM Eastern.
    expect(picked("the 7 o'clock games", "America/Los_Angeles")).toEqual(["03:00"]);
  });

  it("says the starts on offer when nothing matched", () => {
    expect(startsSaid(SLATE, undefined, NOON)).toBe("tonight at 7:00 PM, 7:10 PM, 7:30 PM, 8:00 PM, 9:00 PM, 10:00 PM and 10:30 PM");
    expect(startsSaid([ET("19:00"), new Date(Date.parse(ET("13:00")) + 86_400_000).toISOString()], undefined, NOON)).toBe("tonight at 7:00 PM and tomorrow at 1:00 PM");
  });

  it("takes the times out so they are not read as counts", () => {
    expect(withoutTimes("give me 3 props for the 7:30 games")).toBe("give me 3 props for the games");
    expect(withoutTimes("tell me for the 7 o clock and 7:30 games")).toBe("tell me for the games");
    expect(withoutTimes("jokic 25+ points at 7.5 assists")).toBe("jokic 25+ points at 7.5 assists");
  });
});
