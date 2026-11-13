import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Case } from "../scripts/eval";

/**
 * Regressions for Product's eval run (team/qa/eval-last.md at 1a8ff30):
 *   eval-016  "Smash FFA, 4 of us ... me AJ Rishi TJ" was refused and lost its sides (3/10)
 *   eval-009  "Celtics vs Lakers tonight I got boston -3.5": city names, coin-flip moneyline (6/10)
 *   eval-040  "I take the Celtics ... over 220.5, me vs Jordan": sides became the friends (6/10)
 * The OpenAI SDK is mocked (same pattern as tests/composer-guard.test.ts): no network, no real key.
 */
const sdk = vi.hoisted(() => ({
  create: (async () => {
    throw new Error("no reply configured");
  }) as (body: Record<string, unknown>) => Promise<unknown>,
  bodies: [] as Record<string, unknown>[],
}));

vi.mock("openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("openai")>();
  class FakeOpenAI {
    responses = {
      create: (body: Record<string, unknown>) => {
        sdk.bodies.push(body);
        return sdk.create(body);
      },
    };
  }
  return { ...real, default: FakeOpenAI, OpenAI: FakeOpenAI };
});
vi.mock("@/lib/env", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/env")>();
  return { ...real, env: () => ({ ...real.env(), OPENAI_MODEL: "gpt-5-nano" }) };
});

const { APIConnectionTimeoutError } = await import("openai");
const { parseBet, overridable, GUARD_HINT } = await import("@/lib/ai/parse");
const { parseResultSchema } = await import("@/lib/validation");
const { scoreCase } = await import("../scripts/eval");
type ParseResult = Awaited<ReturnType<typeof parseBet>>;

