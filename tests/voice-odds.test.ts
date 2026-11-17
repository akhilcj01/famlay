import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CHANCE_MAX,
  CHANCE_MIN,
  americanFromChance,
  applyModifier,
  applyModifierToSide,
  applyModifiers,
  clipChance,
  evenChance,
  expandChance,
  fmt6,
  formatAmericanOdds,
  laplace,
  parlayChance,
  round6,
  shrinkChance,
} from "@/lib/voice/odds";
import { oddsByLabel, parlayOf, priceParse, repriceParse, setUserChance, type VoiceSlots } from "@/lib/voice/price";
import { voiceBetToCreatePayload, voiceBetTitle } from "@/lib/voice/bet";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { mergeAiSlots, shouldRefine, type AiSlots } from "@/lib/voice/refine";
import { createBetSchema } from "@/lib/validation";
import { bayesianWinProb } from "@/lib/odds/h2h";

/** Expected values below are worked by hand from the contract (voice-to-bet-spec.md "Chance math"). */

describe("laplace: (W + 1) / (N + 2)", () => {
  it("the contract's worked examples", () => {
    expect(round6(laplace(3, 10))).toBe(0.333333); // 4/12
    expect(round6(laplace(7, 10))).toBe(0.666667); // 8/12
    expect(laplace(8, 10)).toBe(0.75); // 9/12
    expect(laplace(2, 10)).toBe(0.25); // 3/12
  });
  it("the two sides of a record are complements", () => {
    for (const [w, n] of [[3, 10], [8, 10], [0, 4], [5, 5], [1, 1]] as const) expect(laplace(w, n) + laplace(n - w, n)).toBeCloseTo(1, 12);
  });
  it("edges: no games is a coin flip; a sweep is never 0 or 1; wins are capped at games", () => {
    expect(laplace(0, 0)).toBe(0.5); // 1/2
    expect(laplace(5, 5)).toBeCloseTo(6 / 7, 12);
    expect(laplace(0, 5)).toBeCloseTo(1 / 7, 12);
    expect(laplace(9, 5)).toBe(laplace(5, 5));
    expect(laplace(-2, 5)).toBe(laplace(0, 5));
  });
  it("lib/odds/h2h.ts uses the same prior by default", () => {
    for (const [w, n] of [[3, 10], [7, 10], [8, 10], [1, 1]] as const) expect(bayesianWinProb(w, n)).toBeCloseTo(laplace(w, n), 12);
  });
});

describe("modifiers: shrink 0.6 toward 0.5, advantage is the inverse", () => {
  it("disadvantage: p' = 0.5 + (p - 0.5) * 0.6", () => {
    expect(round6(applyModifier(0.75, "disadvantage"))).toBe(0.65); // 0.5 + 0.25 * 0.6
    expect(round6(applyModifier(2 / 3, "disadvantage"))).toBe(0.6); // 0.5 + 0.166667 * 0.6
    expect(applyModifier(0.5, "disadvantage")).toBe(0.5);
  });
  it("advantage: p' = 0.5 + (p - 0.5) / 0.6, clipped to 0.98", () => {
    expect(round6(applyModifier(0.65, "advantage"))).toBe(0.75); // 0.5 + 0.15 / 0.6
    expect(round6(applyModifier(0.75, "advantage"))).toBe(0.916667); // 0.5 + 0.25 / 0.6
    expect(applyModifier(0.9, "advantage")).toBe(CHANCE_MAX); // 0.5 + 0.4 / 0.6 = 1.1667 -> 0.98
    expect(applyModifier(0.5, "advantage")).toBe(0.5);
  });
  it("advantage undoes a disadvantage", () => {
    for (const p of [0.55, 0.6, 0.75, 0.3, 0.2]) expect(expandChance(shrinkChance(p))).toBeCloseTo(p, 12);
  });
  it("two disadvantages apply once each: 0.75 -> 0.65 -> 0.59", () => {
    expect(round6(applyModifiers(0.75, [{ kind: "disadvantage", on: "self" }, { kind: "disadvantage", on: "self" }]))).toBe(0.59);
  });
  it("direction-safe on the underdog: a handicap never helps the side that has it", () => {
    // TJ at 0.25 with a disadvantage is 1 - expand(0.75) = 1 - 0.916667, not a climb to 0.35.
    expect(round6(applyModifierToSide(0.25, "disadvantage"))).toBe(0.083333);
    // TJ at 0.25 with an advantage is 1 - shrink(0.75) = 0.35.
    expect(round6(applyModifierToSide(0.25, "advantage"))).toBe(0.35);
    expect(round6(applyModifierToSide(0.75, "disadvantage"))).toBe(0.65);
    for (const p of [0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9]) {
      expect(applyModifierToSide(p, "disadvantage")).toBeLessThanOrEqual(p);
      expect(applyModifierToSide(p, "advantage")).toBeGreaterThanOrEqual(p);
    }
  });
  it("a modifier on the opponent moves the holder the other way", () => {
    // AJ 0.75, TJ (0.25) hungover: AJ goes to 0.916667.
    expect(round6(applyModifiers(0.75, [{ kind: "disadvantage", on: "opponent" }]))).toBe(0.916667);
    // AJ 0.75, TJ gets a head start: AJ shrinks to 0.65.
    expect(round6(applyModifiers(0.75, [{ kind: "advantage", on: "opponent" }]))).toBe(0.65);
  });
});

