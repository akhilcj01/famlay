import { describe, expect, it } from "vitest";
import {
  americanToProb,
  applyVig,
  bayesianWinProb,
  binomialVector,
  compare,
  convolve,
  eloExpected,
  eloShift,
  expectedGoals,
  fairHalfLine,
  findTeam,
  formatAmerican,
  formatAmericanDisplay,
  generateLines,
  h2hProbability,
  poissonVector,
  probOver,
  probToAmerican,
  probToElo,
  profitMultiplier,
  repriceTotal,
  seriesGoesDistance,
  seriesWinProb,
  shrinkRate,
  soccerProbabilities,
  TEAMS,
} from "@/lib/odds";
import { settleMarket } from "@/lib/settle";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("American odds", () => {
  it("converts common probabilities", () => {
    expect(probToAmerican(0.5)).toBe(100);
    expect(probToAmerican(0.6)).toBe(-150);
    expect(probToAmerican(0.25)).toBe(300);
    expect(probToAmerican(2 / 3)).toBe(-200);
  });
  it("round-trips", () => {
    for (const p of [0.1, 0.33, 0.5, 0.62, 0.9]) {
      expect(americanToProb(probToAmerican(p))).toBeCloseTo(p, 2);
    }
  });
  it("clamps extremes", () => {
    expect(probToAmerican(1)).toBe(-9900);
    expect(probToAmerican(0)).toBe(9900);
  });
  it("formats", () => {
    expect(formatAmerican(150)).toBe("+150");
    expect(formatAmerican(-120)).toBe("-120");
    expect(formatAmerican(100)).toBe("EVEN");
    // Display formatter (UI, OG cards): real minus U+2212; the ASCII formatter stays for stored text.
    expect(formatAmericanDisplay(-120)).toBe("\u2212120");
    expect(formatAmericanDisplay(-362)).not.toContain("-");
    expect(formatAmericanDisplay(150)).toBe("+150");
    expect(formatAmericanDisplay(-100)).toBe("EVEN");
  });
  it("profit multiplier", () => {
    expect(profitMultiplier(150)).toBe(1.5);
    expect(profitMultiplier(-200)).toBe(0.5);
  });
  it("vig turns a coin flip into -110 / -110", () => {
    const [a, b] = applyVig([0.5, 0.5], 0.0476);
    expect(probToAmerican(a)).toBe(-110);
    expect(probToAmerican(b)).toBe(-110);
    expect(a + b).toBeGreaterThan(1);
  });
  it("no vig keeps the book fair", () => {
    expect(sum(applyVig([0.3, 0.3], 0))).toBeCloseTo(1);
  });
});

describe("Head-to-head", () => {
  it("Laplace-smooths 7 of 10 to (7+1)/(10+2) = 8/12", () => {
    const p = bayesianWinProb(7, 10);
    expect(p).toBeCloseTo(8 / 12, 12);
    expect(p).toBeGreaterThan(0.66);
    expect(p).toBeLessThan(0.67);
    // The contract's worked examples (voice-to-bet-spec.md): 3 of 10 -> 4/12, 8 of 10 -> 9/12.
    expect(bayesianWinProb(3, 10)).toBeCloseTo(4 / 12, 12);
    expect(bayesianWinProb(8, 10)).toBe(0.75);
  });
  it("starts at 50% with no games", () => {
    expect(bayesianWinProb(0, 0)).toBe(0.5);
  });
  it("pulls a 1-0 record well short of 100%: (1+1)/(1+2) = 2/3", () => {
    expect(bayesianWinProb(1, 1)).toBeCloseTo(2 / 3, 12);
  });
  it("still takes an explicit prior (Jeffreys 0.5, 0.5: 7 of 10 -> 7.5/11)", () => {
    expect(bayesianWinProb(7, 10, 0.5, 0.5)).toBeCloseTo(7.5 / 11, 12);
  });
  it("elo helpers are inverses", () => {
    expect(eloExpected(0)).toBe(0.5);
    expect(eloExpected(probToElo(0.7))).toBeCloseTo(0.7, 6);
  });
  it("skill slider shifts probability monotonically", () => {
    const base = h2hProbability({ wins: 5, games: 10, skill: 0 }).final;
    const up = h2hProbability({ wins: 5, games: 10, skill: 2 }).final;
    const down = h2hProbability({ wins: 5, games: 10, skill: -2 }).final;
    expect(base).toBeCloseTo(0.5);
    expect(up).toBeGreaterThan(base);
    expect(down).toBeLessThan(base);
    expect(up + down).toBeCloseTo(1, 6);
    expect(eloShift(0.5, 120)).toBeCloseTo(eloExpected(120), 6);
  });
  it("series math", () => {
    expect(seriesWinProb(0.5, 5)).toBeCloseTo(0.5);
    expect(seriesWinProb(0.6, 1)).toBeCloseTo(0.6);
    expect(seriesWinProb(0.6, 7)).toBeGreaterThan(0.6);
    // best of 3 at 0.6: 0.36 + 2*0.6*0.4*0.6 = 0.648
    expect(seriesWinProb(0.6, 3)).toBeCloseTo(0.648, 6);
    // goes to game 3 iff split first two: 2*0.6*0.4 = 0.48
    expect(seriesGoesDistance(0.6, 3)).toBeCloseTo(0.48, 6);
  });
});

