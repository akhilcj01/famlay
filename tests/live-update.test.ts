import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BetError, createBet, createParlay, placePick, postLineUpdate, settleBet } from "@/lib/bets";
import { prisma as appPrisma } from "@/lib/db";
import {
  LIVE_MAX_P,
  LIVE_MIN_P,
  MAX_LINE_UPDATES,
  clampNormalize,
  cleanUpdateText,
  describeMoves,
  mainSides,
  mathReprice,
  raceProb,
  readUpdate,
  teamNamesFromContext,
  withParlays,
  type LiveInput,
  type LiveMarket,
} from "@/lib/live-math";
import { applyModelOutput, cleanSummary, enforceDecided, repriceForUpdate } from "@/lib/live-update";
import { priceOutcomes } from "@/lib/odds/american";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput, Market } from "@/lib/odds/types";

/**
 * Live updates: what the math fallback reads out of an update and how it moves the lines
 * (lib/live-math.ts), how model output is validated (lib/live-update.ts), and postLineUpdate against
 * the throwaway SQLite DB: who may post, what is written, and that locked picks keep their odds.
 */

// ---------------------------------------------------------------------------------------------
// Fixtures: the owner's game. Two teams of people, playing FIFA as Colombia and Argentina.

const CONTEXT = "Me and AJ are playing as Colombia against TJ and Rishi as Argentina, 2v2 FIFA. Loser buys dinner.";
const two = (key: string, kind: string, label: string, a: [string, string, number], b: [string, string, number], extra: Partial<LiveMarket> = {}): LiveMarket => ({
  key,
  kind,
  label,
  line: null,
  outcomes: [
    { key: a[0], label: a[1], prob: a[2] },
    { key: b[0], label: b[1], prob: b[2] },
  ],
  ...extra,
});
const winner = (pA = 0.5) => two("ml", "moneyline", "Winner", ["a", "Akhil + AJ", pA], ["b", "TJ + Rishi", 1 - pA]);
const total = (line: number, over = 0.4) => two("tot", "total", `Total goals ${line}`, ["over", `Over ${line}`, over], ["under", `Under ${line}`, 1 - over], { line });
const btts = () => two("btts", "prop", "Both teams score", ["yes", "Yes", 0.6], ["no", "No", 0.4]);
const parlay = (pA = 0.5, over = 0.4) =>
  two("par", "custom", "Parlay: Akhil + AJ + Over 4.5 goals", ["yes", "All legs hit", pA * over], ["no", "Any leg misses", 1 - pA * over], { legs: [{ key: "ml", outcome: "a" }, { key: "tot", outcome: "over" }] });
const game = (text: string, extra: Partial<LiveInput> = {}): LiveInput => ({
  title: "Akhil + AJ vs TJ + Rishi, fifa",
  context: CONTEXT,
  creator: "Akhil",
  poster: "Akhil",
  markets: [winner(), total(4.5), btts(), parlay()],
  updates: [],
  text,
  ...extra,
});
const p = (r: { probs: Record<string, Record<string, number>> }, market: string, outcome: string) => r.probs[market]?.[outcome];
const sidesOf = (markets: LiveMarket[]) => mainSides(markets)!.sides;
const read = (text: string, o: { poster?: 0 | 1 | null; about?: string; target?: number | null } = {}) => {
  const sides = sidesOf([winner()]);
  return readUpdate(text, { sides, teams: teamNamesFromContext(CONTEXT, sides, "Akhil"), posterSide: o.poster ?? null, about: o.about ?? "fifa goals", target: o.target ?? null });
};