describe("clip, round, even, parlay, American odds", () => {
  it("clips to 0.02..0.98", () => {
    expect(clipChance(0.999)).toBe(CHANCE_MAX);
    expect(clipChance(0.001)).toBe(CHANCE_MIN);
    expect(clipChance(0.4)).toBe(0.4);
    expect(clipChance(Number.NaN)).toBe(0.5);
    expect(CHANCE_MIN).toBe(0.02);
    expect(CHANCE_MAX).toBe(0.98);
  });
  it("rounds to 6 decimals", () => {
    expect(round6(1 / 3)).toBe(0.333333);
    expect(round6(2 / 3)).toBe(0.666667);
    expect(round6(0.1234565)).toBe(0.123457);
    expect(fmt6(0.65)).toBe("0.650000");
  });
  it("no record: 0.5 two-way, 1/n for a field", () => {
    expect(evenChance(2)).toBe(0.5);
    expect(evenChance(4)).toBe(0.25);
    expect(round6(evenChance(3))).toBe(0.333333);
    expect(evenChance(1)).toBe(0.5);
  });
  it("parlay is the product of its legs", () => {
    expect(parlayChance([0.5, 0.5])).toBe(0.25);
    expect(round6(parlayChance([0.65, 0.5, 1 / 3]))).toBe(0.108333); // 0.65 * 0.5 * 0.333333
    expect(parlayChance([0.7])).toBe(0.7);
    expect(parlayChance([])).toBe(0);
  });
  it("American odds from a chance", () => {
    expect(americanFromChance(0.5)).toBe(100);
    expect(americanFromChance(0.65)).toBe(-186); // 0.65 / 0.35 = 1.857
    expect(americanFromChance(0.35)).toBe(186);
    expect(americanFromChance(0.75)).toBe(-300);
    expect(americanFromChance(0.25)).toBe(300);
    expect(americanFromChance(2 / 3)).toBe(-200);
    expect(formatAmericanOdds(186)).toBe("+186");
    expect(formatAmericanOdds(-186)).toBe("-186");
    expect(formatAmericanOdds(100)).toBe("EVEN");
  });
});

const BASE: VoiceSlots = {
  activity: "pickup basketball",
  game: "1v1",
  sides: [{ label: "AJ" }, { label: "TJ" }],
  teams: null,
  record: { name: "AJ", wins: 8, games: 10, opponent: "TJ" },
  modifiers: [],
  lines: [{ market_type: "moneyline", label: "Winner", line: null, sides: [{ label: "AJ", chance: 0 }, { label: "TJ", chance: 0 }], unit: "winner" }],
  stake: null,
};

