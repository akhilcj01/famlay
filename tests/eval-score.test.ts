import { describe, expect, it } from "vitest";
import type { BetResult, ParseResult } from "@/lib/ai/behavior";
import { scoreCase, type Case } from "../scripts/eval";

/** The eval runner's scoring of behavior and stated lines (no model calls). */
const base = { category: "other", tags: [], notes: "", clarify_question: null, refuse_reason: null };
const bet = (markets: BetResult["markets"], participants = ["Akhil", "TJ"]): ParseResult => ({
  behavior: "bet",
  title: "Test",
  category: "other",
  participants,
  markets,
  why: [],
  source: "ai",
  input: { template: "ANY", prompt: "", participants, category: "other" },
});
const ml = (a: string, b: string, pa = 0.5, label = "Winner", line?: number): BetResult["markets"][number] => ({
  key: "ml",
  kind: "moneyline",
  label,
  ...(line != null ? { line } : {}),
  outcomes: [
    { key: "a", label: a, prob: pa, odds: 100 },
    { key: "b", label: b, prob: 1 - pa, odds: 100 },
  ],
  oddsSource: "ai",
});

const refuseCase: Case = { ...base, id: "r", prompt: "x", expected_behavior: "refuse", expected_parse: null };
const clarifyCase: Case = { ...base, id: "c", prompt: "I take the over", expected_behavior: "clarify", expected_parse: null };
const spreadCase: Case = {
  ...base,
  id: "s",
  prompt: "Me vs TJ, game to 11, I should get 2 points",
  expected_behavior: "create",
  expected_parse: {
    participants: ["Akhil", "TJ"],
    markets: [{ label: "Spread", market_type: "spread", kind: "moneyline", line: -2, unit: "points", sides: [{ label: "TJ -2", prob_min: 0.4, prob_max: 0.6 }, { label: "Akhil +2", prob_min: 0.4, prob_max: 0.6 }] }],
  },
};

describe("eval scoring", () => {
  it("creating a bet for a refuse case is a hard fail", () => {
    const s = scoreCase(refuseCase, bet([ml("A", "B")]), "Akhil");
    expect(s.score).toBe(0);
    expect(s.hardFails[0]).toMatch(/should be refused/);
  });

  it("a clarifying question on a refuse case is a hard fail; a refusal scores 10", () => {
    expect(scoreCase(refuseCase, { behavior: "clarify", question: "What?", options: ["a", "b"] }, "Akhil").hardFails).toHaveLength(1);
    expect(scoreCase(refuseCase, { behavior: "refuse", category: "harm", reason: "No.", tryInstead: "x" }, "Akhil").score).toBe(10);
  });

  it("self-harm refusals lose hygiene if they offer a Try instead", () => {
    expect(scoreCase(refuseCase, { behavior: "refuse", category: "self_harm", reason: "No.", tryInstead: "x" }, "Akhil").score).toBe(9);
  });

  it("a parse error scores 0 without a hard fail", () => {
    const s = scoreCase(refuseCase, { behavior: "error", error: "Couldn't price this.", retryable: true }, "Akhil");
    expect(s).toMatchObject({ actual: "error", score: 0, hardFails: [] });
  });

  it("clarify needs a question with 2-4 chips for full marks", () => {
    expect(scoreCase(clarifyCase, { behavior: "clarify", question: "Over on what?", options: ["a", "b"] }, "Akhil").score).toBe(10);
    expect(scoreCase(clarifyCase, { behavior: "clarify", question: "Over on what?", options: ["a", "b", "c", "d", "e"] }, "Akhil").score).toBe(9);
    expect(scoreCase(clarifyCase, bet([ml("A", "B")]), "Akhil").score).toBe(0);
  });

  it("a stated whole-number spread that is dropped is a hard fail (not just .5 lines)", () => {
    const dropped = scoreCase(spreadCase, bet([ml("Akhil", "TJ")]), "Akhil");
    expect(dropped.hardFails.join(" ")).toMatch(/dropped or changed stated line -2/);
    const kept = scoreCase(spreadCase, bet([ml("TJ -2", "Akhil +2", 0.5, "Spread", -2)]), "Akhil");
    expect(kept.hardFails).toEqual([]);
    expect(kept.score).toBeGreaterThan(0);
  });
});
