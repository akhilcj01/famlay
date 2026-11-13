import { describe, expect, it } from "vitest";
import { detectCategory } from "@/lib/categories";
import { extract, needsWebSearch, parseBetText } from "@/lib/nl/parse";

const ctx = { me: "Akhil", friends: ["AJ", "Rishi", "TJ"] };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

function valid(text: string) {
  const r = parseBetText(text, ctx);
  expect(r.markets.length).toBeGreaterThan(0);
  for (const m of r.markets) {
    expect(m.outcomes.length).toBeGreaterThanOrEqual(2);
    expect(sum(m.outcomes.map((o) => o.prob))).toBeCloseTo(1, 6);
    expect(new Set(m.outcomes.map((o) => o.key)).size).toBe(m.outcomes.length);
  }
  expect(new Set(r.markets.map((m) => m.key)).size).toBe(r.markets.length);
  return r;
}

describe("bet-on-anything fallback parser", () => {
  it("head-to-head eating race", () => {
    const r = valid("AJ vs Rishi, who eats a burrito faster");
    expect(r.category).toBe("eating");
    expect(r.participants).toEqual(["AJ", "Rishi"]);
    expect(r.markets[0]).toMatchObject({ kind: "moneyline" });
    expect(r.markets[0].outcomes.map((o) => o.label)).toEqual(["AJ", "Rishi"]);
    expect(r.markets[0].outcomes[0].prob).toBeCloseTo(0.5);
  });

  it("N-player board game becomes a multi-way winner market", () => {
    const r = valid("Catan game night tonight, 4 players");
    expect(r.category).toBe("board_games");
    expect(r.markets[0].kind).toBe("winner");
    expect(r.markets[0].outcomes).toHaveLength(4);
    for (const o of r.markets[0].outcomes) expect(o.prob).toBeCloseTo(0.25);
  });

  it("explicit names in a list", () => {
    const r = valid("Mario Kart: Akhil, AJ, Rishi and TJ, AJ is way better");
    expect(r.markets[0].outcomes.map((o) => o.label)).toEqual(["Akhil", "AJ", "Rishi", "TJ"]);
    const aj = r.markets[0].outcomes.find((o) => o.label === "AJ")!;
    expect(aj.prob).toBeGreaterThan(0.25);
  });

  it("O/U with no stats treats the user's line as fair", () => {
    const r = valid("O/U 15.5 threes out of 30");
    const t = r.markets.find((m) => m.kind === "total")!;
    expect(t.line).toBe(15.5);
    expect(t.outcomes[0].label).toBe("Over 15.5");
    expect(t.outcomes[0].prob).toBeCloseTo(0.5, 1);
  });

  it("shooting stats route into the binomial model at the user's line", () => {
    const r = valid("AJ 8/20 vs Rishi 12/20, O/U 15.5 threes out of 30");
    expect(r.input.template).toBe("SHOOTING");
    const ml = r.markets.find((m) => m.key === "ml")!;
    expect(ml.outcomes.find((o) => o.label === "Rishi")!.prob).toBeGreaterThan(0.6);
    expect(r.markets.find((m) => m.key === "total")!.line).toBe(15.5);
  });

  it("an H2H record routes into the Bayesian model", () => {
    const r = valid("Akhil won 7 of the last 10 vs TJ at FIFA");
    expect(r.input.template).toBe("H2H");
    // Laplace: (7+1)/(10+2) = 8/12.
    expect(r.markets[0].outcomes[0].prob).toBeCloseTo(8 / 12, 6);
  });

  it("FC teams are labels on the people's two-way match, never players; only the asked markets", () => {
    const r = valid("AJ vs Rishi FC 26, Real Madrid vs Barcelona, o/u 3.5 goals");
    expect(r.input.template).toBe("VIDEO_GAME");
    expect(r.participants).toEqual(["AJ", "Rishi"]);
    // Match winner between the people (a draw pushes) + the stated total, nothing else.
    expect(r.markets.map((m) => [m.kind, m.line ?? null])).toEqual([["moneyline", null], ["total", 3.5]]);
    expect(r.markets[0].outcomes.map((o) => o.label)).toEqual(["AJ (RMA)", "Rishi (BAR)"]);
  });

  it("solo claims become yes/no with category priors", () => {
    const chores = valid("TJ does the dishes before 9pm");
    expect(chores.category).toBe("chores");
    expect(chores.markets[0].outcomes[0]).toMatchObject({ key: "yes" });
    expect(chores.markets[0].outcomes[0].prob).toBeLessThan(0.5);
    const dare = valid("Dare: Rishi takes a 2 minute ice bath");
    expect(dare.category).toBe("dares");
  });

  it("time limits add a prop; 'me' resolves to the user", () => {
    const r = valid("Me vs Rishi pushups, done in under 3 minutes");
    expect(r.participants[0]).toBe("Akhil");
    expect(r.markets.some((m) => m.key === "time")).toBe(true);
  });

  it("garbage in still yields a usable bet", () => {
    valid("lol idk");
    valid("!!!");
  });

  it("extract pulls the pieces", () => {
    const x = extract("Akhil 8/20 vs TJ 12 for 20, best of 3, 4 players", ctx);
    expect(x.stats).toEqual([
      { name: "Akhil", made: 8, attempts: 20 },
      { name: "TJ", made: 12, attempts: 20 },
    ]);
    expect(x.bestOf).toBe(3);
    expect(x.nPlayers).toBe(4);
  });

  it("only real-world entities trigger web search", () => {
    expect(needsWebSearch("Lakers vs Celtics tonight")).toBe(true);
    expect(needsWebSearch("Who wins the Super Bowl")).toBe(true);
    expect(needsWebSearch("Messi scores tonight")).toBe(true);
    expect(needsWebSearch("AJ vs Rishi, who eats a burrito faster")).toBe(false);
    expect(needsWebSearch("Catan game night tonight, 4 players")).toBe(false);
  });

  it("category detection", () => {
    expect(detectCategory("FIFA rematch")).toBe("video_games");
    expect(detectCategory("100 pushups")).toBe("fitness");
    expect(detectCategory("who finishes the pizza")).toBe("eating");
    expect(detectCategory("vacuum the living room")).toBe("chores");
    expect(detectCategory("random thing")).toBe("other");
  });
});