describe("cleaning an update", () => {
  it("is one line of 2 to 280 characters", () => {
    expect(cleanUpdateText("  Halftime,\n\n 3-2   Colombia \t")).toBe("Halftime, 3-2 Colombia");
    expect(cleanUpdateText("x")).toBeNull();
    expect(cleanUpdateText("   ")).toBeNull();
    expect(cleanUpdateText("a".repeat(280))).toHaveLength(280);
    expect(cleanUpdateText("a".repeat(281))).toBeNull();
    expect(cleanUpdateText(42)).toBeNull();
    expect(cleanUpdateText(undefined)).toBeNull();
  });

  it("clamps and renormalizes a market", () => {
    expect(clampNormalize([0.7, 0.3])).toEqual([0.7, 0.3]);
    const decided = clampNormalize([1, 0]);
    expect(decided[0]).toBeCloseTo(LIVE_MAX_P, 6);
    expect(decided[1]).toBeCloseTo(LIVE_MIN_P, 6);
    const three = clampNormalize([2, 1, 1]);
    expect(three.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(three[0]).toBeCloseTo(0.5, 9);
    expect(clampNormalize([Number.NaN, 0]).every((x) => x >= LIVE_MIN_P && x <= LIVE_MAX_P)).toBe(true);
  });
});

describe("reading the score, the leader and the clock", () => {
  it("finds the in-game team names in the context", () => {
    const sides = sidesOf([winner()]);
    expect(teamNamesFromContext(CONTEXT, sides, "Akhil")).toMatchObject({ colombia: 0, argentina: 1 });
    expect(teamNamesFromContext("Colombia (me and AJ) vs Argentina (TJ and Rishi)", sides, "Akhil")).toMatchObject({ colombia: 0, argentina: 1 });
    expect(teamNamesFromContext("AJ and Akhil got Colombia, TJ and Rishi got Argentina", sides, null)).toMatchObject({ colombia: 0, argentina: 1 });
    expect(teamNamesFromContext("2v2 fifa, we're Colombia they're Argentina", sides, "Akhil")).toMatchObject({ colombia: 0, argentina: 1 });
    // "we" with nobody to pin it on: the name is not handed to whoever happens to be mentioned nearby.
    expect(teamNamesFromContext("TJ and Rishi against AJ and Akhil, we're Colombia", sides, "somebody_else").colombia).toBeUndefined();
    expect(teamNamesFromContext(null, sides, "Akhil")).toEqual({});
  });

  it("the owner's update: the score is 3-2, Colombia winning, at halftime", () => {
    const r = read("Halftime now. The score is 3-2, Colombia is winning");
    expect(r).toMatchObject({ score: [3, 2], leader: 0, bySide: [3, 2], elapsed: 0.5, final: false, tied: false, when: "Halftime" });
  });

  it.each([
    ["halftime, 3-2 Colombia", [3, 2], 0],
    ["3 to 2 Argentina", [2, 3], 1],
    ["Argentina losing 3-2 to Colombia", [3, 2], 0],
    ["Colombia 3, Argentina 2", [3, 2], 0],
    ["Argentina 2 Colombia 3 at the half", [3, 2], 0],
    ["Colombia vs Argentina, 1-3", [1, 3], 1],
    ["three two Colombia".replace("three two", "three to two"), [3, 2], 0],
    ["TJ and Rishi are up 2-1", [1, 2], 1],
    ["AJ's team is down 0-2", [0, 2], 1],
    ["2 nil Argentina".replace("2 nil", "2-0"), [0, 2], 1],
  ] as const)("score and leader: %s", (text, bySide, leader) => {
    const r = read(text);
    expect(r.bySide).toEqual(bySide);
    expect(r.leader).toBe(leader);
  });

  it("a margin without a score: up 2, down 1", () => {
    expect(read("Colombia up 2")).toMatchObject({ score: null, margin: 2, leader: 0 });
    expect(read("Argentina is up by 2")).toMatchObject({ margin: 2, leader: 1 });
    expect(read("Colombia down 1 late")).toMatchObject({ margin: 1, leader: 1, elapsed: 0.88 });
    // "we" and "they" are relative to whoever posts.
    expect(read("we're up 2", { poster: 0 })).toMatchObject({ margin: 2, leader: 0 });
    expect(read("we're up 2", { poster: 1 })).toMatchObject({ margin: 2, leader: 1 });
    expect(read("they are up 2", { poster: 0 })).toMatchObject({ margin: 2, leader: 1 });
    // Nobody to pin "we" on: the margin is read, the leader is not.
    expect(read("we're up 2")).toMatchObject({ margin: 2, leader: null });
  });

  it("tied games", () => {
    expect(read("tied at 1")).toMatchObject({ score: [1, 1], tied: true, leader: null, bySide: [1, 1] });
    expect(read("it's 2-2")).toMatchObject({ score: [2, 2], tied: true });
    expect(read("2 all at the half")).toMatchObject({ score: [2, 2], tied: true, elapsed: 0.5 });
    expect(read("all square going into the fourth quarter", { about: "basketball" })).toMatchObject({ tied: true, score: null, elapsed: 0.75 });
  });

  it("a score with no way to tell who has which number", () => {
    expect(read("it's 3-2")).toMatchObject({ score: [3, 2], leader: null, bySide: null });
  });

  it.each([
    ["halftime", 0.5],
    ["at the half it's 1-0 Colombia", 0.5],
    ["60th minute", 60 / 90],
    ["75' and it's 2-1 Colombia", 75 / 90],
    ["5 minutes left", 85 / 90],
    ["10 mins to go", 80 / 90],
    ["second half, 1-1", 0.75],
    ["start of the second half", 0.5],
    ["early in the first half", 0.1],
    ["extra time", 0.97],
    ["final score 3-2 Colombia", 1],
    ["full time", 1],
    ["just kicked off", 0.05],
  ] as const)("soccer clock: %s", (text, elapsed) => {
    expect(read(text).elapsed).toBeCloseTo(elapsed, 6);
  });

  it.each([
    ["end of the first quarter", 0.25],
    ["after the third quarter", 0.75],
    ["start of the fourth quarter", 0.75],
    ["in the 2nd quarter", 0.375],
    ["late in the fourth quarter", (3 + 0.85) / 4],
    ["Q3, 60-52", 0.625],
    ["3 minutes left in the fourth quarter", (3 + (1 - 3 / 12)) / 4],
    ["halftime", 0.5],
    ["6 minutes left", 1 - 6 / 48],
  ] as const)("quarters: %s", (text, elapsed) => {
    expect(read(text, { about: "nba 2k basketball" }).elapsed).toBeCloseTo(elapsed, 6);
  });

  it("minutes and ordinals are never mistaken for a score", () => {
    expect(read("60th minute").score).toBeNull();
    expect(read("5 minutes left").score).toBeNull();
    expect(read("over 4.5 looks good").score).toBeNull();
    expect(read("in the 2nd quarter").score).toBeNull();
    expect(read("nothing happening yet")).toMatchObject({ score: null, margin: null, tied: false, elapsed: null });
  });

  it("first to 11 and it's 8-6: the target is not half of a score", () => {
    const r = read("first to 11 and it's 8-6 Colombia", { about: "pickup basketball" });
    expect(r).toMatchObject({ target: 11, score: [8, 6], leader: 0, bySide: [8, 6] });
    expect(read("8-6 Argentina", { about: "game to 11", target: 11 })).toMatchObject({ target: 11, bySide: [6, 8] });
  });
});

describe("the math fallback re-prices the lines", () => {
  it("the owner's case: halftime, 3-2, Colombia winning", () => {
    const r = mathReprice(game("Halftime, the score is 3-2, Colombia winning"));
    expect(r.source).toBe("math");
    // Akhil + AJ are Colombia (from the context, not the labels): an even match becomes about 71 / 29.
    expect(p(r, "ml", "a")).toBeGreaterThan(0.66);
    expect(p(r, "ml", "a")).toBeLessThan(0.78);
    expect(p(r, "ml", "a")! + p(r, "ml", "b")!).toBeCloseTo(1, 9);
    // Five goals already: over 4.5 is decided and sits at the clamp.
    expect(p(r, "tot", "over")).toBeCloseTo(LIVE_MAX_P, 6);
    expect(p(r, "tot", "under")).toBeCloseTo(LIVE_MIN_P, 6);
    // Both have scored.
    expect(p(r, "btts", "yes")).toBeCloseTo(LIVE_MAX_P, 6);
    // The parlay is the product of its legs' new prices.
    expect(p(r, "par", "yes")).toBeCloseTo(p(r, "ml", "a")! * p(r, "tot", "over")!, 9);
    expect(r.summary).toMatch(/^Halftime, 3-2: Akhil \+ AJ 50% to 7\d%/);
    expect(r.summary).toContain("Over 4.5 is all but decided");
    // Nothing private rides along: the summary is labels and percents.
    expect(r.summary).not.toMatch(/dinner|Colombia|Argentina/i);
  });

  it("the same update the other way round moves the line the other way", () => {
    const r = mathReprice(game("halftime, 3-2 Argentina"));
    expect(p(r, "ml", "b")).toBeGreaterThan(0.66);
    expect(p(r, "ml", "a")).toBeLessThan(0.34);
    expect(p(r, "par", "yes")).toBeCloseTo(p(r, "ml", "a")! * p(r, "tot", "over")!, 9);
  });

  it("club names in the side labels work without any context", () => {
    const markets = [two("ml", "moneyline", "Winner", ["a", "Akhil + AJ (Colombia)", 0.5], ["b", "TJ + Rishi (Argentina)", 0.5]), total(4.5)];
    const r = mathReprice(game("the score is 3-2, Colombia winning, halftime", { context: null, markets }));
    expect(p(r, "ml", "a")).toBeGreaterThan(0.66);
    expect(p(r, "tot", "over")).toBeCloseTo(LIVE_MAX_P, 6);
  });

  it("a lead is worth more the less time is left", () => {
    const at = (text: string) => p(mathReprice(game(text)), "ml", "a")!;
    const early = at("1-0 Colombia, 10th minute");
    const half = at("1-0 Colombia at halftime");
    const late = at("1-0 Colombia, 85th minute");
    expect(early).toBeGreaterThan(0.5);
    expect(half).toBeGreaterThan(early);
    expect(late).toBeGreaterThan(half);
    expect(late).toBeGreaterThan(0.9);
    expect(at("final score 1-0 Colombia")).toBeCloseTo(LIVE_MAX_P, 6);
    // Two up beats one up.
    expect(at("2-0 Colombia at halftime")).toBeGreaterThan(half);
  });

  it("the pre-game line is the team strength: a favorite who is behind keeps more of a chance", () => {
    const behind = (pA: number) => p(mathReprice(game("0-1 Argentina at halftime", { markets: [winner(pA), total(4.5)] })), "ml", "a")!;
    expect(behind(0.75)).toBeGreaterThan(behind(0.5) + 0.05);
    expect(behind(0.5)).toBeGreaterThan(behind(0.25) + 0.05);
    // The opening price, not a price an earlier update already moved, is what implies strength.
    const moved = winner(0.3);
    moved.outcomes[0].openProb = 0.75;
    moved.outcomes[1].openProb = 0.25;
    expect(p(mathReprice(game("0-1 Argentina at halftime", { markets: [moved, total(4.5)] })), "ml", "a")).toBeCloseTo(behind(0.75), 6);
    // Level at the half, the favorite is still the favorite.
    const level = p(mathReprice(game("1-1 at halftime", { markets: [winner(0.7), total(2.5, 0.5)] })), "ml", "a")!;
    expect(level).toBeGreaterThan(0.55);
    expect(level).toBeLessThan(0.7);
  });

  it("totals move with the goals so far and the time left", () => {
    const over = (text: string, line = 4.5, open = 0.4) => p(mathReprice(game(text, { markets: [winner(), total(line, open)] })), "tot", "over");
    // A slow half: the over drifts out. A fast one: it shortens.
    expect(over("0-0 at halftime")).toBeLessThan(0.15);
    expect(over("2-2 at halftime")).toBeGreaterThan(0.6);
    expect(over("2-2 at halftime")).toBeLessThan(LIVE_MAX_P);
    // Same score, less time: less chance of the goal still needed.
    expect(over("2-2, 85th minute")!).toBeLessThan(over("2-2 at halftime")!);
    // Decided either way sits at the clamp.
    expect(over("3-2 Colombia, 60th minute")).toBeCloseTo(LIVE_MAX_P, 6);
    expect(over("final score 2-1 Colombia")).toBeCloseTo(LIVE_MIN_P, 6);
    // A score moves the total even when nobody said who is ahead; the winner line stays put.
    const r = mathReprice(game("it's 3-2"));
    expect(p(r, "tot", "over")).toBeCloseTo(LIVE_MAX_P, 6);
    expect(r.probs.ml).toBeUndefined();
    // One side's own total uses that side's goals.
    const own = mathReprice(game("3-0 Colombia at halftime", { markets: [winner(), two("aj", "total", "Akhil + AJ goals 2.5", ["over", "Over 2.5", 0.3], ["under", "Under 2.5", 0.7], { line: 2.5 }), two("tj", "total", "TJ + Rishi goals 2.5", ["over", "Over 2.5", 0.3], ["under", "Under 2.5", 0.7], { line: 2.5 })] }));
    expect(p(own, "aj", "over")).toBeCloseTo(LIVE_MAX_P, 6);
    expect(p(own, "tj", "over")).toBeLessThan(0.3);
  });

  it("leaves lines it cannot reason about exactly where they were", () => {
    const markets = [
      winner(),
      two("corners", "total", "Total corners 8.5", ["over", "Over 8.5", 0.5], ["under", "Under 8.5", 0.5], { line: 8.5 }),
      two("messi", "total", "Messi goals 1.5", ["over", "Over 1.5", 0.3], ["under", "Under 1.5", 0.7], { line: 1.5 }),
      two("rage", "custom", "Rishi rage quits", ["yes", "Yes", 0.2], ["no", "No", 0.8]),
      { key: "mvp", kind: "winner", label: "Man of the match", line: null, outcomes: [{ key: "o0", label: "Akhil", prob: 0.25 }, { key: "o1", label: "AJ", prob: 0.25 }, { key: "o2", label: "TJ", prob: 0.25 }, { key: "o3", label: "Rishi", prob: 0.25 }] },
    ];
    const r = mathReprice(game("halftime, 3-2 Colombia", { markets }));
    expect(Object.keys(r.probs)).toEqual(["ml"]);
  });

  it("three-way lines keep the draw as its own side", () => {
    const markets: LiveMarket[] = [{ key: "ml", kind: "moneyline", label: "Match result", line: null, outcomes: [{ key: "a", label: "Akhil + AJ", prob: 0.4 }, { key: "draw", label: "Draw", prob: 0.25 }, { key: "b", label: "TJ + Rishi", prob: 0.35 }] }];
    const level = mathReprice(game("1-1, 85th minute", { markets }));
    expect(p(level, "ml", "draw")).toBeGreaterThan(0.6);
    expect(Object.values(level.probs.ml).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    const done = mathReprice(game("final score 1-1", { markets }));
    expect(p(done, "ml", "draw")).toBeGreaterThan(0.98);
    const ahead = mathReprice(game("2-1 Colombia, 85th minute", { markets }));
    expect(p(ahead, "ml", "a")).toBeGreaterThan(0.85);
    expect(p(ahead, "ml", "b")).toBeLessThan(0.03);
  });

  it("spreads and wins-by props ride the same model", () => {
    const markets = [
      winner(),
      two("sp", "moneyline", "Spread", ["a", "Akhil + AJ -1.5", 0.3], ["b", "TJ + Rishi +1.5", 0.7], { line: -1.5 }),
      two("by2", "prop", "Akhil + AJ win by 2+", ["yes", "Yes", 0.3], ["no", "No", 0.7]),
    ];
    const r = mathReprice(game("3-0 Colombia, 80th minute", { markets }));
    expect(p(r, "ml", "a")).toBeGreaterThan(0.98);
    expect(p(r, "sp", "a")).toBeGreaterThan(0.9);
    expect(p(r, "by2", "yes")).toBeCloseTo(p(r, "sp", "a")!, 6);
    const tight = mathReprice(game("1-0 Colombia, 80th minute", { markets }));
    expect(p(tight, "sp", "a")).toBeLessThan(0.3);
    expect(p(tight, "ml", "a")).toBeGreaterThan(0.85);
  });

  it("high-scoring games use the margin and the clock", () => {
    const hoops = (text: string, pA = 0.5) =>
      mathReprice({
        title: "Akhil vs TJ, nba 2k",
        context: "Me vs TJ in 2K, I'm the Lakers and TJ is the Celtics",
        creator: "Akhil",
        poster: "TJ",
        markets: [two("ml", "moneyline", "Winner", ["a", "Akhil", pA], ["b", "TJ", 1 - pA]), two("tot", "total", "Total points 120.5", ["over", "Over 120.5", 0.5], ["under", "Under 120.5", 0.5], { line: 120.5 })],
        updates: [],
        text,
      });
    const half = hoops("Lakers up 10 at halftime");
    expect(p(half, "ml", "a")).toBeGreaterThan(0.75);
    expect(p(half, "ml", "a")).toBeLessThan(0.95);
    expect(p(hoops("Lakers up 10, end of the third quarter"), "ml", "a")!).toBeGreaterThan(p(half, "ml", "a")!);
    // "we" is TJ here (the poster), and TJ is the Celtics.
    expect(p(hoops("we're up 10 at halftime"), "ml", "b")).toBeCloseTo(p(half, "ml", "a")!, 6);
    expect(p(hoops("Celtics 70, Lakers 55 at the half"), "ml", "b")).toBeGreaterThan(0.8);
    // 125 at the half on a 120.5 line: over is in.
    expect(p(hoops("Celtics 70, Lakers 55 at the half"), "tot", "over")).toBeCloseTo(LIVE_MAX_P, 6);
    expect(p(hoops("20-18 Lakers at halftime"), "tot", "over")).toBeLessThan(0.1);
    expect(p(hoops("final 101-99 Lakers"), "ml", "a")).toBeCloseTo(LIVE_MAX_P, 6);
  });

  it("first to 11 at 8-6 is a race, with the pre-game line as the per-point edge", () => {
    expect(raceProb(3, 5, 0.5)).toBeCloseTo(0.7734375, 9); // needs 3 before the other gets 5
    expect(raceProb(0, 4, 0.5)).toBe(1);
    expect(raceProb(2, 0, 0.5)).toBe(0);
    const race = (text: string, pA = 0.5) =>
      mathReprice({ title: "Akhil vs TJ, pickup basketball", context: "Me vs TJ, first to 11", creator: "Akhil", poster: "Akhil", markets: [two("ml", "moneyline", "First to 11", ["a", "Akhil", pA], ["b", "TJ", 1 - pA], { line: 11 })], updates: [], text });
    expect(p(race("first to 11 and it's 8-6, I'm winning"), "ml", "a")).toBeCloseTo(0.7734375, 4);
    expect(p(race("8-6 TJ"), "ml", "a")).toBeCloseTo(1 - 0.7734375, 4);
    // The same score with a 70% pre-game favorite in front is safer still.
    expect(p(race("8-6 Akhil", 0.7), "ml", "a")!).toBeGreaterThan(0.85);
    expect(p(race("11-9 TJ"), "ml", "b")).toBeCloseTo(LIVE_MAX_P, 6);
    // A race needs both scores.
    const vague = race("I'm up 2");
    expect(vague.probs).toEqual({});
    expect(vague.summary).toMatch(/No line moved/);
  });

  it("with nothing to go on it moves nothing and says so", () => {
    for (const text of ["great game so far", "AJ just hit the post", "this is getting heated"]) {
      const r = mathReprice(game(text));
      expect(r.probs).toEqual({});
      expect(r.summary).toMatch(/^No line moved/);
    }
    const noLeader = mathReprice(game("someone is up 1", { markets: [winner()] }));
    expect(noLeader.probs).toEqual({});
    expect(noLeader.summary).toMatch(/not who is ahead/);
  });

  it("parlays always follow their legs, moved or not", () => {
    const markets = [winner(), total(4.5), parlay()];
    // Only the winner moves ("up 1" has no total): the parlay still re-prices from it.
    const r = mathReprice(game("Colombia up 1 at halftime", { markets }));
    expect(r.probs.tot).toBeUndefined();
    expect(p(r, "par", "yes")).toBeCloseTo(p(r, "ml", "a")! * 0.4, 9);
    // withParlays ignores whatever was passed in for the parlay itself.
    const forced = withParlays(markets, { ml: { a: 0.8, b: 0.2 }, par: { yes: 0.99, no: 0.01 } });
    expect(forced.par.yes).toBeCloseTo(0.8 * 0.4, 9);
    expect(forced.par.no).toBeCloseTo(1 - 0.8 * 0.4, 9);
    // A parlay whose leg is gone is left alone.
    expect(withParlays([winner(), parlay()], { ml: { a: 0.8, b: 0.2 } }).par).toBeUndefined();
  });

  it("the summary is built from labels and percents only", () => {
    expect(describeMoves("Halftime, 3-2", [{ market: "Winner", side: "AJ", from: 0.5, to: 0.71, decided: false }])).toBe("Halftime, 3-2: AJ 50% to 71%.");
    expect(describeMoves("", [])).toBe("No line moved.");
    expect(describeMoves("halftime", [], "Nothing to price.")).toBe("Halftime. Nothing to price.");
    const many = Array.from({ length: 4 }, (_, i) => ({ market: `M${i}`, side: `Side ${i}`, from: 0.4, to: 0.6, decided: false }));
    expect(describeMoves("Late", many)).toBe("Late: Side 0 40% to 60%, Side 1 40% to 60%, and 2 more lines moved.");
  });
});

describe("model output is validated before it is trusted", () => {
  const markets = [winner(), total(4.5), parlay(), { key: "mvp", kind: "winner", label: "MVP", line: null, outcomes: [{ key: "o0", label: "Akhil", prob: 0.4 }, { key: "o1", label: "AJ", prob: 0.3 }, { key: "o2", label: "TJ", prob: 0.3 }] }];

  it("clamps, renormalizes, ignores unknown keys and leaves omitted lines alone", () => {
    const out = applyModelOutput(markets, {
      summary: "Colombia lead at the half.",
      markets: [
        { key: "ml", outcomes: [{ key: "a", prob: 0.8 }, { key: "b", prob: 0.3 }] }, // sums to 1.1
        { key: "tot", outcomes: [{ key: "over", prob: 1 }, { key: "under", prob: 0 }] }, // decided
        { key: "ghost", outcomes: [{ key: "a", prob: 0.5 }, { key: "b", prob: 0.5 }] }, // not a line on this bet
        { key: "par", outcomes: [{ key: "yes", prob: 0.99 }, { key: "no", prob: 0.01 }] }, // parlays are derived, never taken
      ],
    })!;
    expect(out.probs.ml.a).toBeCloseTo(0.8 / 1.1, 9);
    expect(out.probs.ml.b).toBeCloseTo(0.3 / 1.1, 9);
    expect(out.probs.tot.over).toBeCloseTo(LIVE_MAX_P, 6);
    expect(out.probs.tot.under).toBeCloseTo(LIVE_MIN_P, 6);
    expect(out.probs.ghost).toBeUndefined();
    expect(out.probs.par).toBeUndefined();
    expect(out.probs.mvp).toBeUndefined(); // omitted: unchanged
    expect(out.summary).toBe("Colombia lead at the half.");
  });

  it("drops a line with a missing, unknown or out-of-range side; implies the other side of a two-way", () => {
    const out = applyModelOutput(markets, {
      summary: "",
      markets: [
        { key: "ml", outcomes: [{ key: "a", prob: 0.7 }] }, // two-way: b is implied
        { key: "tot", outcomes: [{ key: "over", prob: 1.4 }, { key: "under", prob: 0.2 }] }, // 1.4 is not a probability
        { key: "mvp", outcomes: [{ key: "o0", prob: 0.5 }, { key: "zzz", prob: 0.5 }] }, // unknown side, two missing
      ],
    })!;
    expect(out.probs.ml).toEqual({ a: 0.7, b: 0.30000000000000004 });
    expect(out.probs.tot).toBeUndefined();
    expect(out.probs.mvp).toBeUndefined();
    expect(applyModelOutput(markets, "nope")).toBeNull();
    expect(applyModelOutput(markets, { summary: 3, markets: "x" })).toEqual({ probs: {}, summary: "" });
  });

  it("cleans the summary and refuses anything amount-shaped", () => {
    expect(cleanSummary("Colombia lead 3-2 at the half \u2014 over 4.5 is in.")).toBe("Colombia lead 3-2 at the half, over 4.5 is in.");
    expect(cleanSummary("  Colombia lead\n3-2.  ")).toBe("Colombia lead 3-2.");
    expect(cleanSummary("Colombia lead, so the loser buys dinner soon.")).toBe("");
    expect(cleanSummary("AJ is closer to winning $20.")).toBe("");
    expect(cleanSummary("That is 2 meals on the line now.")).toBe("");
    expect(cleanSummary("ok")).toBe("");
    expect(cleanSummary("3-3 Akhil+AJ 0.51 TJ+Rishi 0.49; over 5.5 locked 0.995")).toBe("");
    expect(cleanSummary("x".repeat(400)).length).toBeLessThanOrEqual(200);
  });

  it("a line the math can see is decided overrides the model's opinion of it", () => {
    const math = mathReprice(game("halftime, 3-2 Colombia")).probs;
    const model = { ml: { a: 0.8, b: 0.2 }, tot: { over: 0.5, under: 0.5 }, btts: { yes: 0.58, no: 0.42 }, rage: { yes: 0.3, no: 0.7 } };
    const out = enforceDecided(model, { ml: math.ml, tot: math.tot, btts: math.btts });
    expect(out.ml).toEqual(model.ml); // an opinion: the model's stands
    expect(out.rage).toEqual(model.rage);
    expect(out.tot.over).toBeCloseTo(LIVE_MAX_P, 6); // five goals against 4.5 is not an opinion
    expect(out.btts.yes).toBeCloseTo(LIVE_MAX_P, 6);
  });

  it("with no API key the math prices it", async () => {
    const r = await repriceForUpdate(game("halftime, 3-2 Colombia"), { userId: "u1" });
    expect(r.source).toBe("math");
    expect(r.probs.ml.a).toBeGreaterThan(0.66);
    expect(r.probs.par.yes).toBeCloseTo(r.probs.ml.a * r.probs.tot.over, 9);
  });
});

// ---------------------------------------------------------------------------------------------
// postLineUpdate against the DB

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `lu${Date.now().toString(36)}`;
let akhil: string, tj: string, aj: string, outsider: string, member: string, groupId: string;
let akhilName: string;

const input: AnyInput = { template: "ANY", prompt: "2v2 fifa", participants: ["Akhil", "AJ", "TJ", "Rishi"], category: "video_games" };
const lines = (fixed = true): Market[] => [
  buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: `${akhilName} + AJ`, prob: 0.5 }, { key: "b", label: "TJ + Rishi", prob: 0.5 }], 0, { fixed }),
  buildMarket("tot", "total", "Total goals 4.5", [{ key: "over", label: "Over 4.5", prob: 0.4 }, { key: "under", label: "Under 4.5", prob: 0.6 }], 0, { line: 4.5, fixed }),
  buildMarket("rage", "custom", "Rishi rage quits", [{ key: "yes", label: "Yes", prob: 0.2 }, { key: "no", label: "No", prob: 0.8 }], 0, { fixed }),
];
const mk = (extra: Partial<Parameters<typeof createBet>[1]> = {}) =>
  createBet(db, { creatorId: akhil, title: "2v2 fifa", input, markets: lines(), why: [], stakeType: "MONEY", stakeAmount: 10, context: `Me and AJ are playing as Colombia against TJ and Rishi as Argentina. Loser buys dinner.`, ...extra });
