import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/db", () => ({ prisma: {} }));
vi.mock("@/lib/advisor/calls", () => ({ asCall: () => ({}), logCalls: async () => undefined }));

const NOW = Date.parse("2026-11-18T17:00:00Z");
const game = (id: string, home: string, away: string, h: number, a: number, start = "2026-11-19T00:30:00Z") => ({
  id,
  commence_time: start,
  home_team: home,
  away_team: away,
  bookmakers: ["draftkings", "fanduel", "betmgm"].map((key) => ({ key, title: key, markets: [{ key: "h2h", outcomes: [{ name: home, price: h }, { name: away, price: a }] }] })),
});

// Eight priced players, each a little less liked than the one before; the prop page skips who it is told to.
const player = (k: number) => ({
  name: `Player ${k}`, playerId: String(k), team: `T${k}`, opp: `O${k}`, home: true, league: "nba", stat: "points", line: 19.5,
  chance: 0.5, estimate: 0.6 - k * 0.005, hit: 6, of: 10, seasonHit: 9, seasonOf: 15, average: 21, minutes: 32, day: "20261118",
  features: { m: 0.5, hit: 6, of: 10, seasonHit: 9, seasonOf: 15, def: 0, mates: 0, sit: 0 }, status: "", note: "", pos: "G", starter: true, defence: null, without: [],
});
// Every priced line on the slate; the builder chooses among them itself.
const slateLines = vi.fn(async (): Promise<object[]> => [...Array(8).keys()].map(player));
vi.mock("@/lib/advisor/prop-model", () => ({ slateCandidates: () => slateLines() }));
vi.mock("@/lib/advisor/prop-page", () => ({
  PICK_STATS: { nba: ["points"], nfl: ["recYards"] },
  ROLE: () => true,
  SCORE: {
    safer: (c: { estimate: number; chance: number }) => c.estimate + 0.5 * (c.estimate - c.chance),
    balanced: (c: { estimate: number; chance: number }) => c.estimate - c.chance + 0.1 * c.estimate,
    longshot: (c: { estimate: number; chance: number }) => c.estimate / c.chance,
  },
}));

let events: unknown[] = [];
vi.mock("@/lib/books/feed", async () => {
  const { parseOdds } = await import("@/lib/books/odds");
  return { freeEvents: async () => ({ events: parseOdds(events as never), full: true }) };
});

import { buildParlay, cleanRequest, parlayStarts } from "@/lib/advisor/build-parlay";
import { clip, factAsk, shownParlayLegs } from "@/lib/advisor/ask";
import { scopeSaid } from "@/lib/advisor/slate-scope";

