import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createBet, placePick, proposeLine, reviewLine } from "@/lib/bets";
import { moveFromHistory } from "@/lib/market-view";
import { isFixedLine } from "@/lib/odds/live";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput, Market } from "@/lib/odds/types";
import { voiceBetToCreatePayload } from "@/lib/voice/bet";
import { parseVoiceBet } from "@/lib/voice/fallback";

/**
 * Fixed lines: a line a person set or sent keeps its price. Voice-created markets (Market.fixed)
 * and user lines (oddsSource "user") never move with picks; model-priced wizard markets still do.
 */
const viewer = vi.hoisted(() => ({ current: null as null | { id: string; username: string; email: null; isDemo: boolean; createdAt: Date } }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => viewer.current }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));

const { createVoiceBetAction } = await import("@/app/new/voice-actions");

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `fx${Date.now().toString(36)}`;
const CTX = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
let A: { id: string; username: string; createdAt: Date }, B: string, C: string, D: string;

const input: AnyInput = { template: "ANY", prompt: "test", participants: ["A", "B"], category: "other" };
const ml = (extra: Partial<Market> = {}): Market => ({
  ...buildMarket("ml", "moneyline", "Winner", [
    { key: "a", label: "A", prob: 0.65 },
    { key: "b", label: "B", prob: 0.35 },
  ], 0),
  ...extra,
});
const mk = (markets: Market[]) => createBet(db, { creatorId: A.id, title: "Fixed lines", input, markets, why: [], stakeType: "POINTS", stakeAmount: 100 });
const outcomesOf = (marketId: string) => db.outcome.findMany({ where: { marketId }, orderBy: { sort: "asc" } });
const history = async (outcomeId: string) => (await db.oddsTick.findMany({ where: { outcomeId }, orderBy: { createdAt: "asc" } })).map((t) => t.prob);

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: `${tag}${n}`, usernameKey: `${tag}${n}`, email: `${tag}${n}@fixed.test` } });
  const [a, b, c, d] = await Promise.all([u("a"), u("b"), u("c"), u("d")]);
  A = a;
  [B, C, D] = [b.id, c.id, d.id];
});
afterEach(() => {
  viewer.current = null;
});
afterAll(() => db.$disconnect());

describe("voice-created markets are fixed-price", () => {
  const text = "AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot";

  it("every market in the voice payload is marked fixed, whatever the chanceSource", () => {
    for (const said of [text, "AJ vs TJ 1v1 basketball", "Me vs TJ in FC 26, I won 6 of 8, over 3.5 goals"]) {
      const r = voiceBetToCreatePayload(parseVoiceBet(said, CTX));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.payload.markets.every((m) => m.fixed === true)).toBe(true);
    }
  });

  it("65/35: both sides lock at the stated odds and the displayed price never moves", async () => {
    viewer.current = { id: A.id, username: A.username, email: null, isDemo: false, createdAt: A.createdAt };
    const r = await createVoiceBetAction({ parse: parseVoiceBet(text, CTX), text });
    expect(r.error).toBeUndefined();
    const bet = await db.bet.findUniqueOrThrow({ where: { slug: r.slug! }, include: { markets: true } });
    const market = bet.markets[0];
    // Still a math line (it can explain itself from the record), but fixed.
    expect([market.oddsSource, market.setById, market.fixed]).toEqual(["math", null, true]);
    const [aj, tj] = await outcomesOf(market.id);
    expect([aj.odds, tj.odds]).toEqual([-186, 186]);

    const first = await placePick(db, { userId: B, outcomeId: aj.id });
    expect(first.odds).toBe(-186);
    const second = await placePick(db, { userId: C, outcomeId: tj.id });
    expect(second.odds).toBe(186); // not the shifted +233
    const third = await placePick(db, { userId: D, outcomeId: tj.id });
    expect(third.odds).toBe(186);

    const [aj2, tj2] = await outcomesOf(market.id);
    expect(aj2.prob).toBeCloseTo(0.65, 6);
    expect(tj2.prob).toBeCloseTo(0.35, 6);
    expect([aj2.odds, tj2.odds]).toEqual([-186, 186]);
    expect(aj2.prob).toBe(aj2.modelProb);
    // Only the opening tick: no movement to draw, no Delta.
    for (const o of [aj2, tj2]) {
      const h = await history(o.id);
      expect(h).toHaveLength(1);
      expect(moveFromHistory(h, o.prob)).toBeNull();
    }
  });
});

