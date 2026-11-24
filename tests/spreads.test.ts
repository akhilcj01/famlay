import { describe, expect, it, vi } from "vitest";

/**
 * Spread sign convention: the side GIVING points is negative. "TJ -2, Akhil +2" means TJ gives 2.
 * Checked where spreads are parsed (rules parser + repair, the AI path) and shown (labels, rule).
 */
const outcome = vi.fn();
vi.mock("@/lib/ai/openai", () => ({ aiJsonOutcome: (...a: unknown[]) => outcome(...a), aiJson: async () => null }));

const { extractStatedLines } = await import("@/lib/nl/lines");
const { alignSpread, repairBet, signedTail } = await import("@/lib/nl/repair");
const { parseBetText } = await import("@/lib/nl/parse");
const { marketsFromAi, parseAiDecision, parseBet } = await import("@/lib/ai/parse");
const { fmtSideLabel, fmtSpread, settleRuleText, spreadSides } = await import("@/lib/market-view");

const ctx = { me: "Akhil", friends: ["AJ", "TJ", "Rishi"] };
const spreadOf = (text: string) => extractStatedLines(text, ctx).filter((l) => l.type === "spread");
const local = (text: string) => repairBet(parseBetText(text, ctx), text, ctx);
const spreadMarket = (b: { markets: { key: string; kind: string; line?: number; outcomes: { label: string }[] }[] }) => b.markets.find((m) => m.key.startsWith("spread"))!;

describe("parsing: the giver is negative", () => {
  it.each([
    ["TJ -2, Akhil +2, game to 21", "TJ", -2],
    ["Akhil +2, TJ -2, game to 21", "Akhil", 2],
    ["me vs TJ, I give TJ 2 points", "TJ", 2],
    ["me vs TJ, I'm giving 2 points", "Akhil", -2],
    ["me vs TJ, TJ should get 2 points", "TJ", 2],
    ["me vs TJ, I should get 2 points", "Akhil", 2],
    ["Celtics vs Lakers tonight I got boston -3.5", "boston", -3.5],
  ])("%s -> %s %d", (text, subject, line) => {
    const s = spreadOf(text);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ subject, line });
  });

  it("'TJ -2, Akhil +2' becomes one spread market: line -2, TJ -2 / Akhil +2", () => {
    const m = spreadMarket(local("TJ -2, Akhil +2, game to 21"));
    expect(m).toMatchObject({ kind: "moneyline", line: -2 });
    expect(m.outcomes.map((o) => o.label)).toEqual(["TJ -2", "Akhil +2"]);
  });

  it("the same bet written from the getter's side keeps the same meaning", () => {
    const m = spreadMarket(local("Akhil +2 vs TJ, game to 21"));
    expect(m).toMatchObject({ line: 2 });
    expect(m.outcomes.map((o) => o.label)).toEqual(["Akhil +2", "TJ -2"]);
    expect(spreadSides(m)).toEqual({ giver: "TJ", getter: "Akhil", points: 2 });
  });

  it("signedTail reads a side's own sign", () => {
    expect(signedTail("TJ -2")).toBe(-2);
    expect(signedTail("Akhil (+2)")).toBe(2);
    expect(signedTail("Celtics −3.5")).toBe(-3.5);
    expect(signedTail("Jean-Luc")).toBeNull();
  });
});