describe("a parlay from certain games", () => {
  const at = (hhmm: string) => new Date(Date.UTC(2026, 10, 18, Number(hhmm.slice(0, 2)) + 5, Number(hhmm.slice(3)))).toISOString();
  const slate = () => [
    game("a", "Cleveland Cavaliers", "Memphis Grizzlies", -130, 115, at("19:00")),
    game("b", "Miami Heat", "Milwaukee Bucks", 105, -115, at("19:00")),
    game("c", "Orlando Magic", "Philadelphia 76ers", -125, 110, at("19:30")),
    game("d", "Brooklyn Nets", "Chicago Bulls", -120, 105, at("20:00")),
    game("e", "Boston Celtics", "Atlanta Hawks", -140, 125, at("22:00")),
  ];
  it("keeps to the games asked for by time, one leg from each when asked", async () => {
    events = slate();
    const scope = scopeSaid("a leg from each of the 7 o'clock and 7:30 games");
    const p = await buildParlay(cleanRequest({ leagues: ["nba"], kind: "games", legs: 6, style: "balanced" }), { now: NOW, scope });
    expect(p.games).toBe(3);
    expect(p.legs.map((l) => l.key?.split("|")[0]).sort()).toEqual(["g:a", "g:b", "g:c"]);
  });
  it("keeps to the start times picked in the builder, a feed's minute or two either side included", async () => {
    events = slate();
    const off = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60_000).toISOString();
    const p = await buildParlay(cleanRequest({ leagues: ["nba"], kind: "games", legs: 4, style: "balanced", starts: [off(at("19:00"), 2), at("22:00")] }), { now: NOW });
    expect(p.legs.map((l) => l.key?.split("|")[0]).sort()).toEqual(["g:a", "g:b", "g:e"]);
    expect(p.notes.join(" ")).toMatch(/Only 3 legs are on offer for what you asked, even counting near misses\. Pick more start times/);
  });
  it("once every game picked has been shown, gives another bet in those games before repeating one", async () => {
    events = [game("a", "Cleveland Cavaliers", "Memphis Grizzlies", -110, -110, at("19:30")), game("b", "Miami Heat", "Milwaukee Bucks", -110, -110, at("19:30"))];
    const req = cleanRequest({ leagues: ["nba"], kind: "games", legs: 2, style: "balanced", starts: [at("19:30")] });
    const first = await buildParlay(req, { now: NOW });
    const second = await buildParlay({ ...req, avoid: first.legs.map((l) => l.key!) }, { now: NOW });
    expect(second.legs).toHaveLength(2);
    expect(second.legs.map((l) => l.title)).not.toEqual(first.legs.map((l) => l.title));
    expect(second.legs.every((l) => !first.legs.some((f) => f.title === l.title))).toBe(true);
    expect(second.notes.join(" ")).toMatch(/Only 2 games start at the times picked, so 2 legs are other bets in a game you have seen/);
    // Both sides of both games shown: now it says it is repeating.
    const third = await buildParlay({ ...req, avoid: [...first.legs, ...second.legs].map((l) => l.key!) }, { now: NOW });
    expect(third.notes.join(" ")).toMatch(/nothing new right now/);
  });
  it("with both kinds, lays no game line on a game that already has a player leg, unless that is the only way to the count", async () => {
    events = slate();
    const cle = { ...player(0), start: at("19:00"), teams: ["Cleveland Cavaliers", "Cleveland", "Cavaliers", "CLE", "Memphis Grizzlies", "Memphis", "Grizzlies", "MEM"] };
    slateLines.mockImplementationOnce(async () => [cle]);
    const p = await buildParlay(cleanRequest({ leagues: ["nba"], kind: "both", legs: 5, style: "balanced" }), { now: NOW });
    expect(p.legs.filter((l) => l.kind === "prop")).toHaveLength(1);
    expect(p.legs.some((l) => l.kind === "game" && /Cleveland|Memphis/.test(l.game))).toBe(false);
    expect(p.legs).toHaveLength(5);
    // Six legs from five games: the sixth shares the player's game, and says so.
    slateLines.mockImplementationOnce(async () => [cle]);
    const six = await buildParlay(cleanRequest({ leagues: ["nba"], kind: "both", legs: 6, style: "balanced" }), { now: NOW });
    expect(six.legs).toHaveLength(6);
    const shared = six.legs.find((l) => l.kind === "game" && /Cleveland|Memphis/.test(l.game));
    expect(shared?.pick).toMatch(/shares a game with another leg/);
  });
  it("keeps the player props to the times picked too", async () => {
    events = slate();
    slateLines.mockImplementationOnce(async () => [
      { ...player(0), start: at("19:00"), teams: ["Cleveland Cavaliers"] },
      { ...player(1), start: at("19:30"), teams: ["Orlando Magic"] },
    ]);
    const p = await buildParlay(cleanRequest({ leagues: ["nba"], kind: "props", legs: 2, style: "balanced", starts: [at("19:30")] }), { now: NOW });
    expect(p.legs.filter((l) => l.kind === "prop").map((l) => l.title)).toEqual(["Player 1 20+ points"]);
  });
  it("lists the start times on offer, games counted, not yet started, rounded so near-equal tips are one", async () => {
    events = [...slate(), game("z", "Utah Jazz", "Phoenix Suns", -110, -110, new Date(Date.parse(at("19:00")) + 60_000).toISOString()), game("old", "Toronto Raptors", "New York Knicks", -110, -110, "2026-11-18T16:00:00Z")];
    const s = await parlayStarts(["nba"], { now: NOW });
    expect(s.map((x) => [x.at, x.games])).toEqual([
      [at("19:00"), 3],
      [at("19:30"), 1],
      [at("20:00"), 1],
      [at("22:00"), 1],
    ]);
    expect(s[0].leagues).toEqual(["NBA"]);
  });
  it("finds nothing at a time with no games, and says what the starts are", async () => {
    events = slate();
    const p = await buildParlay(cleanRequest({ leagues: ["nba"], kind: "games", legs: 3, style: "balanced" }), { now: NOW, scope: scopeSaid("the 9:30 games") });
    expect(p.legs).toHaveLength(0);
    expect(p.starts).toHaveLength(4);
  });
});

