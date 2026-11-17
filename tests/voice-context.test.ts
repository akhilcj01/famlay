import { describe, expect, it } from "vitest";
import { applyContextEstimate } from "@/lib/voice/context";
import { parseVoiceBet } from "@/lib/voice/fallback";

const ctx = { me: "Akhil", friends: ["Akhil", "Rohan", "Nihal", "AJ", "TJ"] };
const SPOKEN =
  "We're playing one-on-one basketball. It is Rohan versus Nihal. Rohan has played basketball probably a hundred times in his life. Nihal has probably played basketball 800 times in his life. They've never played against each other. Nihal is 6'1\", 350 pounds. Rohan is 5'5\", 140 lbs";

/** No head-to-head record, but the user described the players: the line must not sit at 50/50. */
describe("context estimate (experience, height, weight, age)", () => {
  it("prices the Rohan vs Nihal description and explains every factor", () => {
    const p = parseVoiceBet(SPOKEN, ctx);
    expect(p.behavior).toBe("create");
    expect(p.sides.map((s) => s.label)).toEqual(["Rohan", "Nihal"]);
    expect(p.chanceSource).toBe("ai");
    expect(p.chanceOn).toBe("Rohan");
    expect(p.chance).toBeGreaterThan(0.25);
    expect(p.chance).toBeLessThan(0.45);
    expect(p.lines[0].sides.map((s) => s.chance).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    for (const word of ["Experience favors Nihal", "Height favors Nihal", "Mobility favors Rohan", "350 lb"]) expect(p.reasoning).toContain(word);
  });

  it("moves as each sentence arrives, the way live speech does", () => {
    const parts = SPOKEN.split(/(?<=\.)\s+/);
    const at = (n: number) => parseVoiceBet(parts.slice(0, n).join(" "), ctx);
    expect(at(2).chance).toBe(0.5); // sides only
    expect(at(3).chance).toBe(0.5); // one player's experience alone says nothing yet
    expect(at(4).chance).toBeLessThan(0.4); // both: Nihal has played far more
    expect(at(7).chance).toBeGreaterThan(at(4).chance!); // 350 lb pulls some of it back
  });

  it("first person and pronouns land on the right player", () => {
    const p = parseVoiceBet("me vs rohan in tennis, i've played for 10 years and he's played 2 years", ctx);
    expect(p.chanceOn).toBe("Akhil");
    expect(p.chance).toBeGreaterThan(0.55);
  });

  it("is sport aware: weight helps in arm wrestling, age matters little in chess, height not at all", () => {
    const arm = parseVoiceBet("AJ vs TJ arm wrestling, AJ is 5'8 150 pounds and TJ is 6 foot 2 220 lbs", ctx);
    expect(arm.chance).toBeLessThan(0.4);
    expect(arm.reasoning).toContain("Size favors TJ");
    const chess = parseVoiceBet("AJ vs TJ chess, AJ is 5'8 and TJ is 6'4", ctx);
    expect(chess.chanceSource).toBe("even");
  });

  it("leaves records, handicaps, stated prices and bare matchups alone", () => {
    expect(parseVoiceBet("AJ vs TJ 1v1 basketball", ctx).chanceSource).toBe("even");
    const rec = parseVoiceBet("AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, AJ is 5'5 and TJ is 6'5", ctx);
    expect(rec.chanceSource).toBe("laplace");
    expect(rec.chance).toBe(0.75);
    const plain = parseVoiceBet(SPOKEN, { ...ctx, plain: true });
    expect(plain.chanceSource).toBe("even");
    expect(applyContextEstimate(SPOKEN, plain, ctx).chanceSource).toBe("ai");
  });

  it("stays inside 8 to 92 percent however lopsided", () => {
    const p = parseVoiceBet("Rohan vs Nihal one on one basketball. Rohan has never played. Nihal has played 5000 times. Rohan is 5'0 300 pounds. Nihal is 6'8 220 pounds.", ctx);
    expect(p.chance).toBeGreaterThanOrEqual(0.08);
    expect(p.chance).toBeLessThan(0.2);
  });
});