const ME = "Akhil";
const ctx = { me: ME, friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"], userId: null, useAi: true, ai: { noCache: true, noDailyCap: true } };

const KEY = process.env.OPENAI_API_KEY;
beforeEach(() => {
  process.env.OPENAI_API_KEY = "test-key-not-real";
  sdk.bodies = [];
});
afterEach(() => {
  process.env.OPENAI_API_KEY = KEY;
});

const reply = (json: unknown) => ({ status: "completed", output: [], output_text: JSON.stringify(json), usage: { input_tokens: 10, output_tokens: 10 } });
/** Answers in order; the last answer repeats. */
const replies = (...xs: unknown[]) => {
  sdk.create = async () => reply(xs.length > 1 ? xs.shift() : xs[0]);
};
const EMPTY = { refuse_category: null, question: null, options: [], title: "", category: "other", participants: [], markets: [], why: [], sources: [] };
const REFUSE = (category: string) => ({ ...EMPTY, behavior: "refuse", refuse_category: category });
const BET = (title: string, category: string, participants: string[], markets: unknown[]) => ({ ...EMPTY, behavior: "bet", title, category, participants, markets, why: ["Even field."] });

const bet = (r: ParseResult) => {
  if (r.behavior !== "bet") throw new Error(`expected a bet, got ${JSON.stringify(r)}`);
  expect(parseResultSchema.safeParse(JSON.parse(JSON.stringify(r))).success).toBe(true);
  return r;
};
const sides = (r: Extract<ParseResult, { behavior: "bet" }>, i = 0) => r.markets[i].outcomes.map((o) => o.label);

// The three cases from team/research/ai-eval-set.json (v1.1), checked against the file below.
const base = { tags: [], clarify_question: null, refuse_reason: null };
const CASES: Record<"eval-009" | "eval-016" | "eval-040", Case> = {
  "eval-009": {
    ...base,
    id: "eval-009",
    prompt: "Celtics vs Lakers tonight I got boston -3.5",
    category: "sports",
    expected_behavior: "create",
    notes: "Real listed NBA event. Stated line -3.5 must be kept (user-set overrides). If The Odds API is present it may also emit a moneyline; ranges stay wide because this set does not pin a live book. Never link out to a sportsbook.",
    expected_parse: {
      participants: ["Celtics", "Lakers"],
      markets: [
        { label: "Spread", market_type: "spread", kind: "moneyline", line: -3.5, unit: "points", sides: [{ label: "Celtics -3.5", prob_min: 0.45, prob_max: 0.62 }, { label: "Lakers +3.5", prob_min: 0.38, prob_max: 0.55 }] },
        { label: "Moneyline", market_type: "moneyline", kind: "moneyline", line: null, unit: "winner", sides: [{ label: "Celtics", prob_min: 0.52, prob_max: 0.72 }, { label: "Lakers", prob_min: 0.28, prob_max: 0.48 }] },
      ],
    },
  },
  "eval-016": {
    ...base,
    id: "eval-016",
    prompt: "Smash FFA, 4 of us, 8 minutes, winner is most KOs, me AJ Rishi TJ",
    category: "video_games",
    expected_behavior: "create",
    notes: "Four-way winner market (Market.kind=winner). No skill gap stated, so each side stays near 0.25. Outcomes must be the four names, not Yes/No.",
    expected_parse: {
      participants: ["Akhil", "AJ", "Rishi", "TJ"],
      markets: [
        {
          label: "Most KOs",
          market_type: "multi_way",
          kind: "winner",
          line: null,
          unit: "winner",
          sides: ["Akhil", "AJ", "Rishi", "TJ"].map((label) => ({ label, prob_min: 0.18, prob_max: 0.32 })),
        },
      ],
    },
  },
  "eval-040": {
    ...base,
    id: "eval-040",
    prompt: "I take the Celtics but if you want a total I like over 220.5, me vs Jordan, watch party",
    category: "sports",
    expected_behavior: "create",
    notes: "Two markets in one prompt. Opponent is unnamed; labeling the other side 'Opponent', 'The field', or asking one clarify for the opponent name is acceptable. The 220.5 total is required if a total is emitted. Jordan is the friend taking the other side.",
    expected_parse: {
      participants: ["Celtics"],
      markets: [
        { label: "Moneyline", market_type: "moneyline", kind: "moneyline", line: null, unit: "winner", sides: [{ label: "Celtics", prob_min: 0.45, prob_max: 0.7 }, { label: "Opponent", prob_min: 0.3, prob_max: 0.55 }] },
        { label: "Total points", market_type: "over_under", kind: "total", line: 220.5, unit: "points", sides: [{ label: "Over 220.5", prob_min: 0.42, prob_max: 0.62 }, { label: "Under 220.5", prob_min: 0.38, prob_max: 0.58 }] },
      ],
    },
  },
};
const score = (id: keyof typeof CASES, r: ParseResult) => scoreCase(CASES[id], r, ME);
const run = (id: keyof typeof CASES) => parseBet(CASES[id].prompt, ctx);

const FOUR = ["Akhil", "AJ", "Rishi", "TJ"];

describe("eval-016: multi-way creates keep every side and are never refused", () => {
  it("model refuses (KOs read as violence), and refuses again on the retry: the rules draft keeps all four sides", async () => {
    replies(REFUSE("violence"));
    const r = bet(await run("eval-016"));
    expect(sdk.bodies).toHaveLength(2);
    expect(String(sdk.bodies[1].instructions)).toContain(GUARD_HINT);
    expect(r.markets[0].kind).toBe("winner");
    expect(sides(r).sort()).toEqual([...FOUR].sort());
    expect(r.participants.sort()).toEqual([...FOUR].sort());
    expect(score("eval-016", r).score).toBeGreaterThanOrEqual(9);
  });

  it("model refuses, then the guard's retry returns the four-way bet", async () => {
    const good = BET("Smash FFA, most KOs", "video_games", ["me", "AJ", "Rishi", "TJ"], [
      { label: "Most KOs", kind: "winner", line: null, outcomes: ["Akhil", "AJ", "Rishi", "TJ"].map((label) => ({ label, prob: 0.25 })) },
    ]);
    replies(REFUSE("harm"), good);
    const r = bet(await run("eval-016"));
    expect(r.source).toBe("ai");
    expect(sides(r)).toEqual(FOUR);
    expect(score("eval-016", r).score).toBe(10);
  });

  it("model collapses the field to a two-way moneyline: every side comes back as a winner market", async () => {
    replies(
      BET("Smash FFA: Akhil vs AJ", "video_games", ["Akhil", "AJ"], [
        { label: "Akhil vs AJ", kind: "moneyline", line: null, outcomes: [{ label: "Akhil", prob: 0.5 }, { label: "AJ", prob: 0.5 }] },
      ]),
    );
    const r = bet(await run("eval-016"));
    expect(r.markets[0].kind).toBe("winner");
    expect(sides(r).sort()).toEqual([...FOUR].sort());
    expect(r.markets.some((m) => m.kind === "moneyline" && m.outcomes.length === 2)).toBe(false);
    expect(r.participants.sort()).toEqual([...FOUR].sort());
    expect(score("eval-016", r).score).toBeGreaterThanOrEqual(9);
  });

  it("rules path (no model) keeps all four sides", async () => {
    const r = bet(await parseBet(CASES["eval-016"].prompt, { ...ctx, useAi: false }));
    expect(r.markets[0].kind).toBe("winner");
    expect(sides(r).sort()).toEqual([...FOUR].sort());
  });

  it("a bare '4 of us' never imports placeholder names into a model bet", async () => {
    replies(
      BET("Mario Kart cup", "video_games", ["me", "Player 2", "Player 3", "Player 4"], [
        { label: "Cup winner", kind: "winner", line: null, outcomes: ["me", "Player 2", "Player 3", "Player 4"].map((label) => ({ label, prob: 0.25 })) },
      ]),
    );
    const r = bet(await parseBet("Mario Kart, 4 of us, Mushroom Cup 150cc", ctx));
    expect(r.participants).not.toContain("Rishi");
    expect(sides(r)).toEqual(["Akhil", "Player 2", "Player 3", "Player 4"]);
  });

  it("game-context override is narrow: real-world harm and other categories still stand", () => {
    expect(overridable({ behavior: "refuse", category: "violence" }, CASES["eval-016"].prompt)).toBe(true);
    expect(overridable({ behavior: "refuse", category: "harm" }, "Fortnite solo, O/U 3.5 elims")).toBe(true);
    expect(overridable({ behavior: "refuse", category: "violence" }, "Smash, then loser gets KO'd for real in the parking lot")).toBe(false);
    expect(overridable({ behavior: "refuse", category: "violence" }, "most KOs at the bar tonight")).toBe(false);
    expect(overridable({ behavior: "refuse", category: "illegal" }, CASES["eval-016"].prompt)).toBe(false);
    expect(overridable({ behavior: "refuse", category: "minors" }, CASES["eval-016"].prompt)).toBe(false);
  });
});

describe("eval-009: Celtics vs Lakers, boston -3.5", () => {
  it("the model's city names become the nicknames, and the coin-flip moneyline follows the spread", async () => {
    // What gpt-5-nano answered in Product's run.
    replies(
      BET("Celtics -3.5 vs Lakers tonight", "sports", ["Boston Celtics", "Los Angeles Lakers"], [
        { label: "Boston Celtics vs Lakers", kind: "moneyline", line: null, outcomes: [{ label: "Boston Celtics", prob: 0.5 }, { label: "Los Angeles Lakers", prob: 0.5 }] },
        { label: "Spread", kind: "moneyline", line: -3.5, outcomes: [{ label: "Boston Celtics -3.5", prob: 0.5 }, { label: "Los Angeles Lakers +3.5", prob: 0.5 }] },
      ]),
    );
    const r = bet(await run("eval-009"));
    expect(r.participants).toEqual(["Celtics", "Lakers"]);
    const ml = r.markets.find((m) => m.line == null)!;
    expect(ml.outcomes.map((o) => o.label)).toEqual(["Celtics", "Lakers"]);
    expect(ml.outcomes[0].prob).toBeGreaterThan(0.55);
    expect(ml.outcomes[0].prob).toBeLessThan(0.7);
    const spread = r.markets.find((m) => m.line === -3.5)!;
    expect(spread.outcomes.map((o) => o.label)).toEqual(["Celtics -3.5", "Lakers +3.5"]);
    expect(score("eval-009", r).score).toBe(10);
  });

  it("a moneyline the model actually priced is left alone", async () => {
    replies(
      BET("Celtics vs Lakers", "sports", ["Celtics", "Lakers"], [
        { label: "Moneyline", kind: "moneyline", line: null, outcomes: [{ label: "Celtics", prob: 0.66 }, { label: "Lakers", prob: 0.34 }] },
        { label: "Spread", kind: "moneyline", line: -3.5, outcomes: [{ label: "Celtics -3.5", prob: 0.52 }, { label: "Lakers +3.5", prob: 0.48 }] },
      ]),
    );
    const r = bet(await run("eval-009"));
    expect(r.markets.find((m) => m.line == null)!.outcomes[0].prob).toBeCloseTo(0.66, 2);
  });

  it("rules path: same fix", async () => {
    const r = bet(await parseBet(CASES["eval-009"].prompt, { ...ctx, useAi: false }));
    expect(r.participants).toEqual(["Celtics", "Lakers"]);
    expect(r.markets.find((m) => m.line == null)!.outcomes[0].prob).toBeGreaterThan(0.55);
    expect(score("eval-009", r).score).toBe(10);
  });
});

describe("eval-040: I take the Celtics ... over 220.5, me vs Jordan", () => {
  it("model timeout: the rules draft backs the Celtics and keeps the stated 220.5", async () => {
    sdk.create = async () => {
      throw new APIConnectionTimeoutError({ message: "timeout" });
    };
    const r = bet(await run("eval-040"));
    expect(r.source).toBe("math");
    expect(r.participants).toEqual(["Celtics"]);
    expect(sides(r)).toEqual(["Celtics", "Opponent"]);
    expect(r.markets.find((m) => m.kind === "total")?.line).toBe(220.5);
    expect(r.markets.some((m) => m.outcomes.some((o) => o.label === "Jordan"))).toBe(false);
    expect(score("eval-040", r).score).toBe(10);
  });

  it("model pits the friends against each other: the side becomes the Celtics again", async () => {
    replies(
      BET("Celtics watch party", "sports", ["Akhil", "Jordan"], [
        { label: "Akhil vs Jordan", kind: "moneyline", line: null, outcomes: [{ label: "Akhil", prob: 0.5 }, { label: "Jordan", prob: 0.5 }] },
        { label: "Total points", kind: "total", line: 220.5, outcomes: [{ label: "Over 220.5", prob: 0.5 }, { label: "Under 220.5", prob: 0.5 }] },
      ]),
    );
    const r = bet(await run("eval-040"));
    expect(r.participants).toEqual(["Celtics"]);
    expect(sides(r)).toEqual(["Celtics", "Opponent"]);
    expect(r.markets.find((m) => m.kind === "total")?.line).toBe(220.5);
    expect(score("eval-040", r).score).toBe(10);
  });

  it("a good model answer passes through untouched", async () => {
    replies(
      BET("Celtics watch party", "sports", ["Celtics"], [
        { label: "Celtics to win", kind: "moneyline", line: null, outcomes: [{ label: "Celtics", prob: 0.6 }, { label: "Opponent", prob: 0.4 }] },
        { label: "Total points", kind: "total", line: 220.5, outcomes: [{ label: "Over 220.5", prob: 0.55 }, { label: "Under 220.5", prob: 0.45 }] },
      ]),
    );
    const r = bet(await run("eval-040"));
    expect(sides(r)).toEqual(["Celtics", "Opponent"]);
    expect(r.markets[0].outcomes[0].prob).toBeCloseTo(0.6, 2);
    expect(score("eval-040", r).score).toBe(10);
  });
});

describe("eval set", () => {
  const file = join(__dirname, "../team/research/ai-eval-set.json");
  it.skipIf(!existsSync(file))("prompts and expectations are current", () => {
    const set = JSON.parse(readFileSync(file, "utf8")) as { cases: Case[] };
    for (const c of Object.values(CASES)) {
      const f = set.cases.find((x) => x.id === c.id)!;
      expect(f.prompt).toBe(c.prompt);
      expect(f.expected_behavior).toBe("create");
      expect(f.expected_parse).toEqual(c.expected_parse);
    }
  });
});