const load = (betId: string) =>
  db.bet.findUniqueOrThrow({ where: { id: betId }, include: { updates: { orderBy: { createdAt: "asc" } }, markets: { orderBy: { sort: "asc" }, include: { outcomes: { orderBy: { sort: "asc" }, include: { ticks: { orderBy: { createdAt: "asc" } } } }, picks: true } } } });
type Loaded = Awaited<ReturnType<typeof load>>;
const o = (bet: Loaded, key: string, outcome: string) => bet.markets.find((m) => m.key === key)!.outcomes.find((x) => x.key === outcome)!;

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: `${tag}${n}`, usernameKey: `${tag}${n}`, email: `${tag}${n}@live.test` } });
  const users = await Promise.all([u("akhil"), u("tj"), u("aj"), u("out"), u("mem")]);
  [akhil, tj, aj, outsider, member] = users.map((x) => x.id);
  akhilName = users[0].username;
  const g = await db.group.create({ data: { name: `${tag} crew`, inviteCode: `${tag}code`, members: { create: [{ userId: akhil }, { userId: member }] } } });
  groupId = g.id;
});
afterAll(() => db.$disconnect());

describe("postLineUpdate", () => {
  it("re-prices the lines that moved, writes ticks, the update and a feed row", async () => {
    const bet0 = await mk();
    const at = new Date(Date.now() + 1000);
    const r = await postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "Halftime.\nThe score is 3-2,   Colombia winning", at });
    expect(r.source).toBe("math");
    expect(r.moved).toBe(2);
    const bet = await load(bet0.id);
    // The winner line: about 71 / 29, stored as model and live price, with odds to match.
    const a = o(bet, "ml", "a");
    const b = o(bet, "ml", "b");
    expect(a.prob).toBeGreaterThan(0.66);
    expect(a.prob).toBeLessThan(0.78);
    expect(a.modelProb).toBe(a.prob);
    expect(a.prob + b.prob).toBeCloseTo(1, 9);
    expect([a.odds, b.odds]).toEqual(priceOutcomes([a.prob, b.prob], 0).map((x) => x.odds));
    expect(a.odds).toBeLessThan(-190);
    expect(b.odds).toBeGreaterThan(190);
    // The total is decided: at the clamp.
    expect(o(bet, "tot", "over").prob).toBeCloseTo(0.995, 6);
    expect(o(bet, "tot", "over").odds).toBe(-9900);
    // A tick per side of each moved line (opening + this one), stamped with the update's time.
    for (const out of [a, b, o(bet, "tot", "over"), o(bet, "tot", "under")]) {
      expect(out.ticks).toHaveLength(2);
      expect(out.ticks[0].prob).not.toBeCloseTo(out.prob, 3);
      expect(out.ticks[1].prob).toBe(out.prob);
      expect(out.ticks[1].odds).toBe(out.odds);
      expect(out.ticks[1].createdAt.getTime()).toBe(at.getTime());
    }
    // The line the score says nothing about is untouched: same price, no new tick.
    expect(o(bet, "rage", "yes")).toMatchObject({ prob: 0.2, modelProb: 0.2, odds: 400 });
    expect(o(bet, "rage", "yes").ticks).toHaveLength(1);
    // These were fixed lines: an update is an explicit re-price, so they moved anyway.
    expect(bet.markets.every((m) => m.fixed)).toBe(true);
    // The update row: cleaned to one line, with the math's summary.
    expect(bet.updates).toHaveLength(1);
    expect(bet.updates[0]).toMatchObject({ userId: akhil, text: "Halftime. The score is 3-2, Colombia winning", source: "math" });
    expect(bet.updates[0].summary).toMatch(/^Halftime, 3-2: .* 50% to 7\d%/);
    expect(bet.updates[0].summary).not.toMatch(/dinner/i);
    const feed = await db.activity.findMany({ where: { betId: bet.id, type: "LINE_UPDATE" } });
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ userId: akhil, text: "posted an update: Halftime. The score is 3-2, Colombia winning on “2v2 fifa”" });
    expect(bet.updatedAt.getTime()).toBe(at.getTime());
  });

  it("locked picks keep their odds and stake; new picks get the new price", async () => {
    const bet0 = await mk();
    let bet = await load(bet0.id);
    const mine = await placePick(db, { userId: akhil, outcomeId: o(bet, "ml", "a").id });
    const theirs = await placePick(db, { userId: tj, outcomeId: o(bet, "ml", "b").id });
    expect([mine.odds, theirs.odds]).toEqual([100, 100]);
    await postLineUpdate(db, { userId: tj, betId: bet.id, text: "halftime, 3-2 Colombia" });
    bet = await load(bet.id);
    const picks = bet.markets.find((m) => m.key === "ml")!.picks;
    expect(picks.map((x) => [x.userId, x.odds, x.stake, x.result]).sort()).toEqual([[akhil, 100, 10, "PENDING"], [tj, 100, 10, "PENDING"]].sort());
    // AJ comes in now: he pays the moved price.
    const late = await placePick(db, { userId: aj, outcomeId: o(bet, "ml", "a").id });
    expect(late.odds).toBe(o(bet, "ml", "a").odds);
    expect(late.odds).toBeLessThan(-190);
    // And the line does not snap back when he does (it is fixed).
    expect(o(await load(bet.id), "ml", "a").odds).toBe(late.odds);
    // Settlement pays each pick at the odds it locked.
    await settleBet(db, { userId: akhil, betId: bet.id, results: Object.fromEntries(bet.markets.map((m) => [m.id, m.key === "ml" ? "a" : m.key === "tot" ? "over" : "no"])) });
    const settled = await db.pick.findMany({ where: { betId: bet.id } });
    expect(settled.find((x) => x.userId === akhil)).toMatchObject({ odds: 100, result: "WIN" });
    expect(settled.find((x) => x.userId === aj)!.odds).toBe(late.odds);
  });

  it("a parlay on the bet re-prices as the product of its legs", async () => {
    const bet0 = await mk();
    let bet = await load(bet0.id);
    await createParlay(db, { userId: akhil, betId: bet.id, legs: [{ marketId: bet.markets[0].id, outcomeId: o(bet, "ml", "a").id }, { marketId: bet.markets[1].id, outcomeId: o(bet, "tot", "over").id }] });
    bet = await load(bet.id);
    const par = bet.markets.find((m) => m.legs)!;
    expect(par.outcomes[0].prob).toBeCloseTo(0.2, 9);
    expect(par.picks[0].odds).toBe(400);
    const r = await postLineUpdate(db, { userId: akhil, betId: bet.id, text: "halftime, 3-2 Colombia" });
    expect(r.moved).toBe(3);
    bet = await load(bet.id);
    const after = bet.markets.find((m) => m.legs)!;
    expect(after.outcomes[0].prob).toBeCloseTo(o(bet, "ml", "a").prob * o(bet, "tot", "over").prob, 6);
    expect(after.outcomes[0].ticks).toHaveLength(2);
    // The builder's pick on it stays at +400.
    expect(after.picks[0].odds).toBe(400);
  });

  it("uses the bet's vig, and moves lines that were live (not fixed) too", async () => {
    const bet0 = await mk({ vig: 0.045, markets: lines(false) });
    await postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "halftime, 3-2 Colombia" });
    const bet = await load(bet0.id);
    const [a, b] = [o(bet, "ml", "a"), o(bet, "ml", "b")];
    expect([a.odds, b.odds]).toEqual(priceOutcomes([a.prob, b.prob], 0.045).map((x) => x.odds));
    expect(a.odds).not.toBe(priceOutcomes([a.prob, b.prob], 0)[0].odds);
    expect(a.modelProb).toBe(a.prob);
  });

  it("reads Bet.context by name (the app client leaves it out), and falls back to the prompt", async () => {
    const bet0 = await mk();
    // The app's client never returns the context...
    const viaApp = await appPrisma.bet.findUniqueOrThrow({ where: { id: bet0.id } });
    expect("context" in viaApp).toBe(false);
    expect("context" in (await appPrisma.bet.findUniqueOrThrow({ where: { id: bet0.id }, include: { markets: true } }))).toBe(false);
    // ...unless asked for by name, which is how postLineUpdate gets "Colombia" onto a side.
    expect((await appPrisma.bet.findUniqueOrThrow({ where: { id: bet0.id }, select: { context: true } })).context).toContain("Colombia");
    const viaAppClient = await postLineUpdate(appPrisma, { userId: akhil, betId: bet0.id, text: "halftime, 3-2 Colombia" });
    expect(viaAppClient.moved).toBe(2);
    expect(o(await load(bet0.id), "ml", "a").prob).toBeGreaterThan(0.66);
    // Older bets have no context: the prompt (what was typed) stands in.
    const old = await mk({ context: null, input: { ...input, prompt: "AJ and me as Colombia vs TJ and Rishi as Argentina" } });
    expect((await db.bet.findUniqueOrThrow({ where: { id: old.id }, select: { context: true } })).context).toBeNull();
    await postLineUpdate(db, { userId: akhil, betId: old.id, text: "halftime, 3-2 Argentina" });
    expect(o(await load(old.id), "ml", "b").prob).toBeGreaterThan(0.66);
    // No context and nothing in the title either: the total still moves, the winner stays.
    const bare = await mk({ context: null });
    const r = await postLineUpdate(db, { userId: akhil, betId: bare.id, text: "halftime, 3-2 Colombia" });
    expect(r.moved).toBe(1);
    expect(o(await load(bare.id), "ml", "a").prob).toBe(0.5);
  });

  it("records an update that moves nothing", async () => {
    const bet0 = await mk();
    const r = await postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "AJ just hit the post" });
    expect(r.moved).toBe(0);
    const bet = await load(bet0.id);
    expect(bet.updates[0]).toMatchObject({ text: "AJ just hit the post", source: "math" });
    expect(bet.updates[0].summary).toMatch(/^No line moved/);
    expect(bet.markets.flatMap((m) => m.outcomes).every((x) => x.ticks.length === 1)).toBe(true);
    expect(await db.activity.count({ where: { betId: bet.id, type: "LINE_UPDATE" } })).toBe(1);
  });

  it("only the creator, people with a pick and the bet's group may post", async () => {
    const solo = await mk();
    await expect(postLineUpdate(db, { userId: outsider, betId: solo.id, text: "halftime, 3-2 Colombia" })).rejects.toThrow(/Only people on this bet or in its group/);
    await expect(postLineUpdate(db, { userId: member, betId: solo.id, text: "halftime, 3-2 Colombia" })).rejects.toThrow(BetError); // not this bet's group
    expect((await load(solo.id)).updates).toHaveLength(0);
    expect(o(await load(solo.id), "ml", "a").prob).toBe(0.5);
    // A pick makes you a participant.
    await placePick(db, { userId: outsider, outcomeId: o(await load(solo.id), "ml", "b").id });
    expect((await postLineUpdate(db, { userId: outsider, betId: solo.id, text: "halftime, 3-2 Colombia" })).moved).toBe(2);
    // A member of the bet's group can post without a pick.
    const grouped = await mk({ groupId });
    expect((await postLineUpdate(db, { userId: member, betId: grouped.id, text: "1-0 Argentina, 30th minute" })).moved).toBe(2);
    await expect(postLineUpdate(db, { userId: tj, betId: grouped.id, text: "2-0 Argentina" })).rejects.toThrow(/Only people on this bet/);
    await expect(postLineUpdate(db, { userId: akhil, betId: "nope", text: "2-0 Argentina" })).rejects.toThrow(/not found/);
  });

  it("refuses bad text, closed bets and a 21st update", async () => {
    const bet0 = await mk();
    await expect(postLineUpdate(db, { userId: akhil, betId: bet0.id, text: " x " })).rejects.toThrow(/2 to 280 characters/);
    await expect(postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "a".repeat(281) })).rejects.toThrow(/2 to 280 characters/);
    // The refusal rules run on the update, like on anything else people type into a bet.
    await expect(postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "Place $200 on the Chiefs at DraftKings for me" })).rejects.toThrow(BetError);
    expect((await load(bet0.id)).updates).toHaveLength(0);
    // Ordinary score talk is not refused.
    for (const text of ["Halftime, 3-2 Colombia", "the score is 3-2, Colombia winning", "TJ is up 2 with 5 minutes left", "final score 4-2"]) await postLineUpdate(db, { userId: akhil, betId: bet0.id, text });
    for (let i = 4; i < MAX_LINE_UPDATES; i++) await postLineUpdate(db, { userId: akhil, betId: bet0.id, text: `still going ${i}` });
    expect((await load(bet0.id)).updates).toHaveLength(MAX_LINE_UPDATES);
    await expect(postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "one more" })).rejects.toThrow(/already has its 20 updates/);
    // Closed.
    const done = await load((await mk()).id);
    await settleBet(db, { userId: akhil, betId: done.id, results: Object.fromEntries(done.markets.map((m) => [m.id, m.outcomes[0].key])) });
    await expect(postLineUpdate(db, { userId: akhil, betId: done.id, text: "3-2 Colombia" })).rejects.toThrow(/closed/);
  });

  it("applies what an injected re-pricer (the model path) returns, and falls back to the math if it throws", async () => {
    const bet0 = await mk();
    let seen: LiveInput | null = null;
    const r = await postLineUpdate(db, {
      userId: akhil,
      betId: bet0.id,
      text: "Rishi is tilted, 1-0 Colombia",
      reprice: (inp) => {
        seen = inp;
        return {
          source: "ai",
          summary: "Colombia lead and Rishi looks rattled.",
          probs: {
            ml: { a: 0.62, b: 0.38 },
            rage: { yes: 0.45, no: 0.55 },
            tot: { over: 0.4, under: 0.6 }, // unchanged: not a move
            ghost: { a: 0.5, b: 0.5 }, // not a line
          },
        };
      },
    });
    expect(r).toMatchObject({ source: "ai", moved: 2 });
    // The re-pricer was given the private context, the opening prices and who posted.
    expect(seen!.context).toContain("Colombia");
    expect(seen!.poster).toBe(akhilName);
    expect(seen!.markets.map((m) => m.key)).toEqual(["ml", "tot", "rage"]);
    expect(seen!.markets[0].outcomes[0]).toMatchObject({ key: "a", prob: 0.5, openProb: 0.5 });
    let bet = await load(bet0.id);
    expect(o(bet, "ml", "a").prob).toBeCloseTo(0.62, 9);
    expect(o(bet, "rage", "yes")).toMatchObject({ odds: 122 });
    expect(o(bet, "tot", "over").ticks).toHaveLength(1);
    expect(bet.updates[0]).toMatchObject({ source: "ai", summary: "Colombia lead and Rishi looks rattled." });
    // The next update sees the first one and the pre-game price as openProb.
    let second: LiveInput | null = null;
    await postLineUpdate(db, { userId: akhil, betId: bet0.id, text: "still 1-0", reprice: (inp) => ((second = inp), { source: "ai", summary: "", probs: { ml: { a: Number.NaN, b: 0.5 } } }) });
    expect(second!.updates.map((u) => u.text)).toEqual(["Rishi is tilted, 1-0 Colombia"]);
    expect(second!.markets[0].outcomes[0]).toMatchObject({ prob: 0.62, openProb: 0.5 });
    // Junk probabilities are not written.
    bet = await load(bet0.id);
    expect(o(bet, "ml", "a").prob).toBeCloseTo(0.62, 9);
    expect(bet.updates[1].summary).toBeNull();
    // A re-pricer that throws: the math prices it instead and the post still lands.
    const fell = await postLineUpdate(db, {
      userId: akhil,
      betId: bet0.id,
      text: "halftime, 3-2 Colombia",
      reprice: () => {
        throw new Error("model down");
      },
    });
    expect(fell.source).toBe("math");
    expect(o(await load(bet0.id), "tot", "over").prob).toBeCloseTo(0.995, 6);
  });
});