describe("AI output normalization", async () => {
  const { marketsFromAi } = await import("@/lib/ai/parse");
  it("dedupes repeated markets, normalizes probs and assigns stable keys", () => {
    const ms = marketsFromAi(
      {
        title: "Lakers vs Celtics",
        category: "sports",
        participants: ["Lakers", "Celtics"],
        markets: [
          { label: "Moneyline", kind: "moneyline", line: null, outcomes: [{ label: "Celtics", prob: 0.6 }, { label: "Lakers", prob: 0.4 }] },
          { label: "Winner again", kind: "winner", line: null, outcomes: [{ label: "Lakers", prob: 0.4 }, { label: "Celtics", prob: 0.6 }] },
          { label: "Total points", kind: "total", line: 224.5, outcomes: [{ label: "Over 224.5", prob: 0.7 }, { label: "Under 224.5", prob: 0.7 }] },
          { label: "OT?", kind: "prop", line: null, outcomes: [{ label: "Yes", prob: 0.06 }, { label: "No", prob: 0.94 }] },
        ],
        why: [],
        sources: [],
      },
      0,
    );
    expect(ms.map((m) => m.key)).toEqual(["ml", "m1", "m2"]);
    expect(ms[0].outcomes.map((o) => o.key)).toEqual(["a", "b"]);
    expect(ms[1]).toMatchObject({ kind: "total", line: 224.5 });
    expect(ms[1].outcomes.map((o) => o.key)).toEqual(["over", "under"]);
    expect(ms[1].outcomes[0].prob).toBeCloseTo(0.5);
    expect(ms[2].outcomes.map((o) => o.key)).toEqual(["yes", "no"]);
  });
});

describe("stated lines survive structured templates", () => {
  it("an H2H record bet keeps the user's O/U line", () => {
    const r = parseBetText("me vs TJ FC 26, I won 7 of last 10, also O/U 3.5", { me: "Akhil", friends: ["TJ"] });
    expect(r.input.template).toBe("H2H");
    const t = r.markets.find((m) => m.kind === "total");
    expect(t?.line).toBe(3.5);
    expect(t?.outcomes[0].prob).toBeCloseTo(0.5, 1);
  });
});
