import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseBet } from "@/lib/ai/parse";
import { aiJson } from "@/lib/ai/openai";
import {
  BetError,
  castVote,
  createBet,
  flagDispute,
  markPaid,
  placePick,
  proposeLine,
  proposeSettlement,
  reopenBet,
  reviewLine,
  settleBet,
} from "@/lib/bets";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";

/** End-to-end bet lifecycle against a throwaway SQLite DB (see tests/global-setup.ts). */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
let A: string, B: string, C: string;

const input: AnyInput = { template: "ANY", prompt: "test", participants: ["A", "B"], category: "other" };
const coinFlip = () => [
  buildMarket("ml", "moneyline", "Winner", [
    { key: "a", label: "A", prob: 0.5 },
    { key: "b", label: "B", prob: 0.5 },
  ], 0),
];
const mk = (creatorId: string, extra: Partial<Parameters<typeof createBet>[1]> = {}) =>
  createBet(db, { creatorId, title: "Test bet", input, markets: coinFlip(), why: [], stakeType: "MONEY", stakeAmount: 10, ...extra });
const outcomes = (betId: string) => db.outcome.findMany({ where: { market: { betId, status: "ACTIVE" } }, orderBy: { sort: "asc" } });

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: n, usernameKey: n.toLowerCase(), emoji: "😎", email: `${n}@x.test` } });
  [A, B, C] = (await Promise.all([u("ua"), u("ub"), u("uc")])).map((x) => x.id);
});
afterAll(() => db.$disconnect());

describe("live odds on picks", () => {
  it("locks the price you saw, then moves the line toward the action", async () => {
    const bet = await mk(A);
    const [a, b] = await outcomes(bet.id);
    expect(a.odds).toBe(100);
    const pick = await placePick(db, { userId: B, outcomeId: a.id, localHour: 2 });
    expect(pick.odds).toBe(100);
    const [a2, b2] = await outcomes(bet.id);
    expect(a2.prob).toBeGreaterThan(0.5);
    expect(a2.odds).toBeLessThan(b2.odds);
    expect(a2.modelProb).toBeCloseTo(0.5);
    expect(await db.oddsTick.count({ where: { outcomeId: a.id } })).toBe(2); // open + move
    const next = await placePick(db, { userId: C, outcomeId: a.id });
    expect(next.odds).toBe(a2.odds); // C paid the moved price
    await expect(placePick(db, { userId: B, outcomeId: b.id })).rejects.toThrow(BetError); // one pick per market
    const badges = await db.userBadge.findMany({ where: { userId: B } });
    expect(badges.map((x) => x.badge)).toEqual(expect.arrayContaining(["first_pick", "night_owl"]));
  });
});

describe("user-proposed lines", () => {
  it("needs creator approval in approval mode, instant in open mode", async () => {
    const bet = await mk(A, { lineMode: "APPROVAL" });
    const line = { label: "B airballs", kind: "prop", line: null, outcomes: [{ label: "Yes", prob: 0.3 }, { label: "No", prob: 0.7 }] };
    const m = await proposeLine(db, { userId: B, betId: bet.id, ...line });
    expect(m.status).toBe("PROPOSED");
    const yes = (await db.outcome.findFirstOrThrow({ where: { marketId: m.id, key: "yes" } })).id;
    await expect(placePick(db, { userId: C, outcomeId: yes })).rejects.toThrow("isn't live");
    await expect(reviewLine(db, { userId: B, marketId: m.id, approve: true })).rejects.toThrow("Only the creator");
    await reviewLine(db, { userId: A, marketId: m.id, approve: true });
    await placePick(db, { userId: C, outcomeId: yes });
    expect((await db.userBadge.findMany({ where: { userId: B } })).map((x) => x.badge)).toContain("line_maker");

    const open = await mk(A, { lineMode: "OPEN" });
    expect((await proposeLine(db, { userId: C, betId: open.id, ...line })).status).toBe("ACTIVE");
  });
});

