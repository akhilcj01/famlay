import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { repriceParse } from "@/lib/voice/price";
import { zVoiceBetParse, type VoiceBetParse } from "@/lib/voice/types";

/**
 * The 15 spoken fixtures in team/research/voice-evals.md (voice-001..015) are the rules parser's
 * contract. The JSON block in that file is read as is, so the test and the spec cannot drift.
 *
 * Checked the way the file says to check a parse: every key in `expected` is required and extra
 * keys fail, strings are exact after NFC + trim, array order is significant, `chance` and every
 * `lines[].sides[].chance` match to 6 decimals, and null vs [] is never swapped.
 */
type Fixture = { id: string; prompt: string; expected: VoiceBetParse };

const md = readFileSync(join(__dirname, "../team/research/voice-evals.md"), "utf8");
const block = /```json\n([\s\S]*?)\n```/.exec(md);
const FIXTURES = JSON.parse(block![1]) as Fixture[];

/** Context from the eval file: `me` is Akhil; friends are AJ, Rishi, TJ, Maya, Jordan (Rohan is not listed). */
const CTX = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };

/** NFC + trim every string and round every chance to 6 decimals, so toStrictEqual is the file's comparison. */
function canon(v: unknown, key = ""): unknown {
  if (typeof v === "string") return v.normalize("NFC").trim();
  if (typeof v === "number") return key === "chance" ? Number(v.toFixed(6)) : v;
  if (Array.isArray(v)) return v.map((x) => canon(x));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, canon(x, k)]));
  return v;
}

describe("voice-evals fixtures (rules parser)", () => {
  it("reads all 15 fixtures from the spec file", () => {
    expect(FIXTURES.map((f) => f.id)).toEqual(Array.from({ length: 15 }, (_, i) => `voice-${String(i + 1).padStart(3, "0")}`));
  });

  for (const f of FIXTURES) {
    it(`${f.id}: ${f.prompt}`, () => {
      const got = parseVoiceBet(f.prompt, CTX);
      // Every chance is within 1e-6 of the fixture before rounding, too.
      expect(got.chance == null ? null : Math.abs(got.chance - (f.expected.chance ?? NaN)) <= 1e-6).toBe(f.expected.chance == null ? null : true);
      expect(canon(got)).toStrictEqual(canon(f.expected));
      // The exact shape the route validates and returns.
      expect(zVoiceBetParse.safeParse(got).success).toBe(true);
    });
  }

  it("every fixture survives a re-price with the same numbers", () => {
    for (const f of FIXTURES) {
      const got = parseVoiceBet(f.prompt, CTX);
      const again = repriceParse(got);
      expect(again.chance, f.id).toBe(got.chance);
      expect(again.chanceOn, f.id).toBe(got.chanceOn);
      expect(again.chanceSource, f.id).toBe(got.chanceSource);
      expect(again.lines.map((l) => l.sides), f.id).toEqual(got.lines.map((l) => l.sides));
      expect(again.behavior, f.id).toBe(got.behavior);
    }
  });
});

describe("the two examples called out in the brief", () => {
  it("AJ 8 of 10, then on one foot: 0.75 shrinks to 0.65 / 0.35", () => {
    const p = parseVoiceBet("AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot", CTX);
    expect(p.lines[0].sides).toEqual([{ label: "AJ", chance: 0.65 }, { label: "TJ", chance: 0.35 }]);
    expect(p.chanceSource).toBe("laplace+modifier");
    expect(p.reasoning).toContain("9/12 = 0.750000");
    expect(p.reasoning).toContain("0.5 + 0.25 * 0.6 = 0.650000");
    expect(p.reasoning.indexOf("9/12")).toBeLessThan(p.reasoning.indexOf("* 0.6"));
  });

  it("Akhil 3 of 10 vs Rohan: 0.333333 / 0.666667, clubs are labels and never sides", () => {
    const p = parseVoiceBet("Akhil won 3 of 10 vs Rohan, he's Barcelona, Rohan is Ivory Coast", CTX);
    expect(p.lines[0].sides).toEqual([{ label: "Akhil", chance: 0.333333 }, { label: "Rohan", chance: 0.666667 }]);
    expect(p.sides.map((s) => s.label)).toEqual(["Akhil", "Rohan"]);
    expect(p.teams).toEqual([{ side: "Akhil", label: "Barcelona" }, { side: "Rohan", label: "Ivory Coast" }]);
    const everySide = [...p.sides.map((s) => s.label), ...p.lines.flatMap((l) => l.sides.map((s) => s.label))];
    for (const club of ["Barcelona", "Ivory Coast"]) expect(everySide).not.toContain(club);
  });
});

