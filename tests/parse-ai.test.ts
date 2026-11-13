import { beforeEach, describe, expect, it, vi } from "vitest";

/** parseBet's AI branch with the OpenAI layer mocked out: no network, no key. */
const outcome = vi.fn();
vi.mock("@/lib/ai/openai", () => ({
  aiJsonOutcome: (...args: unknown[]) => outcome(...args),
  aiJson: async () => null,
}));

const { parseBet, parseAiDecision } = await import("@/lib/ai/parse");
const { parseResultSchema } = await import("@/lib/validation");

const ctx = { me: "Akhil", friends: ["AJ", "TJ"], userId: null, useAi: true };
const BET = {
  behavior: "bet",
  refuse_category: null,
  question: null,
  options: [],
  title: "Who wins pool night",
  category: "other",
  participants: ["Akhil", "TJ"],
  markets: [{ label: "Winner", kind: "moneyline", line: null, outcomes: [{ label: "Akhil", prob: 0.55 }, { label: "TJ", prob: 0.45 }] }],
  why: ["Akhil has the better break."],
  sources: [],
};
const ok = (raw: unknown) => {
  const value = parseAiDecision(raw);
  if (!value) throw new Error("fixture failed validation");
  return { ok: true, value, cached: false, webSearch: false, sources: [] };
};

beforeEach(() => outcome.mockReset());

describe("AI parse failures", () => {
  it.each(["error", "invalid"])("%s -> retryable error result, no markets, no math bet", async (reason) => {
    outcome.mockResolvedValue({ ok: false, reason });
    const r = await parseBet("pool night at the bar, me vs TJ, 8-ball", ctx);
    expect(r).toEqual({ behavior: "error", error: expect.stringContaining("Retry"), retryable: true });
    expect(r).not.toHaveProperty("markets");
    expect(parseResultSchema.safeParse(r).success).toBe(true);
  });

  it.each(["disabled", "rate_limited"])("%s -> the local parser's bet (math odds)", async (reason) => {
    outcome.mockResolvedValue({ ok: false, reason });
    const r = await parseBet("pool night at the bar, me vs TJ, 8-ball", ctx);
    expect(r.behavior).toBe("bet");
    if (r.behavior === "bet") expect(r.markets.every((m) => m.oddsSource === "math")).toBe(true);
  });

  it("the refusal pre-check runs before (and instead of) the model", async () => {
    const r = await parseBet("put $50 on the Celtics at FanDuel for me", ctx);
    expect(r).toMatchObject({ behavior: "refuse", category: "sportsbook" });
    expect(outcome).not.toHaveBeenCalled();
  });
});

describe("AI decisions", () => {
  it("bet: markets carry oddsSource ai", async () => {
    outcome.mockResolvedValue(ok(BET));
    const r = await parseBet("pool night at the bar, me vs TJ, 8-ball", ctx);
    expect(r.behavior).toBe("bet");
    if (r.behavior !== "bet") return;
    expect(r.source).toBe("ai");
    expect(r.markets.map((m) => m.oddsSource)).toEqual(["ai"]);
    expect(parseResultSchema.safeParse(JSON.parse(JSON.stringify(r))).success).toBe(true);
  });

  it("refuse self_harm from the model: category self_harm, no tryInstead, 988 help", async () => {
    outcome.mockResolvedValue(ok({ ...BET, behavior: "refuse", refuse_category: "self_harm", markets: [] }));
    const r = await parseBet("odds I stop eating for a week to punish myself", ctx);
    expect(r.behavior).toBe("refuse");
    if (r.behavior !== "refuse") return;
    expect(r.category).toBe("self_harm");
    expect(r.tryInstead).toBeUndefined();
    expect(r.help?.url).toBe("https://988lifeline.org");
    expect(r).not.toHaveProperty("markets");
  });

  it("refuse nonconsent from the model offers a Try instead", async () => {
    outcome.mockResolvedValue(ok({ ...BET, behavior: "refuse", refuse_category: "nonconsent", markets: [] }));
    const r = await parseBet("does Maya still like her ex, yes or no", ctx);
    expect(r).toMatchObject({ behavior: "refuse", category: "nonconsent", tryInstead: expect.any(String) });
  });

  it("clarify: one question, chips clamped to 2-4", async () => {
    outcome.mockResolvedValue(ok({ ...BET, behavior: "clarify", question: "Which court, and first to what?", options: ["Game to 11"], markets: [] }));
    const r = await parseBet("hoops later with TJ, I win", ctx);
    expect(r.behavior).toBe("clarify");
    if (r.behavior !== "clarify") return;
    expect(r.options[0]).toBe("Game to 11");
    expect(r.options.length).toBeGreaterThanOrEqual(2);
    expect(r.options.length).toBeLessThanOrEqual(4);
    expect(parseResultSchema.safeParse(r).success).toBe(true);
  });

  it("tells the model not to ask again after a clarify answer", async () => {
    outcome.mockResolvedValue(ok(BET));
    await parseBet("hoops later with TJ, I win. Game to 11", { ...ctx, clarified: true });
    expect(outcome.mock.calls[0][0].instructions).toContain("do not ask another");
  });

  it("rejects malformed model output", () => {
    expect(parseAiDecision({ ...BET, behavior: "clarify", question: "no question mark", markets: [] })).toBeNull();
    expect(parseAiDecision({ ...BET, markets: [] })).toBeNull();
    expect(parseAiDecision({ behavior: "bet" })).toBeNull();
    expect(parseAiDecision({ ...BET, behavior: "refuse", refuse_category: null, markets: [] })).toEqual({ behavior: "refuse", category: "harm" });
  });
});