describe("a long answer from Fam", () => {
  it("is kept whole when it fits, and otherwise ends at a full sentence, never mid-word", () => {
    expect(clip("Short one.", 50)).toBe("Short one.");
    const long = `${"Bam has hit it in 8 of 10. ".repeat(10)}And the parlay misses if any one leg misses.`;
    const out = clip(long, 200);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out.endsWith(".")).toBe(true);
    expect(clip("a".repeat(30) + " " + "b".repeat(30), 40)).toBe(`${"a".repeat(30)}…`);
  });
});

beforeEach(() => {
  slateLines.mockClear();
  events = [
    game("a", "Cleveland Cavaliers", "Memphis Grizzlies", -130, 115),
    game("b", "Miami Heat", "Milwaukee Bucks", 105, -115),
    game("c", "Orlando Magic", "Philadelphia 76ers", -125, 110),
    game("d", "Brooklyn Nets", "Chicago Bulls", -120, 105),
    game("e", "Boston Celtics", "Atlanta Hawks", -140, 125),
    game("f", "Denver Nuggets", "Utah Jazz", 110, -120),
  ];
});

const keys = (p: { legs: { key?: string }[] }) => p.legs.map((l) => l.key);

describe("Build another, with the same choices", () => {
  it("gives a different parlay of player props, not the same one again", async () => {
    const req = cleanRequest({ leagues: ["nba"], kind: "props", legs: 3, style: "balanced" });
    const first = await buildParlay(req, { now: NOW });
    expect(first.legs).toHaveLength(3);
    const second = await buildParlay({ ...req, avoid: keys(first) as string[] }, { now: NOW });
    expect(second.legs).toHaveLength(3);
    expect(second.legs.some((l) => first.legs.some((f) => f.title === l.title))).toBe(false);
    expect(second.notes.join(" ")).not.toMatch(/shown before/);
  });

  it("gives different games for a game-lines parlay", async () => {
    const req = cleanRequest({ leagues: ["nba"], kind: "games", legs: 2, style: "balanced" });
    const first = await buildParlay(req, { now: NOW });
    const second = await buildParlay({ ...req, avoid: keys(first) as string[] }, { now: NOW });
    expect(second.legs).toHaveLength(2);
    expect(second.legs.some((l) => first.legs.some((f) => f.game === l.game))).toBe(false);
  });

  it("when the choices run out, fills from earlier legs and says so rather than coming up short", async () => {
    const req = cleanRequest({ leagues: ["nba"], kind: "props", legs: 3, style: "balanced" });
    const seen = [...Array(6).keys()].map((k) => `p:Player ${k}`);
    const p = await buildParlay({ ...req, avoid: seen }, { now: NOW });
    expect(p.legs).toHaveLength(3);
    expect(p.legs.filter((l) => l.key && seen.includes(l.key))).toHaveLength(1);
    expect(p.notes.join(" ")).toMatch(/2 of these 3 are new/);
  });

  it("says plainly when nothing new is left", async () => {
    const req = cleanRequest({ leagues: ["nba"], kind: "props", legs: 2, style: "balanced" });
    const p = await buildParlay({ ...req, avoid: [...Array(8).keys()].map((k) => `p:Player ${k}`) }, { now: NOW });
    expect(p.legs).toHaveLength(2);
    expect(p.notes.join(" ")).toMatch(/nothing new right now/);
  });

  it("keeps each player leg inside the risk asked for, by Fam's own chance", async () => {
    slateLines.mockImplementationOnce(async () => [{ ...player(0), chance: 0.73, estimate: 0.78 }, player(1), player(2), player(3)]);
    const p = await buildParlay(cleanRequest({ leagues: ["nba"], kind: "props", legs: 3, style: "balanced" }), { now: NOW });
    expect(p.legs.every((l) => l.chance >= 0.42 && l.chance <= 0.68)).toBe(true);
    expect(p.legs.map((l) => l.title)).not.toContain("Player 0 20+ points");
  });

  it("reads only real start times, and only so many", () => {
    expect(cleanRequest({ starts: ["2026-11-19T00:30:00.000Z", "tonight", 7 as never, "2026-11-19T00:30:00.000Z"] }).starts).toEqual(["2026-11-19T00:30:00.000Z"]);
    expect(cleanRequest({ starts: Array.from({ length: 40 }, (_, k) => new Date(NOW + k * 60_000).toISOString()) }).starts).toHaveLength(24);
    expect(cleanRequest({}).starts).toBeUndefined();
  });
  it("reads only well-formed legs to avoid", () => {
    expect(cleanRequest({ avoid: ["p:Jalen Brunson", "g:abc", "m:Memphis at Cleveland", "x:nope", 5 as never, "p:" + "a".repeat(200)] }).avoid).toEqual(["p:Jalen Brunson", "g:abc", "m:Memphis at Cleveland"]);
    expect(cleanRequest({}).avoid).toBeUndefined();
  });
});

