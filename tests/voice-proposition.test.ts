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