describe("model-priced markets stay live", () => {
  it("moves toward the picked side and the next pick pays the moved price", async () => {
    const bet = await mk([ml()]);
    const market = bet.markets[0];
    expect(market.fixed).toBe(false);
    expect(isFixedLine(market)).toBe(false);
    const [a, b] = market.outcomes;
    expect([a.odds, b.odds]).toEqual([-186, 186]);
    const first = await placePick(db, { userId: B, outcomeId: a.id });
    expect(first.odds).toBe(-186);
    const [a2, b2] = await outcomesOf(market.id);
    expect(a2.prob).toBeGreaterThan(0.65);
    expect(b2.odds).toBeGreaterThan(186);
    expect(a2.modelProb).toBeCloseTo(0.65, 6);
    const second = await placePick(db, { userId: C, outcomeId: b.id });
    expect(second.odds).toBe(b2.odds);
    expect(second.odds).not.toBe(186);
    expect((await history(a.id)).length).toBeGreaterThan(1);
  });

  it("ai and live reference lines are not fixed either", async () => {
    const bet = await mk([ml({ key: "ai", oddsSource: "ai" }), ml({ key: "live", oddsSource: "live" })]);
    expect(bet.markets.map((m) => m.fixed)).toEqual([false, false]);
    await placePick(db, { userId: B, outcomeId: bet.markets[0].outcomes[0].id });
    expect((await outcomesOf(bet.markets[0].id))[0].prob).toBeGreaterThan(0.65);
  });
});

describe("user lines are fixed", () => {
  it("a line the creator set by hand (oddsSource user) does not move", async () => {
    const bet = await mk([ml({ oddsSource: "user" })]);
    const market = bet.markets[0];
    expect([market.oddsSource, market.setById, market.fixed]).toEqual(["user", A.id, true]);
    const [a, b] = market.outcomes;
    expect((await placePick(db, { userId: B, outcomeId: a.id })).odds).toBe(-186);
    expect((await placePick(db, { userId: C, outcomeId: b.id })).odds).toBe(186);
    expect((await outcomesOf(market.id)).map((o) => [Number(o.prob.toFixed(6)), o.odds])).toEqual([[0.65, -186], [0.35, 186]]);
    expect(await db.oddsTick.count({ where: { marketId: market.id } })).toBe(2); // opening ticks only
  });

  it("a proposed and approved line does not move, while the model line beside it still does", async () => {
    const bet = await mk([ml()]);
    const proposed = await proposeLine(db, { userId: B, betId: bet.id, label: "B airballs", kind: "prop", line: null, outcomes: [{ label: "Yes", prob: 0.3 }, { label: "No", prob: 0.7 }] });
    expect(proposed).toMatchObject({ status: "PROPOSED", oddsSource: "user", fixed: true });
    await reviewLine(db, { userId: A.id, marketId: proposed.id, approve: true });
    const [yes, no] = await outcomesOf(proposed.id);
    const first = await placePick(db, { userId: C, outcomeId: yes.id });
    expect(first.odds).toBe(yes.odds);
    const second = await placePick(db, { userId: D, outcomeId: no.id });
    expect(second.odds).toBe(no.odds);
    const after = await outcomesOf(proposed.id);
    expect(after.map((o) => [o.prob, o.odds])).toEqual([yes, no].map((o) => [o.prob, o.odds]));
    expect(after[0].prob).toBeCloseTo(0.3, 6);
    expect(await db.oddsTick.count({ where: { marketId: proposed.id } })).toBe(2); // the approval ticks only

    await placePick(db, { userId: C, outcomeId: bet.markets[0].outcomes[0].id });
    expect((await outcomesOf(bet.markets[0].id))[0].prob).toBeGreaterThan(0.65);
  });

  it("a legacy proposed line (stored math, with a proposer) counts as fixed", () => {
    expect(isFixedLine({ fixed: false, oddsSource: "math", proposerId: "u1" })).toBe(true);
    expect(isFixedLine({ fixed: false, oddsSource: "math", proposerId: null })).toBe(false);
  });
});