describe("settlement by group vote", () => {
  it("settles when a majority of participants confirms", async () => {
    const bet = await mk(A, { settleMode: "VOTE" });
    const [a, b] = await outcomes(bet.id);
    await placePick(db, { userId: B, outcomeId: a.id });
    await placePick(db, { userId: C, outcomeId: b.id });
    const market = await db.market.findFirstOrThrow({ where: { betId: bet.id } });
    await expect(settleBet(db, { userId: A, betId: bet.id, results: { [market.id]: "a" } })).rejects.toThrow("group vote");
    expect(await proposeSettlement(db, { userId: B, betId: bet.id, results: { [market.id]: "a" } })).toBe("OPEN"); // 1 of 3
    const p = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    await expect(castVote(db, { userId: "nobody", proposalId: p.id, vote: "CONFIRM" })).rejects.toThrow();
    expect(await castVote(db, { userId: A, proposalId: p.id, vote: "CONFIRM" })).toBe("ACCEPTED"); // 2 of 3
    const done = await db.bet.findUniqueOrThrow({ where: { id: bet.id }, include: { transfers: true, picks: true } });
    expect(done.status).toBe("SETTLED");
    expect(done.transfers).toHaveLength(1);
    expect(done.transfers[0]).toMatchObject({ fromId: C, toId: B });
    expect(done.picks.find((x) => x.userId === B)?.result).toBe("WIN");
  });

  it("a voted-down result flags the bet as disputed and keeps it open", async () => {
    const bet = await mk(A, { settleMode: "VOTE" });
    const [a, b] = await outcomes(bet.id);
    await placePick(db, { userId: B, outcomeId: a.id });
    const market = await db.market.findFirstOrThrow({ where: { betId: bet.id } });
    await proposeSettlement(db, { userId: B, betId: bet.id, results: { [market.id]: "a" } });
    const p = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    expect(await castVote(db, { userId: A, proposalId: p.id, vote: "DISPUTE", reason: "nope" })).toBe("REJECTED"); // 2 participants
    const after = await db.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(after).toMatchObject({ status: "OPEN", disputed: true });
    // a fresh proposal is allowed after the rejected one
    await placePick(db, { userId: C, outcomeId: b.id });
    expect(await proposeSettlement(db, { userId: C, betId: bet.id, results: { [market.id]: "b" } })).toBe("OPEN");
  });
});

describe("disputes, reopen and settling up", () => {
  it("creator settles, loser disputes, creator reopens; once paid it's locked", async () => {
    const bet = await mk(A);
    const [a, b] = await outcomes(bet.id);
    await placePick(db, { userId: B, outcomeId: a.id });
    await placePick(db, { userId: C, outcomeId: b.id });
    const market = await db.market.findFirstOrThrow({ where: { betId: bet.id } });
    await settleBet(db, { userId: A, betId: bet.id, results: { [market.id]: "a" } });
    await expect(flagDispute(db, { userId: "nobody", betId: bet.id })).rejects.toThrow();
    await flagDispute(db, { userId: C, betId: bet.id, reason: "Ref was blind" });
    expect((await db.bet.findUniqueOrThrow({ where: { id: bet.id } })).disputed).toBe(true);
    await reopenBet(db, { userId: A, betId: bet.id });
    const reopened = await db.bet.findUniqueOrThrow({ where: { id: bet.id }, include: { transfers: true, picks: true } });
    expect(reopened).toMatchObject({ status: "OPEN", disputed: false });
    expect(reopened.transfers).toHaveLength(0);
    expect(reopened.picks.every((p) => p.result === "PENDING")).toBe(true);

    await settleBet(db, { userId: A, betId: bet.id, results: { [market.id]: "b" } });
    const t = await db.transfer.findFirstOrThrow({ where: { betId: bet.id } });
    expect(t).toMatchObject({ fromId: B, toId: C });
    await expect(markPaid(db, { userId: A, transferIds: [t.id] })).rejects.toThrow("not your debt");
    expect(await markPaid(db, { userId: B, transferIds: [t.id] })).toBe(1);
    expect(await markPaid(db, { userId: C, transferIds: [t.id] })).toBe(0); // idempotent
    expect((await db.transfer.findUniqueOrThrow({ where: { id: t.id } })).paidById).toBe(B);
    await expect(reopenBet(db, { userId: A, betId: bet.id })).rejects.toThrow("paid");
  });
});

describe("AI layer falls back to math", () => {
  it("returns null without a key and the parser still produces lines", async () => {
    expect(process.env.OPENAI_API_KEY ?? "").toBe("");
    const r = await aiJson({ kind: "t", instructions: "", input: "x", schemaName: "x", schema: {}, parse: () => ({}) });
    expect(r).toBeNull();
    const bet = await parseBet("Catan game night tonight, 4 players", { me: "ua", friends: ["ub", "uc"], userId: A, useAi: true });
    if (bet.behavior !== "bet") throw new Error(`expected a bet, got ${bet.behavior}`);
    expect(bet.source).toBe("math");
    expect(bet.markets.every((m) => m.oddsSource === "math")).toBe(true);
    expect(bet.markets[0].outcomes).toHaveLength(4);
    expect(bet.markets[0].outcomes.map((o) => o.label)).toEqual(["ua", "ub", "uc", "Player 4"]);
  });
});
