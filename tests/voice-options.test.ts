import { describe, expect, it } from "vitest";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { asksWhich, inlineOptions, oneOption, optionList } from "@/lib/voice/options";

const three = ["Egg rolls", "Mozz sticks", "Wings"];

describe("a list of things to pick between", () => {
  it("reads the list whatever separates it", () => {
    for (const said of ["egg rolls, mozz sticks, wings", "egg rolls + mozz sticks + wings", "egg rolls - mozz sticks - wings", "egg rolls. mozz sticks. wings", "egg rolls / mozz sticks / wings", "egg rolls; mozz sticks; wings", "egg rolls | mozz sticks | wings", "egg rolls or mozz sticks or wings", "egg rolls\nmozz sticks\nwings", "1. egg rolls 2. mozz sticks 3. wings", "egg rolls, mozz sticks and wings", "egg rolls, mozz sticks, or wings", "the options are egg rolls, mozz sticks, wings", "Egg rolls,mozz sticks,wings", "egg rolls + mozz sticks - wings"]) expect(optionList(said), said).toEqual(three);
  });
  it("keeps a dish said with an and as one thing, and a hyphenated word whole", () => {
    expect(optionList("mac and cheese, wings, fries")).toEqual(["Mac and cheese", "Wings", "Fries"]);
    expect(optionList("wings, mac and cheese")).toEqual(["Wings", "Mac and cheese"]);
    expect(optionList("rock-paper-scissors, chess")).toEqual(["Rock-paper-scissors", "Chess"]);
    expect(optionList("egg rolls and wings")).toEqual(["Egg rolls", "Wings"]);
  });
  it("is not a list when it is a sentence or one thing", () => {
    for (const said of ["me vs TJ he won 7 of 10", "pizza", "he is hurt, and I am rested", ""]) expect(optionList(said), said).toBeNull();
    expect(oneOption("wings")).toEqual(["Wings"]);
    expect(oneOption("he won 7 of 10")).toBeNull();
  });
  it("finds the list inside a which question", () => {
    expect(asksWhich("which item will hitesh eat first")).toBe(true);
    expect(asksWhich("me vs TJ, which of us wins")).toBe(false);
    expect(inlineOptions("which will hitesh eat first: egg rolls, mozz sticks or wings")).toEqual({ question: "which will hitesh eat first", options: three });
    expect(inlineOptions("what does rishi order first, pizza or tacos")?.options).toEqual(["Pizza", "Tacos"]);
    expect(inlineOptions("which item will hitesh eat first")).toBeNull();
  });
});

describe("a bet on which of several things", () => {
  const ctx = { me: "aj", friends: ["Hitesh", "Rishi", "TJ"], plain: true };
  const q = "which item will hitesh eat first";
  it("asks for the options, then makes one line with every option on it", () => {
    const first = parseVoiceBet(q, ctx);
    expect(first.behavior).toBe("clarify");
    expect(first.followUp?.question).toMatch(/^What are the options/);
    const p = parseVoiceBet(q, { ...ctx, prior: first, answer: "egg rolls, mozz sticks, wings" });
    expect(p.behavior).toBe("create");
    expect(p.sides.map((s) => s.label)).toEqual(three);
    expect(p.lines[0]).toMatchObject({ market_type: "multi_way", label: "Which item will Hitesh eat first" });
    expect(p.lines[0].sides.map((s) => s.chance)).toEqual([0.333333, 0.333333, 0.333333]);
  });
  it("takes the options one at a time", () => {
    const first = parseVoiceBet(q, ctx);
    const one = parseVoiceBet(q, { ...ctx, prior: first, answer: "egg rolls" });
    expect(one.behavior).toBe("clarify");
    expect(one.followUp?.question).toMatch(/^What else could it be besides Egg rolls/);
    const all = parseVoiceBet(q, { ...ctx, prior: one, answer: "mozz sticks. wings" });
    expect(all.sides.map((s) => s.label)).toEqual(three);
    expect(all.behavior).toBe("create");
  });
  it("reads the options from the question itself", () => {
    const p = parseVoiceBet("what does rishi order first, pizza or tacos", ctx);
    expect(p.sides.map((s) => s.label)).toEqual(["Pizza", "Tacos"]);
    expect(p.lines[0]).toMatchObject({ market_type: "moneyline", label: "What does Rishi order first" });
  });
  it("still reads people as people", () => {
    const first = parseVoiceBet("game to 11", ctx);
    expect(parseVoiceBet("game to 11", { ...ctx, prior: first, answer: "me and rishi" }).sides.map((s) => s.label)).toEqual(["aj", "Rishi"]);
    expect(parseVoiceBet("game to 11", { ...ctx, prior: first, answer: "Rishi, TJ" }).sides.map((s) => s.label)).toEqual(["Rishi", "TJ"]);
    const rec = parseVoiceBet("game to 11", { ...ctx, prior: first, answer: "me vs TJ, he won 7 of 10" });
    expect(rec.sides.map((s) => s.label)).toEqual(["aj", "TJ"]);
    expect(rec.record).toMatchObject({ name: "TJ", wins: 7, games: 10 });
  });
});
