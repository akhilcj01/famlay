import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBet, placePick, settleBet } from "@/lib/bets";
import { anySuggestPoints, countStakeMismatch } from "@/lib/market-view";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { settleMarket } from "@/lib/settle";
import { apportionWhole, countBase, isCountStake, stakeTerms } from "@/lib/stakes";

describe("count stakes: whole units, the odds set the split", () => {
  it("-362: the favorite puts up 4 meals to win 1 (3.62:1 rounds to 4:1)", () => {
    expect(stakeTerms(1, -362, "MEALS")).toEqual({ risk: 4, win: 1, whole: true, suggestPoints: false });
  });
  it("+362: the underdog puts up 1 meal to win 4", () => {
    expect(stakeTerms(1, 362, "MEALS")).toEqual({ risk: 1, win: 4, whole: true, suggestPoints: false });
  });
  it("even money is 1 to 1", () => {
    expect(stakeTerms(1, 100, "MEALS")).toEqual({ risk: 1, win: 1, whole: true, suggestPoints: false });
    expect(stakeTerms(1, -100, "MEALS")).toEqual({ risk: 1, win: 1, whole: true, suggestPoints: false });
  });
  it("+150 with 1 meal rounds to 1 to win 2 and suggests points (33% off fair)", () => {
    expect(stakeTerms(1, 150, "MEALS")).toEqual({ risk: 1, win: 2, whole: true, suggestPoints: true });
  });
  it("+150 with 2 meals is exact: 2 to win 3", () => {
    expect(stakeTerms(2, 150, "MEALS")).toEqual({ risk: 2, win: 3, whole: true, suggestPoints: false });
  });
  it("a long underdog at +1000 puts up 1 to win 10", () => {
    expect(stakeTerms(1, 1000, "MEALS")).toEqual({ risk: 1, win: 10, whole: true, suggestPoints: false });
  });
  it("flags only past 25% from fair", () => {
    expect(stakeTerms(1, -130, "MEALS")).toMatchObject({ risk: 1, win: 1, suggestPoints: false }); // 1:1 vs 1.3:1 = 23%
    expect(stakeTerms(1, -140, "MEALS")).toMatchObject({ risk: 1, win: 1, suggestPoints: true }); // 1:1 vs 1.4:1 = 29%
    expect(stakeTerms(1, -150, "MEALS")).toMatchObject({ risk: 2, win: 1, suggestPoints: true }); // 2:1 vs 1.5:1 = 33%
  });
  it("minimum 1 a side, whole base", () => {
    expect(stakeTerms(0.4, 110, "MEALS")).toMatchObject({ risk: 1, win: 1 });
    expect(stakeTerms(2.6, -362, "MEALS")).toMatchObject({ risk: 11, win: 3 });
    expect(countBase(0)).toBe(1);
  });
  it("money, cents and points keep decimals and never suggest points", () => {
    const m = stakeTerms(10, -362, "MONEY");
    expect(m.risk).toBe(10);
    expect(m.win).toBeCloseTo(2.7624, 3);
    expect(m.suggestPoints).toBe(false);
    expect(stakeTerms(100, 150, "POINTS")).toEqual({ risk: 100, win: 150, whole: false, suggestPoints: false });
    expect(isCountStake("MEALS")).toBe(true);
    expect(["MONEY", "CENTS", "POINTS"].some(isCountStake)).toBe(false);
  });
  it("slip helpers expose the flag and the copy", () => {
    expect(anySuggestPoints(1, [-362, 362], "MEALS")).toBe(false);
    expect(anySuggestPoints(1, [-180, 150], "MEALS")).toBe(true);
    expect(anySuggestPoints(10, [150], "MONEY")).toBe(false);
    expect(countStakeMismatch("MEALS")).toBe("Whole meals can't match these odds closely.");
    expect(countStakeMismatch("POINTS")).toBeNull();
  });
});

