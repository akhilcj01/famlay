import { describe, expect, it } from "vitest";
import { parseScoreboard, type Game } from "@/lib/sports/game";
import { contextLines, eventOf, occasionOf, playerOccasionLines, rivalsOf } from "@/lib/sports/context";
import { parseStandings, parseTagged } from "@/lib/sports/standings";
import { propSplits } from "@/lib/advisor/props";

/** The scores feed's shapes, cut down to what is read. */
const team = (abbr: string, homeAway: string, records: { name: string; summary: string }[] = []) => ({ homeAway, score: "0", team: { abbreviation: abbr, displayName: abbr, shortDisplayName: abbr, name: abbr, location: abbr }, records });
const board = (o: { note?: string; seasonType?: number; conf?: boolean; neutral?: boolean; home?: string; away?: string; recs?: boolean }) => ({
  events: [
    {
      id: "401",
      date: "2026-11-25T00:00Z",
      season: { year: 2027, type: o.seasonType ?? 2 },
      status: { type: { state: "pre", shortDetail: "7:00 PM" } },
      competitions: [
        {
          notes: o.note ? [{ type: "event", headline: o.note }] : [],
          conferenceCompetition: o.conf ?? false,
          neutralSite: o.neutral ?? false,
          competitors: [team(o.home ?? "ORL", "home", o.recs ? [{ name: "vs. Conf.", summary: "7-1" }] : []), team(o.away ?? "DET", "away", o.recs ? [{ name: "vs. Conf.", summary: "6-2" }] : [])],
        },
      ],
    },
  ],
});
const gameOf = (o: Parameters<typeof board>[0], league = "basketball/nba"): Game => parseScoreboard(league, board(o))[0];

const stat = (type: string, summary: string) => ({ type, summary });
const entry = (abbr: string, vsdiv: string, vsconf: string) => ({ team: { abbreviation: abbr, displayName: abbr }, stats: [stat("total", "10-5"), stat("home", "6-2"), stat("road", "4-3"), stat("vsdiv", vsdiv), stat("vsconf", vsconf), stat("lasttengames", "7-3"), stat("streak", "W2"), { type: "playoffseed", displayValue: "4" }] });
const standings = parseStandings({
  children: [
    { name: "Eastern Conference", children: [{ name: "Central", standings: { entries: [entry("DET", "3-1", "8-4"), entry("MIL", "1-2", "2-12")] } }, { name: "Southeast", standings: { entries: [entry("ORL", "2-2", "5-5"), entry("WSH", "0-3", "3-9")] } }] },
    { name: "Western Conference", children: [{ name: "Northwest", standings: { entries: [entry("DEN", "2-0", "6-3")] } }] },
  ],
});