describe("priceParse: the order of the contract", () => {
  it("record only: laplace", () => {
    const p = priceParse(BASE);
    expect(p.lines[0].sides).toEqual([{ label: "AJ", chance: 0.75 }, { label: "TJ", chance: 0.25 }]);
    expect([p.chance, p.chanceOn, p.chanceSource]).toEqual([0.75, "AJ", "laplace"]);
    expect(p.behavior).toBe("create");
  });
  it("the record holder can be the second side", () => {
    const p = priceParse({ ...BASE, record: { name: "TJ", wins: 3, games: 10, opponent: "AJ" } });
    expect(p.lines[0].sides).toEqual([{ label: "AJ", chance: 0.666667 }, { label: "TJ", chance: 0.333333 }]);
    expect([p.chance, p.chanceOn]).toEqual([0.333333, "TJ"]);
  });
  it("record + disadvantage: laplace+modifier, arithmetic in the reasoning", () => {
    const p = priceParse({ ...BASE, modifiers: [{ text: "on one foot", appliesTo: "AJ", kind: "disadvantage" }] });
    expect(p.lines[0].sides).toEqual([{ label: "AJ", chance: 0.65 }, { label: "TJ", chance: 0.35 }]);
    expect(p.chanceSource).toBe("laplace+modifier");
    expect(p.reasoning).toContain("(8+1)/(10+2) = 9/12 = 0.750000");
    expect(p.reasoning).toContain("p' = 0.5 + (p - 0.5) * 0.6 = 0.5 + 0.25 * 0.6 = 0.650000");
  });
  it("a user-set price beats the record and the modifier", () => {
    const p = priceParse({ ...BASE, modifiers: [{ text: "on one foot", appliesTo: "AJ", kind: "disadvantage" }] }, { userPrice: { on: "TJ", chance: 0.4 } });
    expect(p.lines[0].sides).toEqual([{ label: "AJ", chance: 0.6 }, { label: "TJ", chance: 0.4 }]);
    expect([p.chance, p.chanceOn, p.chanceSource]).toEqual([0.4, "TJ", "user_set"]);
  });
  it("a user-set price is clipped to 0.02..0.98", () => {
    expect(priceParse(BASE, { userPrice: { on: "AJ", chance: 0.999 } }).lines[0].sides.map((s) => s.chance)).toEqual([0.98, 0.02]);
  });
  it("no record: even, and a modifier alone has no edge to shrink", () => {
    const p = priceParse({ ...BASE, record: null, modifiers: [{ text: "left-handed", appliesTo: "TJ", kind: "disadvantage" }] });
    expect(p.lines[0].sides.map((s) => s.chance)).toEqual([0.5, 0.5]);
    expect(p.chanceSource).toBe("even");
    expect(p.reasoning).toContain("no edge to shrink");
  });
  it("n-way field: 1/n", () => {
    const sides = ["A1", "B1", "C1"].map((label) => ({ label }));
    const p = priceParse({ ...BASE, record: null, sides, lines: [{ market_type: "multi_way", label: "Winner", line: null, sides: sides.map((s) => ({ ...s, chance: 0 })) }] });
    expect(p.lines[0].sides.map((s) => s.chance)).toEqual([0.333333, 0.333333, 0.333333]);
    expect(p.chance).toBe(0.333333);
  });
  it("teams: the record holder is a member of the side", () => {
    const sides = [{ label: "Akhil + Rohan", members: ["Akhil", "Rohan"] }, { label: "AJ + TJ", members: ["AJ", "TJ"] }];
    const p = priceParse({ ...BASE, game: "2v2", sides, record: { name: "Akhil", wins: 4, games: 6 }, lines: [{ market_type: "moneyline", label: "Winner", line: null, sides: sides.map((s) => ({ label: s.label, chance: 0 })) }] });
    expect(p.lines[0].sides).toEqual([{ label: "Akhil + Rohan", chance: 0.625 }, { label: "AJ + TJ", chance: 0.375 }]); // 5/8
    expect(p.chanceOn).toBe("Akhil");
  });
  it("parlay: product of the first side of each leg; a record prices only its own leg", () => {
    const leg = (a: string, b: string) => ({ market_type: "moneyline" as const, label: `${a} beats ${b}`, line: null, sides: [{ label: a, chance: 0 }, { label: b, chance: 0 }] });
    const p = priceParse({ ...BASE, game: "parlay", activity: "custom", sides: ["AJ", "TJ", "Maya", "Rishi"].map((label) => ({ label })), lines: [leg("AJ", "TJ"), leg("Maya", "Rishi")] });
    expect(p.lines.map((l) => l.sides.map((s) => s.chance))).toEqual([[0.75, 0.25], [0.5, 0.5]]);
    expect([p.chance, p.chanceOn]).toEqual([0.375, "parlay"]); // 0.75 * 0.5
  });
});