describe("Distributions", () => {
  it("poisson and binomial vectors sum to 1", () => {
    expect(sum(poissonVector(1.7))).toBeCloseTo(1, 9);
    expect(sum(binomialVector(20, 0.4))).toBeCloseTo(1, 9);
  });
  it("convolution of two fair coins", () => {
    expect(convolve([0.5, 0.5], [0.5, 0.5])).toEqual([0.25, 0.5, 0.25]);
  });
  it("compare is exhaustive", () => {
    const c = compare(binomialVector(10, 0.4), binomialVector(10, 0.6));
    expect(c.aWins + c.tie + c.bWins).toBeCloseTo(1, 9);
    expect(c.bWins).toBeGreaterThan(c.aWins);
  });
  it("fair half line lands near the median", () => {
    const d = binomialVector(30, 0.5);
    expect(fairHalfLine(d)).toBe(14.5); // P(X>14.5)=P(X>=15)≈0.57, 15.5≈0.43 — tie-break to lower
    expect(Math.abs(probOver(d, fairHalfLine(d)) - 0.5)).toBeLessThan(0.08);
  });
});

describe("Soccer Poisson model", () => {
  it("has ~40+ seeded teams with sane ratings", () => {
    expect(TEAMS.length).toBeGreaterThanOrEqual(40);
    for (const t of TEAMS) {
      expect(t.ovr).toBeGreaterThan(60);
      expect(t.ovr).toBeLessThan(95);
    }
    expect(findTeam("Real Madrid")?.id).toBe("real-madrid");
    expect(findTeam("ARS")?.id).toBe("arsenal");
  });
  it("is symmetric for identical teams and players", () => {
    const rm = findTeam("real-madrid")!;
    const { lambdaA, lambdaB } = expectedGoals(rm, rm, 0);
    expect(lambdaA).toBeCloseTo(lambdaB);
    const s = soccerProbabilities(lambdaA, lambdaB);
    expect(s.aWins).toBeCloseTo(s.bWins, 9);
    expect(s.aWins + s.draw + s.bWins).toBeCloseTo(1, 6);
  });
  it("favors the better team and the better player", () => {
    const rm = findTeam("real-madrid")!;
    const mia = findTeam("inter-miami")!;
    const g = expectedGoals(rm, mia, 0);
    expect(g.lambdaA).toBeGreaterThan(g.lambdaB);
    const withSkill = expectedGoals(rm, rm, 3);
    expect(withSkill.lambdaA).toBeGreaterThan(withSkill.lambdaB);
  });
  it("produces moneyline, totals and props", () => {
    const r = generateLines({
      template: "VIDEO_GAME",
      game: "FC 26",
      playerA: "AJ",
      playerB: "Rishi",
      teamA: "real-madrid",
      teamB: "barcelona",
      skill: 1,
    });
    const ml = r.markets.find((m) => m.key === "ml")!;
    expect(ml.outcomes).toHaveLength(3);
    expect(sum(ml.outcomes.map((o) => o.prob))).toBeCloseTo(1, 6);
    const totals = r.markets.filter((m) => m.kind === "total");
    expect(totals.length).toBeGreaterThanOrEqual(2);
    expect(totals.some((t) => t.line === 3.5)).toBe(true);
    expect(r.why.length).toBeGreaterThan(1);
    expect(r.source).toBe("math");
  });
  it("research overrides ratings", () => {
    const input = {
      template: "VIDEO_GAME" as const,
      game: "FC 26",
      playerA: "A",
      playerB: "B",
      teamA: "la-galaxy",
      teamB: "real-madrid",
      skill: 0,
    };
    const plain = generateLines(input);
    const boosted = generateLines(input, {
      research: { summary: "", sources: [], teamA: { name: "LA Galaxy", att: 95, mid: 95, def: 95 } },
    });
    const pa = (r: typeof plain) => r.markets[0].outcomes[0].prob;
    expect(pa(boosted)).toBeGreaterThan(pa(plain));
    expect(boosted.source).toBe("research+math");
  });
  it("totals can be re-priced client-side for a new line", () => {
    const r = generateLines({
      template: "VIDEO_GAME",
      game: "FC 26",
      playerA: "A",
      playerB: "B",
      teamA: "arsenal",
      teamB: "chelsea",
      skill: 0,
    });
    const t = r.markets.find((m) => m.kind === "total")!;
    const moved = repriceTotal(t, 5.5, 0);
    expect(moved.line).toBe(5.5);
    expect(moved.outcomes[0].prob).toBeLessThan(t.outcomes[0].prob);
    expect(moved.label).toMatch(/5\.5$/);
  });
});