describe("what kind of game it is", () => {
  it("reads the NBA Cup tag off the scoreboard", () => {
    const g = gameOf({ note: "NBA Cup - Group Play" });
    expect(g.context?.note).toBe("NBA Cup - Group Play");
    expect(occasionOf(g)).toBe("cup");
    expect(eventOf(g.context?.note)).toBe("NBA Cup");
    expect(contextLines(g).join(" | ")).toMatch(/NBA Cup - Group Play.*point differential is the first tiebreaker/);
  });
  it("tells a Cup knockout game, playoffs, play-in, preseason and tournaments apart", () => {
    expect(occasionOf(gameOf({ note: "NBA Cup - Quarterfinal" }))).toBe("cup-knockout");
    expect(occasionOf(gameOf({ note: "East 1st Round - Game 3", seasonType: 3 }))).toBe("playoffs");
    expect(occasionOf(gameOf({ seasonType: 3 }))).toBe("playoffs");
    expect(occasionOf(gameOf({ note: "Play-In Tournament", seasonType: 5 }))).toBe("play-in");
    expect(occasionOf(gameOf({ note: "Super Bowl LXI", seasonType: 3 }, "football/nfl"))).toBe("championship");
    expect(occasionOf(gameOf({ note: "Rose Bowl", seasonType: 3 }, "football/college-football"))).toBe("bowl");
    expect(occasionOf(gameOf({ seasonType: 1 }))).toBe("preseason");
    expect(occasionOf(gameOf({ note: "Players Era 16", neutral: true }, "basketball/mens-college-basketball"))).toBe("tournament");
    expect(occasionOf(gameOf({}))).toBeNull();
  });
  it("says a division game and gives division records", () => {
    const lines = contextLines(gameOf({ home: "MIL", away: "DET" }), standings);
    expect(lines[0]).toBe("Division game: both teams are in the Central division");
    expect(lines.join(" | ")).toMatch(/DET: in division games 3-1, in conference games 8-4, on the road 4-3/);
    expect(lines.join(" | ")).toMatch(/MIL: in division games 1-2.*at home 6-2.*4th in the Eastern Conference/);
  });
  it("says a conference game across divisions, and a cross-conference one", () => {
    expect(contextLines(gameOf({ home: "ORL", away: "DET" }), standings)[0]).toBe("Conference game: both teams are in the Eastern Conference (Central at Southeast)");
    expect(contextLines(gameOf({ home: "DEN", away: "DET" }), standings)[0]).toMatch(/^Cross-conference game: DET \(Eastern Conference\) at DEN/);
  });
  it("falls back to the feed's conference flag and records for college", () => {
    const lines = contextLines(gameOf({ home: "TTU", away: "TCU", conf: true, recs: true }, "football/college-football"));
    expect(lines).toEqual(["Conference game: both teams play in the same conference", "TCU in conference games: 6-2", "TTU in conference games: 7-1"]);
    expect(contextLines(gameOf({ home: "FSU", away: "FLA" }, "football/college-football"))).toEqual(["Non-conference game"]);
  });
  it("gives each team's record in earlier games of the same event", () => {
    const sched = (abbr: string) =>
      parseTagged(
        {
          events: [
            { id: "1", date: "2026-10-30T23:30Z", competitions: [{ notes: [{ headline: "NBA Cup - Group Play" }], status: { type: { completed: true } }, competitors: [{ homeAway: "home", winner: true, score: { value: 112 }, team: { abbreviation: abbr } }, { homeAway: "away", winner: false, score: { value: 100 }, team: { abbreviation: "BKN" } }] }] },
            { id: "2", date: "2026-11-02T23:30Z", competitions: [{ notes: [], status: { type: { completed: true } }, competitors: [{ homeAway: "home", winner: false, score: { value: 90 }, team: { abbreviation: abbr } }, { homeAway: "away", winner: true, score: { value: 99 }, team: { abbreviation: "NY" } }] }] },
            { id: "401", date: "2026-11-25T00:00Z", competitions: [{ notes: [{ headline: "NBA Cup - Group Play" }], status: { type: { completed: false } }, competitors: [{ homeAway: "away", team: { abbreviation: abbr } }, { homeAway: "home", team: { abbreviation: "ORL" } }] }] },
          ],
        },
        abbr,
      );
    const det = sched("DET");
    expect(det.map((t) => [t.id, t.won, t.us, t.them])).toEqual([["1", true, 112, 100], ["401", null, null, null]]);
    const lines = contextLines(gameOf({ note: "NBA Cup - Group Play" }), standings, { home: [], away: det });
    expect(lines).toContain("DET in NBA Cup games this season: 1-0, +12 point differential (beat BKN 112-100)");
  });
});

describe("a player's numbers in games like this one", () => {
  const games = [
    { gameId: "1", opp: "BKN", value: 30 },
    { gameId: "5", opp: "MIL", value: 20 },
    { gameId: "6", opp: "DEN", value: 22 },
  ];
  it("slices his Cup games and his games against the rival group", () => {
    const rivals = rivalsOf(standings, "DET", "MIL");
    expect(rivals).toEqual({ name: "the Central", teams: ["MIL"] });
    const lines = playerOccasionLines({ name: "Cade Cunningham", label: "points", games, event: { name: "NBA Cup", ids: new Set(["1"]) }, rivals: { name: rivals!.name, teams: new Set(rivals!.teams) } });
    expect(lines).toEqual(["Cade Cunningham in NBA Cup games this season: 30 points a game over 1 game (30 vs BKN), against 24 over the whole season", "Cade Cunningham in games against the Central teams: 20 points a game over 1 game (20 vs MIL), against 24 over the whole season"]);
    expect(rivalsOf(standings, "DET", "DEN")).toBeNull();
  });
  it("adds Cup and rival rows to the player page's hit rates", () => {
    const log = [
      { date: "2026-10-30T23:30Z", opponent: "Nets", opponentAbbr: "BKN", home: true, minutes: 34, value: 30 },
      { date: "2026-11-05T23:30Z", opponent: "Bucks", opponentAbbr: "MIL", home: false, minutes: 34, value: 20 },
    ];
    const splits = propSplits(log, 24.5, false, { opponent: "Magic", opponentAbbr: "ORL", home: false, day: "", event: { name: "NBA Cup", games: [{ opp: "BKN", date: "2026-10-30T23:30Z" }] }, rivals: { name: "the Eastern Conference", teams: ["MIL", "ORL", "WSH"] } });
    expect(splits.find((s) => s.label === "NBA Cup games")).toMatchObject({ hit: 1, of: 1 });
    expect(splits.find((s) => s.label === "vs the Eastern Conference")).toMatchObject({ hit: 0, of: 1 });
  });
});