describe("apportionWhole", () => {
  it("splits whole units pro-rata with largest remainder and respects caps", () => {
    expect(apportionWhole(1, [1, 1])).toEqual([1, 0]);
    expect(apportionWhole(5, [1, 1, 2])).toEqual([1, 1, 3]);
    expect(apportionWhole(4, [4, 1], [4, 1])).toEqual([3, 1]);
    expect(apportionWhole(0, [1, 2])).toEqual([0, 0]);
  });
});

describe("whole-unit settlement", () => {
  const fav = (pickId: string, userId: string) => ({ pickId, userId, outcomeKey: "fav", stake: 4, toWin: 1, odds: -362 });
  const dog = (pickId: string, userId: string) => ({ pickId, userId, outcomeKey: "dog", stake: 1, toWin: 4, odds: 362 });

  it("favorite loses: owes 4 whole meals", () => {
    const s = settleMarket([fav("p1", "A"), dog("p2", "B")], "dog", { whole: true });
    expect(s.transfers).toEqual([{ from: "A", to: "B", amount: 4 }]);
  });
  it("favorite wins: collects 1 meal", () => {
    const s = settleMarket([fav("p1", "A"), dog("p2", "B")], "fav", { whole: true });
    expect(s.transfers).toEqual([{ from: "B", to: "A", amount: 1 }]);
  });
  it("never splits a meal: one favorite against two dogs", () => {
    const s = settleMarket([fav("p1", "A"), dog("p2", "B"), dog("p3", "C")], "fav", { whole: true });
    expect(s.transfers).toEqual([{ from: "B", to: "A", amount: 1 }]);
    for (const r of s.results) expect(Number.isInteger(r.net)).toBe(true);
    const s2 = settleMarket([fav("p1", "A"), fav("p4", "D"), dog("p2", "B"), dog("p3", "C")], "dog", { whole: true });
    expect(s2.transfers.every((t) => Number.isInteger(t.amount))).toBe(true);
    expect(s2.transfers.reduce((a, t) => a + t.amount, 0)).toBe(8);
  });
});

describe("count stakes end to end: pick, settle, ledger", () => {
  const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
  let A: string, B: string;
  const input: AnyInput = { template: "ANY", prompt: "test", participants: ["A", "B"], category: "other" };
  beforeAll(async () => {
    const u = (n: string) => db.user.create({ data: { username: n, usernameKey: n, emoji: "😎", email: `${n}@x.test` } });
    [A, B] = (await Promise.all([u("meal_a"), u("meal_b")])).map((x) => x.id);
  });
  afterAll(() => db.$disconnect());

  it("stores whole-unit stakes per pick and writes whole meal debts", async () => {
    const market = buildMarket("ml", "moneyline", "Winner", [
      { key: "fav", label: "Fav", prob: 0.7835 },
      { key: "dog", label: "Dog", prob: 0.2165 },
    ], 0);
    expect(market.outcomes.map((o) => o.odds)).toEqual([-362, 362]);
    const bet = await createBet(db, { creatorId: A, title: "Meal test", input, markets: [market], why: [], stakeType: "MEALS", stakeAmount: 1.4 });
    expect(bet.stakeAmount).toBe(1);
    const [f, d] = await db.outcome.findMany({ where: { market: { betId: bet.id } }, orderBy: { sort: "asc" } });
    const pf = await placePick(db, { userId: A, outcomeId: f.id });
    expect(pf.odds).toBe(-362);
    expect(pf.stake).toBe(4);
    const pd = await placePick(db, { userId: B, outcomeId: d.id });
    expect(pd.stake).toBe(stakeTerms(1, pd.odds, "MEALS").risk);
    const ml = await db.market.findFirstOrThrow({ where: { betId: bet.id } });
    await settleBet(db, { userId: A, betId: bet.id, results: { [ml.id]: "dog" } });
    const ts = await db.transfer.findMany({ where: { betId: bet.id } });
    expect(ts).toHaveLength(1);
    expect(ts[0]).toMatchObject({ fromId: A, toId: B, amount: 4, stakeType: "MEALS" });
    const picks = await db.pick.findMany({ where: { betId: bet.id } });
    expect(picks.find((p) => p.userId === A)?.net).toBe(-4);
    expect(picks.find((p) => p.userId === B)?.net).toBe(4);
  });
});