describe("AI path: model spreads are aligned to the convention", () => {
  const o = (label: string, prob = 0.5) => ({ label, prob });
  it("the first label's sign wins over a contradicting line", () => {
    expect(alignSpread(2, [o("TJ -2"), o("Akhil +2")])).toMatchObject({ line: -2 });
  });
  it("a second label with the same sign is flipped", () => {
    expect(alignSpread(-2, [o("TJ -2"), o("Akhil -2")]).outcomes.map((x) => x.label)).toEqual(["TJ -2", "Akhil +2"]);
  });
  it("only the second label signed -> the first gets the opposite sign", () => {
    expect(alignSpread(null, [o("TJ"), o("Akhil +2")])).toMatchObject({ line: -2, outcomes: [{ label: "TJ -2" }, { label: "Akhil +2" }] });
  });
  it("a plain head-to-head with a stray line keeps no line and no signs", () => {
    expect(alignSpread(21, [o("TJ"), o("Akhil")])).toEqual({ line: null, outcomes: [o("TJ"), o("Akhil")] });
  });
  it("marketsFromAi stores the giver-negative line", () => {
    const d = parseAiDecision({
      behavior: "bet",
      refuse_category: null,
      question: null,
      options: [],
      title: "TJ gives Akhil 2",
      category: "sports",
      participants: ["TJ", "Akhil"],
      markets: [{ label: "Spread", kind: "spread", line: 2, outcomes: [o("TJ -2", 0.5), o("Akhil +2", 0.5)] }],
      why: [],
      sources: [],
    });
    if (d?.behavior !== "bet") throw new Error("fixture");
    const [m] = marketsFromAi(d.bet, 0);
    expect(m).toMatchObject({ kind: "moneyline", line: -2 });
    expect(m.outcomes.map((x) => x.label)).toEqual(["TJ -2", "Akhil +2"]);
  });

  it("a model answer with the signs reversed is put back to the user's stated spread", async () => {
    const value = parseAiDecision({
      behavior: "bet",
      refuse_category: null,
      question: null,
      options: [],
      title: "Game to 21",
      category: "sports",
      participants: ["TJ", "Akhil"],
      markets: [
        { label: "Winner", kind: "moneyline", line: null, outcomes: [o("TJ", 0.6), o("Akhil", 0.4)] },
        { label: "Spread", kind: "moneyline", line: 2, outcomes: [o("TJ +2"), o("Akhil -2")] },
      ],
      why: [],
      sources: [],
    });
    outcome.mockResolvedValue({ ok: true, value, cached: false, webSearch: false, sources: [] });
    const r = await parseBet("TJ -2, Akhil +2, game to 21", { ...ctx, userId: null, useAi: true });
    if (r.behavior !== "bet") throw new Error(r.behavior);
    const m = spreadMarket(r);
    expect(m.line).toBe(-2);
    expect(m.outcomes.map((x) => x.label)).toEqual(["TJ -2", "Akhil +2"]);
    expect(r.markets.filter((x) => x.key.startsWith("spread"))).toHaveLength(1);
  });
});

describe("display", () => {
  it("side labels use a real minus; names keep their hyphens", () => {
    expect(fmtSideLabel("TJ -2")).toBe("TJ −2");
    expect(fmtSideLabel("Akhil +2")).toBe("Akhil +2");
    expect(fmtSideLabel("Jean-Luc -3.5")).toBe("Jean-Luc −3.5");
    expect(fmtSideLabel("Over 3.5")).toBe("Over 3.5");
    expect(fmtSpread(-2)).toBe("−2");
    expect(fmtSpread(2)).toBe("+2");
  });

  it("the settlement rule names who gives the points", () => {
    const m = { kind: "moneyline", line: -2, outcomes: [{ key: "a", label: "TJ -2" }, { key: "b", label: "Akhil +2" }] };
    expect(settleRuleText(m, "CREATOR", "Akhil")).toBe("Settles on: the final margin, TJ giving 2 points (TJ −2, Akhil +2). Akhil confirms.");
    const flipped = { ...m, line: 3.5, outcomes: [{ key: "a", label: "Eagles +3.5" }, { key: "b", label: "Chiefs -3.5" }] };
    expect(settleRuleText(flipped, "VOTE")).toContain("Chiefs giving 3.5 points (Chiefs −3.5, Eagles +3.5)");
    // a plain moneyline is unchanged
    expect(settleRuleText({ kind: "moneyline", line: null, outcomes: m.outcomes.map((x, i) => ({ ...x, label: ["TJ", "Akhil"][i] })) }, "CREATOR")).toBe("Settles on: who wins. Creator confirms.");
  });
});

describe("race bets are not spreads", () => {
  it("'First to 11' keeps its target in line but names plain sides: no spread", async () => {
    const { spreadSides } = await import("@/lib/market-view");
    expect(spreadSides({ kind: "moneyline", line: 11, outcomes: [{ label: "Sam" }, { label: "Riley" }] })).toBeNull();
  });
});
