import { describe, expect, it } from "vitest";
import { LIVE_MAX_SHIFT, americanToProb, liveMarket, liveProbs, sparkPoints } from "@/lib/odds";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("live odds market maker", () => {
  it("returns the model when nobody has picked", () => {
    expect(liveProbs([0.6, 0.4], [0, 0])).toEqual([0.6, 0.4]);
  });

  it("moves toward the side people pick, and stays a valid book", () => {
    const p = liveProbs([0.5, 0.5], [1, 0]);
    expect(p[0]).toBeGreaterThan(0.5);
    expect(p[0]).toBeCloseTo(4 / 7, 5); // (6·0.5 + 1) / (6 + 1)
    expect(sum(p)).toBeCloseTo(1, 9);
  });

  it("is monotonic in pick flow", () => {
    let last = 0;
    for (let n = 0; n <= 6; n++) {
      const p = liveProbs([0.4, 0.6], [n, 0])[0];
      expect(p).toBeGreaterThanOrEqual(last);
      last = p;
    }
  });

  it("never moves more than the cap from the model, even with a stampede", () => {
    const model = [0.3, 0.7];
    const p = liveProbs(model, [500, 0]);
    expect(p[0] - model[0]).toBeLessThanOrEqual(LIVE_MAX_SHIFT + 1e-9);
    expect(p[0]).toBeCloseTo(0.45, 6);
    expect(sum(p)).toBeCloseTo(1, 9);
  });

  it("keeps long shots off the floor and handles N-way markets", () => {
    const p = liveProbs([0.03, 0.32, 0.32, 0.33], [0, 10, 10, 10]);
    expect(Math.min(...p)).toBeGreaterThanOrEqual(0.02 - 1e-6);
    expect(sum(p)).toBeCloseTo(1, 9);
  });

  it("prices odds shorter on the popular side (with vig baked in)", () => {
    const [a, b] = liveMarket([0.5, 0.5], [3, 0], 0.045);
    expect(a.odds).toBeLessThan(b.odds);
    expect(americanToProb(a.odds) + americanToProb(b.odds)).toBeGreaterThan(1); // the vig
    expect(a.prob + b.prob).toBeCloseTo(1, 9); // fair probs stay fair
  });

  it("downsamples history but keeps the first and last point", () => {
    const xs = Array.from({ length: 100 }, (_, i) => i);
    const s = sparkPoints(xs, 10);
    expect(s).toHaveLength(10);
    expect(s[0]).toBe(0);
    expect(s[9]).toBe(99);
    expect(sparkPoints([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });
});