describe("another parlay, asked for in the chat", () => {
  const history = [
    {
      q: "give me a 2 leg parlay",
      answer: "",
      game: "2-leg parlay",
      facts: [
        "Leg 1: Jalen Brunson 25+ points (NBA, NYK at TOR), 55% to hit, −122 at Kalshi. Why: Got there in 6 of his last 10 games.",
        "Leg 2: Cleveland to win (NBA, Memphis at Cleveland · Wed 7:30 PM), 58% to hit, −130 at draftkings. Why: The books together put it at 58%.",
      ],
    },
  ];
  it("builds around the legs already given when another one is asked for", () => {
    expect(shownParlayLegs("give me another one", history)).toEqual(["p:Jalen Brunson", "m:Memphis at Cleveland"]);
    expect(shownParlayLegs("a different parlay please", history)).toHaveLength(2);
  });
  it("does not when the ask is just a parlay, or names New York", () => {
    expect(shownParlayLegs("give me a 3 leg parlay", history)).toEqual([]);
    expect(shownParlayLegs("new york knicks parlay", history)).toEqual([]);
  });
});

describe("a plain fact about a player", () => {
  it("is read however it is asked, with the player's name pulled out", () => {
    for (const [q, name, fact] of [
      ["what team is pj washington on", "pj washington", "team"],
      ["which team does Cooper Flagg play for?", "Cooper Flagg", "team"],
      ["who does AG play for", "AG", "team"],
      ["where does wemby play", "wemby", "team"],
      ["what's luka's team", "luka", "team"],
      ["is aaron gordon playing tonight", "aaron gordon", "injury"],
      ["is jokic out", "jokic", "injury"],
      ["what's tatum's status", "tatum", "injury"],
      ["when does lebron play next", "lebron", "next"],
      ["what position does bam play", "bam", "position"],
    ] as const)
      expect(factAsk(q), q).toEqual({ name, fact });
  });
  it("is not confused with asking for picks, or about a game or a line", () => {
    for (const q of ["give me props for the grizzlies game", "is it worth playing the over", "is the lakers game on tonight", "what team should I bet on", "jokic 25+ points", "is that line any good"]) expect(factAsk(q), q).toBeNull();
  });
});

