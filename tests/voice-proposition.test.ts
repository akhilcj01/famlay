import { describe, expect, it } from "vitest";
import { parseVoiceBet } from "@/lib/voice/fallback";

const ctx = { me: "Akhil", friends: ["Akhil", "AJ", "TJ", "Rishi"] };

/** One person and one claim is a yes/no bet about that person, never a "who is on each side" question. */
describe("single-subject claims become yes/no bets", () => {
  it.each([
    ["TJ does the dishes before 9pm", "TJ", "TJ does the dishes before 9pm"],
    ["tj does the dishes before nine", "TJ", "TJ does the dishes before nine"],
    ["Rishi finishes the half marathon under two hours", "Rishi", "Rishi finishes the half marathon under two hours"],
    ["I finish my thesis by Friday", "Akhil", "I finish my thesis by Friday"],
    ["AJ eats a burrito in under 3 minutes.", "AJ", "AJ eats a burrito in under 3 minutes"],
  ])("%s", (text, side, label) => {
    const p = parseVoiceBet(text, ctx);
    expect(p.behavior).toBe("create");
    expect(p.followUp).toBeNull();
    expect(p.sides.map((s) => s.label)).toEqual([side]);
    expect(p.lines[0].label).toBe(label);
    expect(p.lines[0].sides.map((s) => [s.label, s.chance])).toEqual([["Yes", 0.5], ["No", 0.5]]);
  });

  it.each(["First to 11 tonight", "basketball tonight at the park", "Will the dishes be done by 8", "some lowercase words with nobody in them"])("still asks who: %s", (text) => {
    const p = parseVoiceBet(text, ctx);
    expect(p.behavior).toBe("clarify");
    expect(p.followUp?.slot).toBe("sides");
  });
});

describe("props and stated rates", () => {
  it("a counted over/under with a number needs no sides", () => {
    const p = parseVoiceBet("how many times does rohan say bro during the movie, over under 12.5", ctx);
    expect(p.behavior).toBe("create");
    expect(p.followUp).toBeNull();
    expect(p.lines[0].line).toBe(12.5);
    expect(p.lines[0].sides.map((s) => s.chance)).toEqual([0.5, 0.5]);
  });

  it("a team game with a counted prop still asks for the other side", () => {
    const p = parseVoiceBet("2v2 FIFA, Rohan and I are a team, count of times Rohan says you have to score that", ctx);
    expect(p.behavior).toBe("clarify");
  });

  it("prices a stated make rate with the binomial tail", () => {
    const p = parseVoiceBet("Rishi shoots 40 percent from three, will he hit at least 4 of 10 tonight", ctx);
    expect(p.behavior).toBe("create");
    expect(p.lines[0].sides[0].chance).toBeCloseTo(0.617719, 6);
    expect(p.lines[0].sides[1].chance).toBeCloseTo(0.382281, 6);
    expect(p.reasoning).toContain("binomial");
  });
});

describe("naming yourself in the third person", () => {
  it.each(["she's", "he's", "they're"])("own record, then now %s on one foot: the handicap is the creator's", (pro) => {
    const p = parseVoiceBet(`maya versus jordan one on one basketball maya beat jordan eight of ten now ${pro} playing on one foot`, { me: "Maya", friends: ["Maya", "Jordan"] });
    expect(p.modifiers.map((m) => [m.kind, m.appliesTo])).toEqual([["disadvantage", "Maya"]]);
    expect(p.chance).toBe(0.65);
    expect(p.chanceOn).toBe("Maya");
  });

  it("first person still points the pronoun at the opponent", () => {
    const p = parseVoiceBet("i beat jordan 8 of 10 now he's playing on one foot", { me: "Maya", friends: ["Maya", "Jordan"] });
    expect(p.modifiers.map((m) => [m.kind, m.appliesTo])).toEqual([["disadvantage", "Jordan"]]);
  });
});