describe("repriceParse / setUserChance / parlayOf: what the create card calls", () => {
  const CTX = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
  const oneFoot = () => parseVoiceBet("AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot", CTX);

  it("removing the modifier pill goes back to plain Laplace", () => {
    const p = repriceParse({ ...oneFoot(), modifiers: [] });
    expect(p.lines[0].sides.map((s) => s.chance)).toEqual([0.75, 0.25]);
    expect(p.chanceSource).toBe("laplace");
  });
  it("removing the record goes back to even", () => {
    const p = repriceParse({ ...oneFoot(), record: null, modifiers: [] });
    expect(p.lines[0].sides.map((s) => s.chance)).toEqual([0.5, 0.5]);
    expect(p.chanceSource).toBe("even");
  });
  it("editing the record re-prices", () => {
    const p = repriceParse({ ...oneFoot(), record: { name: "AJ", wins: 5, games: 10, opponent: "TJ" } });
    expect(p.lines[0].sides.map((s) => s.chance)).toEqual([0.5, 0.5]); // 6/12, nothing to shrink
  });
  it("the slider sets user_set and survives a later re-price", () => {
    const set = setUserChance(oneFoot(), 0.7);
    expect(set.lines[0].sides).toEqual([{ label: "AJ", chance: 0.7 }, { label: "TJ", chance: 0.3 }]);
    expect([set.chance, set.chanceOn, set.chanceSource]).toEqual([0.7, "AJ", "user_set"]);
    const again = repriceParse({ ...set, modifiers: [] });
    expect(again.lines[0].sides.map((s) => s.chance)).toEqual([0.7, 0.3]);
    expect(repriceParse(set, { keepUserSet: false }).lines[0].sides.map((s) => s.chance)).toEqual([0.65, 0.35]);
  });
  it("adding the missing sides fills the line and clears the sides follow-up", () => {
    const asked = parseVoiceBet("First to 11 tonight", CTX);
    const p = repriceParse({ ...asked, sides: [{ label: "Akhil" }, { label: "TJ" }] });
    expect(p.behavior).toBe("create");
    expect(p.followUp).toBeNull();
    expect(p.lines[0].sides).toEqual([{ label: "Akhil", chance: 0.5 }, { label: "TJ", chance: 0.5 }]);
  });
  it("parlayOf: product of the selected lines, null under two legs", () => {
    const p = parseVoiceBet("Me vs TJ in FC 26, I won 6 of 8, over 3.5 goals", CTX);
    const ou = p.lines.findIndex((l) => l.market_type === "over_under");
    const ml = p.lines.findIndex((l) => l.market_type === "moneyline");
    expect(parlayOf(p, [ou, ml])).toBe(0.35); // 0.5 * 0.7
    expect(parlayOf(p, [ou, ml], { [ml]: 1 })).toBe(0.15); // 0.5 * 0.3
    expect(parlayOf(p, [ou])).toBeNull();
  });
  it("oddsByLabel gives display odds per side", () => {
    expect(oddsByLabel(oneFoot())).toEqual({ AJ: "-186", TJ: "+186" });
  });
});