import { leaguesSaid, narrowedTo } from "@/lib/advisor/ask";

describe("Fam keeps to the league asked for", () => {
  const last = [{ q: "how do we beat the books today", answer: "", facts: [], game: "Price gaps tonight" }];
  it("reads the leagues a message names", () => {
    expect(leaguesSaid("Give me an nfl only parlay")).toEqual(["nfl"]);
    expect(leaguesSaid("football and hockey legs")).toEqual(["nfl", "nhl"]);
    expect(leaguesSaid("a college football parlay")).toEqual(["ncaaf"]);
    expect(leaguesSaid("give me a parlay")).toEqual([]);
  });
  it("asks the last request again for a league when that is all the message says", () => {
    expect(narrowedTo("football only please", last)).toBe("how do we beat the books today (NFL only)");
    expect(narrowedTo("just the nba", last)).toBe("how do we beat the books today (NBA only)");
    expect(narrowedTo("what about hockey", last)).toBe("how do we beat the books today (NHL only)");
    // Anything more is a request of its own, read as it stands.
    expect(narrowedTo("Give me an nfl only parlay and give me some proper stats", last)).toBeNull();
    expect(narrowedTo("nfl only", [])).toBeNull();
  });
});

import { orderFromWords } from "@/lib/advisor/ask";
import { propLegs } from "@/lib/advisor/props";
import { defenceAsk, statsFor } from "@/lib/advisor/defence";

describe("a parlay asked for is read as a whole order", () => {
  it("keeps the legs named, the league, the day and the count with 'N more'", () => {
    const o = orderFromWords("give me a an nfl parlay for today. im thinking one leg is a daniel jones int. one leg is foster 1+ reception. i want three more legs")!;
    expect(o.leagues).toEqual(["nfl"]);
    expect(o.day).toBe("today");
    expect(o.total).toBe(5);
    expect(o.lines.map((l) => [l.player, l.stat, l.line, l.under])).toEqual([
      ["daniel jones", "interceptions", 1, false],
      ["foster", "receptions", 1, false],
    ]);
  });
  it("reads a mix of kinds of bet apart from a mix of leagues", () => {
    expect(orderFromWords("5 leg parlay tomorrow, a mix of game lines and player props")!.bets).toBe("both");
    expect(orderFromWords("5 leg parlay tomorrow, mix of nba and nhl game lines")!.bets).toBe("games");
  });
  it("reads a yes-or-no football stat with no number as one or more, and singular stat words", () => {
    expect(propLegs("kelce td")).toMatchObject([{ stat: "touchdowns", line: 1 }]);
    expect(propLegs("josh allen 2 passing tds")).toMatchObject([{ stat: "passTds", line: 2 }]);
    expect(propLegs("moreau 2+ catch")).toMatchObject([{ stat: "receptions", line: 2 }]);
    expect(propLegs("stroud 1+ td pass")).not.toMatchObject([{ stat: "touchdowns" }]);
  });
});

describe("defence questions cover football positions", () => {
  it("reads tight ends, running backs and receivers, with their own stats", () => {
    expect(defenceAsk("how do the colts defend against tight ends")).toMatchObject({ team: "colts", positions: ["TE"], stats: ["receptions", "recYards"] });
    expect(defenceAsk("do the texans give up a lot of rushing yards to running backs")).toMatchObject({ positions: ["RB"], stats: ["rushYards"] });
    expect(defenceAsk("how many rebounds do centers get against the jazz")).toMatchObject({ positions: ["C"], stats: ["rebounds"] });
  });
  it("keeps only the stats of the position's sport, whoever supplied them", () => {
    expect(statsFor(["TE"], ["points", "rebounds", "assists"])).toEqual(["receptions", "recYards"]);
    expect(statsFor(["RB"], ["points", "rushYards"])).toEqual(["rushYards"]);
    expect(statsFor(["C"], ["receptions", "rebounds"])).toEqual(["rebounds"]);
    expect(statsFor(["C"], [])).toEqual(["points", "rebounds", "assists"]);
  });
});