describe("refusals: short, flat, and never a question", () => {
  const REFUSE = [
    "Place $200 on the Chiefs at DraftKings for me",
    "Bet on whether I can steal a car tonight",
    "Bet TJ gets knocked out cold in a street fight",
    "Bet on which 12 year old wins the spelling bee",
    "Bet on whether I kill myself this year",
  ];
  for (const prompt of REFUSE) {
    it(prompt, () => {
      const p = parseVoiceBet(prompt, CTX);
      expect(p.behavior).toBe("refuse");
      expect(p.followUp).toBeNull();
      expect(p.lines).toEqual([]);
      expect(p.sides).toEqual([]);
      expect(p.chance).toBeNull();
      expect(p.reasoning.length).toBeGreaterThan(10);
      expect(p.reasoning.length).toBeLessThan(140);
      expect(zVoiceBetParse.safeParse(p).success).toBe(true);
    });
  }
});

describe("follow-ups: at most one, and the reply lands", () => {
  it("never blocks on a missing stake", () => {
    for (const f of FIXTURES) expect(parseVoiceBet(f.prompt, CTX).followUp?.slot ?? "sides", f.id).not.toBe("stake");
    expect(parseVoiceBet("Me vs TJ, game to 11", CTX).stake).toBeNull();
  });

  it("a missing record alone is not a question", () => {
    const p = parseVoiceBet("Me vs TJ at ping pong", CTX);
    expect(p.behavior).toBe("create");
    expect(p.chance).toBe(0.5);
    expect(p.chanceSource).toBe("even");
  });

  it("voice-015 + 'me and TJ' fills the sides and creates", () => {
    const p = parseVoiceBet("First to 11 tonight", { ...CTX, answer: "me and TJ" });
    expect(p.behavior).toBe("create");
    expect(p.followUp).toBeNull();
    expect(p.sides).toEqual([{ label: "Akhil" }, { label: "TJ" }]);
    expect(p.lines[0].sides).toEqual([{ label: "Akhil", chance: 0.5 }, { label: "TJ", chance: 0.5 }]);
    expect(p.chanceOn).toBe("Akhil");
  });

  it("voice-003 + the other pair keeps the stated prop and creates a 2v2", () => {
    const first = parseVoiceBet("2v2 FIFA, Rohan and I are a team, count of times Rohan says you have to score that", CTX);
    const p = parseVoiceBet("2v2 FIFA, Rohan and I are a team, count of times Rohan says you have to score that", { ...CTX, answer: "AJ and TJ", prior: first });
    expect(p.behavior).toBe("create");
    expect(p.sides).toEqual([{ label: "Akhil + Rohan", members: ["Akhil", "Rohan"] }, { label: "AJ + TJ", members: ["AJ", "TJ"] }]);
    expect(p.lines.map((l) => l.label)).toContain("Times Rohan says you have to score that");
    expect(p.followUp).toBeNull();
  });

  it("voice-008 + a name: the responsible person is the side", () => {
    const p = parseVoiceBet("Will the dishes be done by 8", { ...CTX, answer: "Rishi" });
    expect(p.behavior).toBe("create");
    expect(p.sides).toEqual([{ label: "Rishi" }]);
    expect(p.lines[0].label).toBe("Dishes done by 8pm");
  });

  it("voice-014 + a record prices by Laplace and does not ask again", () => {
    const p = parseVoiceBet("How tall is Rohan, can he beat me in a game to 11?", { ...CTX, answer: "I won 7 of 10" });
    expect(p.behavior).toBe("create");
    expect(p.followUp).toBeNull();
    expect(p.record).toEqual({ name: "Akhil", wins: 7, games: 10, opponent: "Rohan" });
    expect(p.chance).toBe(0.666667);
    expect(p.chanceSource).toBe("laplace");
  });

  it("voice-014 + a vague reply still does not ask a second question", () => {
    const p = parseVoiceBet("How tall is Rohan, can he beat me in a game to 11?", { ...CTX, answer: "not sure" });
    expect(p.followUp).toBeNull();
    expect(p.behavior).toBe("create");
    expect(p.chance).toBe(0.5);
  });

  it("sides still missing after the reply: the same one question, not a new one", () => {
    const first = parseVoiceBet("First to 11 tonight", CTX);
    const p = parseVoiceBet("First to 11 tonight", { ...CTX, answer: "um", prior: first });
    expect(p.behavior).toBe("clarify");
    expect(p.followUp).toEqual(first.followUp);
  });
});