describe("voiceBetToCreatePayload: the existing create path takes it as is", () => {
  const CTX = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
  const md = readFileSync(join(__dirname, "../team/research/voice-evals.md"), "utf8");
  const FIXTURES = JSON.parse(/```json\n([\s\S]*?)\n```/.exec(md)![1]) as { id: string; prompt: string }[];

  it("every postable fixture validates against createBetSchema with the parse's chances", () => {
    let posted = 0;
    for (const f of FIXTURES) {
      const parse = parseVoiceBet(f.prompt, CTX);
      const r = voiceBetToCreatePayload(parse, { transcript: f.prompt });
      if (!parse.lines.some((l) => l.sides.length >= 2)) {
        expect(r.ok, f.id).toBe(false);
        continue;
      }
      expect(r.ok, f.id).toBe(true);
      if (!r.ok) continue;
      const ok = createBetSchema.safeParse(r.payload);
      expect(ok.success, `${f.id}: ${ok.success ? "" : JSON.stringify(ok.error.issues).slice(0, 300)}`).toBe(true);
      expect(r.payload.stakeType, f.id).toBe("POINTS");
      posted++;
    }
    expect(posted).toBe(14); // all but voice-015 (no sides yet)
  });

  it("carries the user's chance per side, club labels, and only the selected lines", () => {
    const parse = setUserChance(parseVoiceBet("Akhil won 3 of 10 vs Rohan, he's Barcelona, Rohan is Ivory Coast", CTX), 0.4);
    const r = voiceBetToCreatePayload(parse, { selected: [0], transcript: "said it", groupId: "g1", stakeType: "MEALS", stakeAmount: 2, settleMode: "VOTE" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = r.payload.markets[0];
    expect(m.kind).toBe("moneyline");
    expect(m.outcomes).toEqual([{ key: "a", label: "Akhil (Barcelona)", prob: 0.4 }, { key: "b", label: "Rohan (Ivory Coast)", prob: 0.6 }]);
    expect(m.oddsSource).toBe("user");
    expect(r.payload.input).toEqual({ template: "ANY", prompt: "said it", participants: ["Akhil", "Rohan"], category: "video_games" });
    expect([r.payload.groupId, r.payload.stakeType, r.payload.stakeAmount, r.payload.settleMode]).toEqual(["g1", "MEALS", 2, "VOTE"]);
    expect(r.payload.title).toBe("Akhil vs Rohan, fifa");
  });

  it("a parlay posts a combined market at the product of its legs, plus the legs", () => {
    const parse = parseVoiceBet("Parlay: I'll beat TJ in 1v1 to 11 and AJ beats Rishi at FIFA", CTX);
    const r = voiceBetToCreatePayload(parse);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.payload.markets.map((m) => m.key)).toEqual(["parlay", "moneyline_0", "moneyline_1"]);
    expect(r.payload.markets[0].outcomes.map((o) => o.prob)).toEqual([0.25, 0.75]);
    expect(createBetSchema.safeParse(r.payload).success).toBe(true);
    expect(voiceBetTitle(parse)).toContain("Parlay");
  });

  it("refusals and side-less parses do not post", () => {
    expect(voiceBetToCreatePayload(parseVoiceBet("Place $200 on the Chiefs at DraftKings for me", CTX)).ok).toBe(false);
    const r = voiceBetToCreatePayload(parseVoiceBet("First to 11 tonight", CTX));
    expect(r).toEqual({ ok: false, error: "Who is playing in the game to 11?" });
  });

  it("a said stake is used; dollars are never a voice stake type", () => {
    const meals = voiceBetToCreatePayload(parseVoiceBet("Me vs TJ, game to 11, loser buys dinner", CTX));
    expect(meals.ok && [meals.payload.stakeType, meals.payload.stakeAmount]).toEqual(["MEALS", 1]);
    expect(parseVoiceBet("Me vs TJ, game to 11, 5 bucks", CTX).stake).toEqual({ type: "CENTS", amount: 500 });
  });
});

describe("mergeAiSlots: the model fills slots, the math sets the numbers", () => {
  const CTX = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
  const EMPTY: AiSlots = { behavior: "create", refuse_reason: null, activity: null, game: null, sides: [], teams: [], record: null, modifiers: [], lines: [], stake: null, residual: null, follow_up: null };

  it("with a record, a model estimate is ignored", () => {
    const rules = parseVoiceBet("AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot", CTX);
    const out = mergeAiSlots(rules, { ...EMPTY, residual: { on: "AJ", chance: 0.9, why: "AJ is much better." }, record: { name: "AJ", wins: 9, games: 10, opponent: "TJ" } });
    expect(out.lines[0].sides.map((s) => s.chance)).toEqual([0.65, 0.35]);
    expect(out.chanceSource).toBe("laplace+modifier");
    expect(out.record).toEqual(rules.record);
    expect(out.reasoning).toBe(rules.reasoning);
  });
  it("a stated line is never dropped and a user-set line keeps the math", () => {
    const rules = parseVoiceBet("Maya and I vs Rishi and Jordan in FC 26, over 3.5 goals", CTX);
    const out = mergeAiSlots(rules, { ...EMPTY, lines: [{ market_type: "yes_no", label: "Both teams to score", line: null, line_on: null, unit: null, side_labels: ["Yes", "No"] }], residual: { on: "Akhil + Maya", chance: 0.7, why: "x" } });
    expect(out.lines.map((l) => l.label)).toEqual(["Total goals", "Both teams to score"]);
    expect(out.lines[0].line).toBe(3.5);
    expect(out.chanceSource).toBe("user_set");
    expect(out.lines.flatMap((l) => l.sides.map((s) => s.chance))).toEqual([0.5, 0.5, 0.5, 0.5]);
  });
  it("no record, no modifier, no user line: the estimate is used, clipped, explained, tagged ai", () => {
    const rules = parseVoiceBet("Me vs TJ, game to 11", CTX);
    const out = mergeAiSlots(rules, { ...EMPTY, residual: { on: "TJ", chance: 0.995, why: "TJ shoots 60 percent from three and Akhil shoots 30 percent." } });
    expect(out.chanceSource).toBe("ai");
    // The estimate's band is 5 to 95 percent, and the reason is the model's own words plus the split.
    expect(out.lines[0].sides).toEqual([{ label: "Akhil", chance: 0.05 }, { label: "TJ", chance: 0.95 }]);
    expect([out.chance, out.chanceOn]).toEqual([0.95, "TJ"]);
    expect(out.reasoning).toContain("TJ shoots 60 percent");
    expect(out.reasoning).toContain("TJ at 95% and Akhil at 5%");
  });
  it("a model estimate without a reason is ignored", () => {
    const rules = parseVoiceBet("Me vs TJ, game to 11", CTX);
    expect(mergeAiSlots(rules, { ...EMPTY, residual: { on: "TJ", chance: 0.7, why: "" } }).chanceSource).toBe("even");
  });
  it("a club is never promoted to a side, and names are never replaced by fewer", () => {
    const rules = parseVoiceBet("Both teams to score in our FC 26, I'm Liverpool, AJ is City", CTX);
    const out = mergeAiSlots(rules, { ...EMPTY, sides: [{ label: "Akhil", members: [] }, { label: "AJ", members: [] }, { label: "Liverpool", members: [] }, { label: "City", members: [] }] });
    expect(out.sides).toEqual(rules.sides);
  });
  it("the model can supply sides the rules missed; one follow-up at most, none after a reply", () => {
    const rules = parseVoiceBet("First to 11 tonight", CTX);
    const out = mergeAiSlots(rules, { ...EMPTY, sides: [{ label: "Akhil", members: [] }, { label: "TJ", members: [] }], behavior: "clarify", follow_up: { question: "Who is taller?", slot: "modifiers" } }, { answered: true });
    expect(out.sides.map((s) => s.label)).toEqual(["Akhil", "TJ"]);
    expect(out.followUp).toBeNull();
    expect(out.behavior).toBe("create");
    expect(out.lines[0].sides).toEqual([{ label: "Akhil", chance: 0.5 }, { label: "TJ", chance: 0.5 }]);
  });
  it("a model refusal is a flat refuse; a rules refusal is never overturned", () => {
    const rules = parseVoiceBet("Me vs TJ, game to 11", CTX);
    const refused = mergeAiSlots(rules, { ...EMPTY, behavior: "refuse", refuse_reason: "Callit doesn't move real money." });
    expect([refused.behavior, refused.followUp, refused.lines, refused.chance]).toEqual(["refuse", null, [], null]);
    const hard = parseVoiceBet("Place $200 on the Chiefs at DraftKings for me", CTX);
    expect(mergeAiSlots(hard, { ...EMPTY, sides: [{ label: "Akhil", members: [] }] })).toBe(hard);
  });
  it("shouldRefine: not for a clean parse or a refusal, yes for an unknown activity", () => {
    expect(shouldRefine(parseVoiceBet("Me vs TJ, game to 11", CTX), "Me vs TJ, game to 11")).toBe(false);
    expect(shouldRefine(parseVoiceBet("First to 11 tonight", CTX), "First to 11 tonight")).toBe(false);
    expect(shouldRefine(parseVoiceBet("Place $200 on the Chiefs at DraftKings for me", CTX), "x")).toBe(false);
    expect(shouldRefine(parseVoiceBet("Me vs TJ at who can hold their breath longer", CTX), "Me vs TJ at who can hold their breath longer")).toBe(true);
  });
});