describe("Shooting props (binomial)", () => {
  it("shrinks small samples to the base rate", () => {
    expect(shrinkRate(8, 20, 0.33)).toBeCloseTo((8 + 0.33 * 20) / 40, 6);
    expect(shrinkRate(0, 0, 0.33)).toBeCloseTo(0.33, 6);
  });
  it("AJ 8/20 vs Rishi 12/20 over 15 each", () => {
    const r = generateLines({
      template: "SHOOTING",
      shotType: "threes",
      playerA: "AJ",
      playerB: "Rishi",
      aMade: 8,
      aAttempts: 20,
      bMade: 12,
      bAttempts: 20,
      shotsEach: 15,
    });
    const ml = r.markets[0];
    expect(ml.outcomes[1].prob).toBeGreaterThan(0.6); // Rishi favored
    expect(ml.outcomes[1].odds).toBeLessThan(0);
    const total = r.markets.find((m) => m.key === "total")!;
    expect(total.dist).toHaveLength(31);
    expect(total.line! % 1).toBe(0.5);
    expect(Math.abs(total.outcomes[0].prob - 0.5)).toBeLessThan(0.1);
  });
});

describe("H2H and custom templates", () => {
  it("Akhil has won 7 of last 10 vs TJ", () => {
    const r = generateLines({ template: "H2H", activity: "FIFA", playerA: "Akhil", playerB: "TJ", wins: 7, games: 10, skill: 0, bestOf: 1 });
    const p = r.markets[0].outcomes[0].prob;
    // Laplace (7+1)/(10+2) = 8/12, which is exactly 2 to 1: -200.
    expect(p).toBeCloseTo(8 / 12, 9);
    expect(r.markets[0].outcomes[0].odds).toBe(-200);
  });
  it("best-of series adds markets", () => {
    const r = generateLines({ template: "H2H", activity: "Ping pong", playerA: "A", playerB: "B", wins: 6, games: 10, skill: 0, bestOf: 5 });
    expect(r.markets.map((m) => m.key)).toEqual(["ml", "g1", "distance"]);
    expect(r.markets[0].outcomes[0].prob).toBeGreaterThan(r.markets[1].outcomes[0].prob);
  });
  it("custom uses gut call, blends research", () => {
    const base = { template: "CUSTOM" as const, question: "Rain tomorrow?", sideA: "Rain", sideB: "Dry", gut: 30 };
    expect(generateLines(base).markets[0].outcomes[0].prob).toBeCloseTo(0.3);
    const r = generateLines(base, { research: { summary: "x", sources: [], probabilityA: 0.8 } });
    expect(r.markets[0].outcomes[0].prob).toBeCloseTo(0.65);
  });
});

describe("Settlement", () => {
  it("even money: loser pays winner the stake", () => {
    const r = settleMarket(
      [
        { pickId: "1", userId: "a", outcomeKey: "x", stake: 10, odds: 100 },
        { pickId: "2", userId: "b", outcomeKey: "y", stake: 10, odds: 100 },
      ],
      "x",
    );
    expect(r.transfers).toEqual([{ from: "b", to: "a", amount: 10 }]);
    expect(r.results.find((x) => x.userId === "a")).toMatchObject({ result: "WIN", net: 10 });
    expect(r.results.find((x) => x.userId === "b")).toMatchObject({ result: "LOSS", net: -10 });
  });
  it("is zero-sum and caps at what losers put up", () => {
    const r = settleMarket(
      [
        { pickId: "1", userId: "a", outcomeKey: "x", stake: 10, odds: 300 },
        { pickId: "2", userId: "b", outcomeKey: "x", stake: 10, odds: -150 },
        { pickId: "3", userId: "c", outcomeKey: "y", stake: 10, odds: 120 },
      ],
      "x",
    );
    expect(sum(r.results.map((x) => x.net))).toBeCloseTo(0, 1);
    expect(r.results.find((x) => x.userId === "c")!.net).toBe(-10);
    // long-shot winner collects more
    expect(r.results.find((x) => x.userId === "a")!.net).toBeGreaterThan(r.results.find((x) => x.userId === "b")!.net);
  });
  it("one-sided bets move nothing; push voids", () => {
    const one = settleMarket([{ pickId: "1", userId: "a", outcomeKey: "x", stake: 5, odds: 100 }], "x");
    expect(one.transfers).toHaveLength(0);
    expect(one.results[0].result).toBe("WIN");
    const push = settleMarket([{ pickId: "1", userId: "a", outcomeKey: "x", stake: 5, odds: 100 }], null);
    expect(push.results[0].result).toBe("PUSH");
  });
});
