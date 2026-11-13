import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { counterLine, createBet, marketOddsSource, proposeLine, reviewLine } from "@/lib/bets";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput, Market } from "@/lib/odds/types";
import { createBetSchema, zOddsSource } from "@/lib/validation";

/** Market.oddsSource / setById persisted on create, proposed, accepted and countered lines. */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
let A: string, B: string;
const input: AnyInput = { template: "ANY", prompt: "test", participants: ["A", "B"], category: "other" };
const ml = (key: string, oddsSource?: Market["oddsSource"]): Market => ({
  ...buildMarket(key, "moneyline", `Winner ${key}`, [
    { key: "a", label: "A", prob: 0.5 },
    { key: "b", label: "B", prob: 0.5 },
  ], 0),
  ...(oddsSource ? { oddsSource } : {}),
});
const prop = { label: "B airballs", kind: "prop" as const, line: null, outcomes: [{ label: "Yes", prob: 0.3 }, { label: "No", prob: 0.7 }] };

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: n, usernameKey: n.toLowerCase(), emoji: "😎", email: `${n}@x.test` } });
  [A, B] = (await Promise.all([u("osa"), u("osb")])).map((x) => x.id);
});
afterAll(() => db.$disconnect());

describe("Market.oddsSource", () => {
  it("is stored per market on create; user lines are set by the creator", async () => {
    const bet = await createBet(db, {
      creatorId: A,
      title: "Sources",
      input,
      markets: [ml("ai", "ai"), ml("math"), ml("user", "user"), ml("live", "live")],
      why: [],
      stakeType: "POINTS",
      stakeAmount: 100,
    });
    const rows = await db.market.findMany({ where: { betId: bet.id }, orderBy: { sort: "asc" }, include: { setBy: true } });
    expect(rows.map((m) => [m.oddsSource, m.setById])).toEqual([
      ["ai", null],
      ["math", null],
      ["user", A],
      ["live", null],
    ]);
    expect(rows[2].setBy?.username).toBe("osa");
  });

  it("proposed and accepted lines are 'user', set by the proposer; a counter is set by the counterer", async () => {
    const bet = await createBet(db, { creatorId: A, title: "Lines", input, markets: [ml("ml")], why: [], stakeType: "POINTS", stakeAmount: 100, lineMode: "APPROVAL" });
    const proposed = await proposeLine(db, { userId: B, betId: bet.id, ...prop });
    expect(proposed).toMatchObject({ oddsSource: "user", setById: B, status: "PROPOSED" });
    await reviewLine(db, { userId: A, marketId: proposed.id, approve: true });
    expect(await db.market.findUniqueOrThrow({ where: { id: proposed.id } })).toMatchObject({ status: "ACTIVE", oddsSource: "user", setById: B });

    const second = await proposeLine(db, { userId: B, betId: bet.id, ...prop, label: "B bricks" });
    const counter = await counterLine(db, { userId: A, marketId: second.id, ...prop, label: "B bricks", outcomes: [{ label: "Yes", prob: 0.4 }, { label: "No", prob: 0.6 }] });
    expect(counter).toMatchObject({ oddsSource: "user", setById: A });
  });

  it("setBy is cleared if that user is deleted (onDelete SetNull)", async () => {
    const c = await db.user.create({ data: { username: "osc", usernameKey: "osc", emoji: "😎", email: "osc@x.test" } });
    const bet = await createBet(db, { creatorId: A, title: "Gone", input, markets: [ml("ml")], why: [], stakeType: "POINTS", stakeAmount: 100, lineMode: "OPEN" });
    const line = await proposeLine(db, { userId: c.id, betId: bet.id, ...prop });
    await db.pick.deleteMany({ where: { userId: c.id } });
    await db.activity.deleteMany({ where: { userId: c.id } });
    await db.userBadge.deleteMany({ where: { userId: c.id } });
    await db.user.delete({ where: { id: c.id } });
    expect(await db.market.findUniqueOrThrow({ where: { id: line.id } })).toMatchObject({ oddsSource: "user", setById: null });
  });

  it("validation keeps a zod enum and unknown sources fall back to math", () => {
    expect(zOddsSource.options).toEqual(["live", "ai", "math", "user"]);
    expect(zOddsSource.safeParse("book").success).toBe(false);
    expect(marketOddsSource("ai")).toBe("ai");
    expect(marketOddsSource("nonsense")).toBe("math");
    expect(marketOddsSource(undefined)).toBe("math");
    const base = { title: "t", input, why: [], source: "ai", vig: 0, groupId: null };
    const mk = (oddsSource: unknown) => ({ ...base, markets: [{ kind: "moneyline", label: "W", oddsSource, outcomes: [{ label: "A", prob: 0.5 }, { label: "B", prob: 0.5 }] }] });
    expect(createBetSchema.safeParse(mk("ai")).success).toBe(true);
    expect(createBetSchema.safeParse(mk("sportsbook")).success).toBe(false);
  });
});
