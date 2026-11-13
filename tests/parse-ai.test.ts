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

  it("timeout on a prompt that names the sides -> the rules parser's bet; on a vague one -> error", async () => {
    outcome.mockResolvedValue({ ok: false, reason: "timeout" });
    const r = await parseBet("pool night at the bar, me vs TJ, 8-ball", ctx);
    expect(r.behavior).toBe("bet");
    const v = await parseBet("hoops later with TJ, I win", ctx);
    expect(v.behavior).toBe("error");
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

  it("a clarify on a prompt that names the sides and the measure is overruled by one 'no questions' retry", async () => {
    const clar = ok({ ...BET, behavior: "clarify", question: "What is being timed?", options: ["A", "B"], markets: [] });
    const total = { label: "Time", kind: "total", line: 5.5, outcomes: [{ label: "Over 5.5", prob: 0.5 }, { label: "Under 5.5", prob: 0.5 }] };
    outcome.mockResolvedValueOnce(clar).mockResolvedValueOnce(ok({ ...BET, markets: [total] }));
    const r = await parseBet("large smoothie, no ice leftover, O/U 5.5 minutes, vs TJ", ctx);
    expect(outcome).toHaveBeenCalledTimes(2);
    expect(outcome.mock.calls[1][0].instructions).toContain("do not ask another");
    expect(r.behavior).toBe("bet");
    if (r.behavior !== "bet") return;
    // the head-to-head the model skipped is added; the stated 5.5 survives
    expect(r.markets.map((m) => [m.kind, m.line ?? null])).toEqual([
      ["moneyline", null],
      ["total", 5.5],
    ]);
    expect(r.participants).toEqual(["Akhil", "TJ"]);
  });

  it("a second clarify on such a prompt falls back to the rules parser's bet", async () => {
    const clar = ok({ ...BET, behavior: "clarify", question: "What is being timed?", options: ["A", "B"], markets: [] });
    outcome.mockResolvedValue(clar);
    const r = await parseBet("large smoothie, no ice leftover, O/U 5.5 minutes, vs TJ", ctx);
    expect(r.behavior).toBe("bet");
    if (r.behavior === "bet") expect(r.markets.find((m) => m.kind === "total")?.line).toBe(5.5);
  });

  it("web search only for a real pro game with no line of the user's own, always inside the budget", async () => {
    outcome.mockResolvedValue(ok(BET));
    await parseBet("chiefs vs eagles sunday I take chiefs ml", ctx);
    expect(outcome.mock.calls[0][0]).toMatchObject({ webSearch: true, raceWithoutWeb: true, retryHint: expect.any(String) });
    expect(outcome.mock.calls[0][0].deadline - Date.now()).toBeLessThanOrEqual(10_000);
    outcome.mockClear();
    await parseBet("Celtics vs Lakers tonight I got boston -3.5", ctx);
    expect(outcome.mock.calls[0][0].webSearch).toBe(false);
  });

  it("tells the model not to ask again after a clarify answer", async () => {
    outcome.mockResolvedValue(ok(BET));
    await parseBet("hoops later with TJ, I win. Game to 11", { ...ctx, clarified: true });
    expect(outcome.mock.calls[0][0].instructions).toContain("do not ask another");
  });

  it("coerces minor schema slips instead of failing the parse", () => {
    expect(parseAiDecision({ ...BET, behavior: "clarify", question: "Which game", markets: [] })).toMatchObject({ behavior: "clarify", question: "Which game?" });
    const d = parseAiDecision({
      ...BET,
      title: "x".repeat(200),
      participants: ["Akhil", "TJ"],
      why: ["y".repeat(400)],
      markets: [
        { label: "Spread", kind: "spread", line: "-3.5", outcomes: [{ label: "Akhil -3.5", prob: 55 }, { label: "TJ +3.5", prob: 45 }] },
        { label: "Total", kind: "over_under", line: 4.5, outcomes: [{ label: "Over 4.5", prob: 0.5 }] },
        { label: "Red card", kind: "yes_no", line: null, outcomes: [{ label: "Yes", prob: 0.2 }, { label: "No", prob: 0.8 }] },
      ],
    });
    expect(d?.behavior).toBe("bet");
    if (d?.behavior !== "bet") return;
    expect(d.bet.title.length).toBeLessThanOrEqual(140);
    expect(d.bet.markets).toHaveLength(2); // the one-outcome total is dropped, not fatal
    expect(d.bet.markets[0]).toMatchObject({ kind: "moneyline", line: -3.5, outcomes: [{ prob: 0.55 }, { prob: 0.45 }] });
    expect(d.bet.markets[1].kind).toBe("prop");
  });

  it("rejects malformed model output", () => {
    expect(parseAiDecision({ ...BET, behavior: "clarify", question: null, markets: [] })).toBeNull();
    expect(parseAiDecision({ ...BET, behavior: "clarify", question: "  ", markets: [] })).toBeNull();
    expect(parseAiDecision({ ...BET, markets: [] })).toBeNull();
    expect(parseAiDecision({ behavior: "bet" })).toBeNull();
    expect(parseAiDecision({ ...BET, behavior: "refuse", refuse_category: null, markets: [] })).toEqual({ behavior: "refuse", category: "harm" });
  });
});