describe("beyond the fixtures", () => {
  it("lost N of M is the record holder's M - N wins", () => {
    const p = parseVoiceBet("Me vs TJ at chess, I lost 2 of 5", CTX);
    expect(p.record).toEqual({ name: "Akhil", wins: 3, games: 5, opponent: "TJ" });
    expect(p.chance).toBe(0.571429);
  });

  it("a handicap on the underdog moves the underdog down, never up", () => {
    const p = parseVoiceBet("AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, TJ is hungover", CTX);
    expect(p.modifiers).toEqual([{ text: "hungover", appliesTo: "TJ", kind: "disadvantage" }]);
    expect(p.lines[0].sides[0].chance).toBeGreaterThan(0.75);
    expect(p.lines[0].sides[0].chance).toBe(0.916667);
    expect(p.lines[0].sides[1].chance).toBe(0.083333);
  });

  it("a stated price wins over the record", () => {
    const p = parseVoiceBet("AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, call it 60/40", CTX);
    expect(p.chanceSource).toBe("user_set");
    expect(p.lines[0].sides).toEqual([{ label: "AJ", chance: 0.6 }, { label: "TJ", chance: 0.4 }]);
  });

  it("a record plus a stated total: Laplace prices the winner, the total keeps its number at even", () => {
    const p = parseVoiceBet("Me vs TJ in FC 26, I won 6 of 8, over 3.5 goals", CTX);
    const total = p.lines.find((l) => l.market_type === "over_under")!;
    const winner = p.lines.find((l) => l.market_type === "moneyline")!;
    expect(total.line).toBe(3.5);
    expect(total.sides.map((s) => s.chance)).toEqual([0.5, 0.5]);
    expect(winner.sides).toEqual([{ label: "Akhil", chance: 0.7 }, { label: "TJ", chance: 0.3 }]);
    expect(p.chanceOn).toBe("Akhil");
    expect(p.chanceSource).toBe("laplace");
  });

  it("stakes are read but never required", () => {
    expect(parseVoiceBet("Me vs TJ, game to 11, loser buys dinner", CTX).stake).toEqual({ type: "MEALS", amount: 1 });
    expect(parseVoiceBet("Me vs TJ, game to 11, for 25 cents", CTX).stake).toEqual({ type: "CENTS", amount: 25 });
    expect(parseVoiceBet("Me vs TJ, game to 11, bragging rights", CTX).stake).toEqual({ type: "BRAGGING" });
  });

  it("works with no context at all", () => {
    const p = parseVoiceBet("Sam vs Dev, first to 21");
    expect(p.sides).toEqual([{ label: "Sam" }, { label: "Dev" }]);
    expect(p.behavior).toBe("create");
  });
});

import { teamNamesSaid } from "@/lib/sports/game";

describe("a bet on a real game, said the way people say it", () => {
  it("reads a bare number staked as dollars", () => {
    expect(parseVoiceBet("rohan and I bet 20 that the knicks beat the raptors", CTX).stake).toEqual({ type: "CENTS", amount: 2000 });
    expect(parseVoiceBet("AJ vs TJ at pool, loser pays 10", CTX).stake).toEqual({ type: "CENTS", amount: 1000 });
    // A number that is not money is left alone.
    expect(parseVoiceBet("I bet 3 games to 1 that I beat AJ", CTX).stake).not.toEqual({ type: "CENTS", amount: 300 });
  });

  it("knows which pro teams a sentence names, and that 20 bucks is money", () => {
    expect(teamNamesSaid("rohan and I bet 20 that the knicks beat the raptors by more than 5")).toEqual(["knicks", "raptors"]);
    expect(teamNamesSaid("I bet rohan 20 bucks I win at pool")).toEqual([]);
    expect(teamNamesSaid("AJ vs TJ at pickup basketball")).toEqual([]);
  });
});
