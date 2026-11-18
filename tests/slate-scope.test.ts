import { describe, expect, it } from "vitest";
import { exactScope, marketsSaid, matcher, sideSaid, scopeSaid, startsSaid, withoutTimes } from "@/lib/advisor/slate-scope";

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
  return slate.filter(ok).map((iso) => new Date(iso).toISOString().slice(11, 16));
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
    expect(SLATE.filter(ok).map((iso) => new Date(iso).toISOString().slice(11, 16))).toEqual(["00:30", "00:30", "03:00"]);
    expect(ok(new Date(Date.parse(ET("19:30")) + 8 * 60_000).toISOString())).toBe(true);
    expect(ok(new Date(Date.parse(ET("19:30")) + 15 * 60_000).toISOString())).toBe(false);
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
