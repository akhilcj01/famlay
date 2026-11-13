import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BetError,
  UNMARK_PAID_WINDOW_MS,
  canUnmarkPaid,
  counterLine,
  createBet,
  markPaid,
  placePick,
  proposeLine,
  reviewLine,
  settleBet,
  unmarkPaid,
  withdrawLine,
} from "@/lib/bets";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";

/** Withdraw / counter a proposed line and the 24h "Not settled?" undo, against the test DB. */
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
  createBet(db, { creatorId, title: "Line test", input, markets: coinFlip(), why: [], stakeType: "MONEY", stakeAmount: 10, lineMode: "APPROVAL", ...extra });
const prop = (label = "B airballs", yes = 0.3) => ({ label, kind: "prop", line: null, outcomes: [{ label: "Yes", prob: yes }, { label: "No", prob: 1 - yes }] });
const statusOf = async (id: string) => (await db.market.findUniqueOrThrow({ where: { id } })).status;
const activity = (betId: string | null, type: string) => db.activity.findMany({ where: { type, ...(betId ? { betId } : {}) } });

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: n, usernameKey: n.toLowerCase(), emoji: "😎", email: `${n}@x.test` } });
  [A, B, C] = (await Promise.all([u("la"), u("lb"), u("lc")])).map((x) => x.id);
});
afterAll(() => db.$disconnect());

describe("withdraw a proposed line", () => {
  it("lets the proposer withdraw while pending and logs it", async () => {
    const bet = await mk(A);
    const m = await proposeLine(db, { userId: B, betId: bet.id, ...prop() });
    await withdrawLine(db, { userId: B, marketId: m.id });
    expect(await statusOf(m.id)).toBe("WITHDRAWN");
    const rows = await activity(bet.id, "LINE_WITHDRAWN");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: B });
    // a withdrawn line can't be reviewed or withdrawn again
    await expect(reviewLine(db, { userId: A, marketId: m.id, approve: true })).rejects.toThrow("withdrawn");
    await expect(withdrawLine(db, { userId: B, marketId: m.id })).rejects.toThrow(BetError);
  });

  it("rejects anyone but the proposer, including the creator", async () => {
    const bet = await mk(A);
    const m = await proposeLine(db, { userId: B, betId: bet.id, ...prop() });
    await expect(withdrawLine(db, { userId: C, marketId: m.id })).rejects.toThrow("Only the person who proposed");
    await expect(withdrawLine(db, { userId: A, marketId: m.id })).rejects.toThrow("Only the person who proposed");
    expect(await statusOf(m.id)).toBe("PROPOSED");
  });

  it("rejects withdrawing once the line was accepted or rejected", async () => {
    const bet = await mk(A);
    const accepted = await proposeLine(db, { userId: B, betId: bet.id, ...prop("one") });
    const rejected = await proposeLine(db, { userId: B, betId: bet.id, ...prop("two") });
    await reviewLine(db, { userId: A, marketId: accepted.id, approve: true });
    await reviewLine(db, { userId: A, marketId: rejected.id, approve: false });
    await expect(withdrawLine(db, { userId: B, marketId: accepted.id })).rejects.toThrow("already reviewed");
    await expect(withdrawLine(db, { userId: B, marketId: rejected.id })).rejects.toThrow("already reviewed");
    expect(await statusOf(accepted.id)).toBe("ACTIVE");
    expect(await statusOf(rejected.id)).toBe("REJECTED");
  });

  it("frees the slot: withdrawn lines don't count toward the 3-pending cap", async () => {
    const bet = await mk(A);
    const ms = [];
    for (let i = 0; i < 3; i++) ms.push(await proposeLine(db, { userId: B, betId: bet.id, ...prop(`p${i}`) }));
    await expect(proposeLine(db, { userId: B, betId: bet.id, ...prop("p3") })).rejects.toThrow("3 lines");
    await withdrawLine(db, { userId: B, marketId: ms[0].id });
    expect((await proposeLine(db, { userId: B, betId: bet.id, ...prop("p3") })).status).toBe("PROPOSED");
  });
});

describe("counter a proposed line", () => {
  it("atomically rejects the original and posts the counter", async () => {
    const bet = await mk(A);
    const orig = await proposeLine(db, { userId: B, betId: bet.id, ...prop("B airballs", 0.3) });
    const counter = await counterLine(db, { userId: A, marketId: orig.id, ...prop("B airballs twice", 0.2) });
    expect(await statusOf(orig.id)).toBe("REJECTED");
    expect(counter).toMatchObject({ betId: bet.id, proposerId: A, label: "B airballs twice", status: "ACTIVE" });
    expect(counter.outcomes.map((o) => o.key)).toEqual(["yes", "no"]);
    expect(await db.oddsTick.count({ where: { marketId: counter.id } })).toBe(2); // live -> opening ticks
    expect(await db.market.count({ where: { betId: bet.id, status: "PROPOSED" } })).toBe(0);
    const rows = await activity(bet.id, "LINE_COUNTERED");
    expect(rows).toHaveLength(1);
    expect(rows[0].text).toContain("lb");
  });

  it("only someone who can review the line may counter", async () => {
    const bet = await mk(A);
    const orig = await proposeLine(db, { userId: B, betId: bet.id, ...prop() });
    const before = await db.market.count({ where: { betId: bet.id } });
    await expect(counterLine(db, { userId: C, marketId: orig.id, ...prop("mine instead") })).rejects.toThrow("Only the creator");
    await expect(counterLine(db, { userId: B, marketId: orig.id, ...prop("mine instead") })).rejects.toThrow("Only the creator");
    expect(await statusOf(orig.id)).toBe("PROPOSED");
    expect(await db.market.count({ where: { betId: bet.id } })).toBe(before);
  });

  it("fails on an already-reviewed line and leaves no new line behind", async () => {
    const bet = await mk(A);
    const orig = await proposeLine(db, { userId: B, betId: bet.id, ...prop() });
    await reviewLine(db, { userId: A, marketId: orig.id, approve: false });
    const before = await db.market.count({ where: { betId: bet.id } });
    await expect(counterLine(db, { userId: A, marketId: orig.id, ...prop("too late") })).rejects.toThrow("Already reviewed");
    expect(await db.market.count({ where: { betId: bet.id } })).toBe(before);
    expect(await db.market.count({ where: { betId: bet.id, status: "PROPOSED" } })).toBe(0);
    expect(await activity(bet.id, "LINE_COUNTERED")).toHaveLength(0);
  });

  it("rolls back the rejection when the counter itself is invalid", async () => {
    const bet = await mk(A);
    const orig = await proposeLine(db, { userId: B, betId: bet.id, ...prop() });
    const bad = { label: "Dupes", kind: "prop", line: null, outcomes: [{ label: "Yes", prob: 0.5 }, { label: "yes", prob: 0.5 }] };
    const before = await db.market.count({ where: { betId: bet.id } });
    await expect(counterLine(db, { userId: A, marketId: orig.id, ...bad })).rejects.toThrow("different labels");
    expect(await statusOf(orig.id)).toBe("PROPOSED"); // not orphaned as REJECTED
    expect(await db.market.count({ where: { betId: bet.id } })).toBe(before);
  });

  it("can't counter on a closed bet", async () => {
    const bet = await mk(A);
    const orig = await proposeLine(db, { userId: B, betId: bet.id, ...prop() });
    const [a] = await db.outcome.findMany({ where: { market: { betId: bet.id, status: "ACTIVE" } }, orderBy: { sort: "asc" } });
    await placePick(db, { userId: B, outcomeId: a.id });
    const ml = await db.market.findFirstOrThrow({ where: { betId: bet.id, status: "ACTIVE" } });
    await settleBet(db, { userId: A, betId: bet.id, results: { [ml.id]: "a" } }); // settling rejects pending lines
    await expect(counterLine(db, { userId: A, marketId: orig.id, ...prop("late") })).rejects.toThrow(BetError);
    expect(await db.market.count({ where: { betId: bet.id, status: "PROPOSED" } })).toBe(0);
  });
});

describe("Not settled? (undo mark paid)", () => {
  /** A settled bet where B owes C, marked paid by B at `paidAt`. */
  async function paidDebt(paidAt: Date) {
    const bet = await mk(A);
    const [a, b] = await db.outcome.findMany({ where: { market: { betId: bet.id, status: "ACTIVE" } }, orderBy: { sort: "asc" } });
    await placePick(db, { userId: B, outcomeId: a.id });
    await placePick(db, { userId: C, outcomeId: b.id });
    const ml = await db.market.findFirstOrThrow({ where: { betId: bet.id } });
    await settleBet(db, { userId: A, betId: bet.id, results: { [ml.id]: "b" } });
    const t = await db.transfer.findFirstOrThrow({ where: { betId: bet.id } });
    expect(t).toMatchObject({ fromId: B, toId: C });
    expect(await markPaid(db, { userId: B, transferIds: [t.id], at: paidAt })).toBe(1);
    return { bet, t };
  }

  it("the marker can undo within 24h: fields cleared, activity posted, balance open again", async () => {
    const paidAt = new Date("2026-11-10T12:00:00Z");
    const { bet, t } = await paidDebt(paidAt);
    const now = new Date(paidAt.getTime() + 3 * 60 * 60 * 1000);
    expect(await unmarkPaid(db, { userId: B, transferIds: [t.id], now })).toBe(1);
    const after = await db.transfer.findUniqueOrThrow({ where: { id: t.id } });
    expect(after.paidAt).toBeNull();
    expect(after.paidById).toBeNull();
    const rows = await activity(bet.id, "UNPAID");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ userId: B });
    expect(rows[0].text).toContain("unmarked paid");
    // it's an open debt again, so it can be re-marked
    expect(await markPaid(db, { userId: B, transferIds: [t.id] })).toBe(1);
  });

  it("allows undo at exactly 24h", async () => {
    const paidAt = new Date("2026-11-10T12:00:00Z");
    const { t } = await paidDebt(paidAt);
    expect(await unmarkPaid(db, { userId: B, transferIds: [t.id], now: new Date(paidAt.getTime() + UNMARK_PAID_WINDOW_MS) })).toBe(1);
  });

  it("rejects undo after 24h", async () => {
    const paidAt = new Date("2026-11-10T12:00:00Z");
    const { bet, t } = await paidDebt(paidAt);
    const now = new Date(paidAt.getTime() + UNMARK_PAID_WINDOW_MS + 1);
    await expect(unmarkPaid(db, { userId: B, transferIds: [t.id], now })).rejects.toThrow("24 hours");
    const after = await db.transfer.findUniqueOrThrow({ where: { id: t.id } });
    expect(after.paidById).toBe(B);
    expect(after.paidAt).toEqual(paidAt);
    expect(await activity(bet.id, "UNPAID")).toHaveLength(0);
  });

  it("rejects undo by anyone but the marker, including the other side of the debt", async () => {
    const paidAt = new Date();
    const { t } = await paidDebt(paidAt);
    await expect(unmarkPaid(db, { userId: C, transferIds: [t.id] })).rejects.toThrow("Only the person who marked it paid");
    await expect(unmarkPaid(db, { userId: A, transferIds: [t.id] })).rejects.toThrow("Only the person who marked it paid");
    expect((await db.transfer.findUniqueOrThrow({ where: { id: t.id } })).paidById).toBe(B);
  });

  it("rejects undo on a debt that isn't marked paid", async () => {
    const paidAt = new Date();
    const { t } = await paidDebt(paidAt);
    await unmarkPaid(db, { userId: B, transferIds: [t.id] });
    await expect(unmarkPaid(db, { userId: B, transferIds: [t.id] })).rejects.toThrow("isn't marked paid");
    await expect(unmarkPaid(db, { userId: B, transferIds: ["missing"] })).rejects.toThrow("not found");
  });

  it("canUnmarkPaid matches the server rule", () => {
    const paidAt = new Date("2026-11-10T12:00:00Z");
    const t = { paidAt, paidById: "u1" };
    expect(canUnmarkPaid(t, "u1", new Date(paidAt.getTime() + 1000))).toBe(true);
    expect(canUnmarkPaid(t, "u1", new Date(paidAt.getTime() + UNMARK_PAID_WINDOW_MS + 1))).toBe(false);
    expect(canUnmarkPaid(t, "u2", paidAt)).toBe(false);
    expect(canUnmarkPaid(t, null, paidAt)).toBe(false);
    expect(canUnmarkPaid({ paidAt: null, paidById: null }, "u1")).toBe(false);
  });
});

describe("unmark paid takes back badges the paid mark earned", () => {
  let D: string, E: string, n = 0;
  beforeAll(async () => {
    const u = (name: string) => db.user.create({ data: { username: name, usernameKey: name, emoji: "😎", email: `${name}@x.test` } });
    [D, E] = (await Promise.all([u("saint_d"), u("saint_e")])).map((x) => x.id);
  });

  /** An open debt where D owes E (E creates, D takes a, E takes b, b wins). */
  async function debt() {
    const bet = await mk(E, { title: `Saint ${n++}` });
    const [a, b] = await db.outcome.findMany({ where: { market: { betId: bet.id, status: "ACTIVE" } }, orderBy: { sort: "asc" } });
    await placePick(db, { userId: D, outcomeId: a.id });
    await placePick(db, { userId: E, outcomeId: b.id });
    const ml = await db.market.findFirstOrThrow({ where: { betId: bet.id } });
    await settleBet(db, { userId: E, betId: bet.id, results: { [ml.id]: "b" } });
    return db.transfer.findFirstOrThrow({ where: { betId: bet.id, fromId: D } });
  }
  const saint = () => db.userBadge.findUnique({ where: { userId_badge: { userId: D, badge: "settle_saint" } } });
  const saintFeed = () => db.activity.findMany({ where: { userId: D, type: "BADGE", text: { contains: "Settle-Up Saint" } } });

  it("awards Settle-Up Saint on the 5th mark, revokes it (and its feed item) on unmark, keeps other badges", async () => {
    const ts = [];
    for (let i = 0; i < 5; i++) ts.push(await debt());
    const t0 = new Date(Date.now() - 60 * 60 * 1000);
    for (let i = 0; i < 4; i++) await markPaid(db, { userId: D, transferIds: [ts[i].id], at: new Date(t0.getTime() + i * 1000) });
    expect(await saint()).toBeNull();
    const fifth = new Date(t0.getTime() + 10_000);
    await markPaid(db, { userId: D, transferIds: [ts[4].id], at: fifth });
    expect((await saint())?.unlockedAt).toEqual(fifth);
    expect(await saintFeed()).toHaveLength(1);
    const firstPick = await db.userBadge.findUnique({ where: { userId_badge: { userId: D, badge: "first_pick" } } });
    expect(firstPick).not.toBeNull();

    await unmarkPaid(db, { userId: D, transferIds: [ts[4].id] });
    expect(await saint()).toBeNull();
    expect(await saintFeed()).toHaveLength(0);
    expect(await db.userBadge.findUnique({ where: { userId_badge: { userId: D, badge: "first_pick" } } })).not.toBeNull();

    // Paying it again earns it back.
    await markPaid(db, { userId: D, transferIds: [ts[4].id] });
    expect(await saint()).not.toBeNull();
    expect(await saintFeed()).toHaveLength(1);
  });

  it("keeps the badge when the other paid marks still earn it", async () => {
    // D already has 5 paid; a 6th in a fresh batch, then undo just that one.
    const t6 = await debt();
    await markPaid(db, { userId: D, transferIds: [t6.id] });
    await unmarkPaid(db, { userId: D, transferIds: [t6.id] });
    expect(await saint()).not.toBeNull();
    expect(await saintFeed()).toHaveLength(1);
  });

  it("keeps the badge when one of a batch that unlocked it is undone but 5 remain", async () => {
    // Reset: D has 5 paid marks; take the badge away so a 2-debt batch below is what unlocks it.
    const paid = await db.transfer.findMany({ where: { fromId: D, paidAt: { not: null } }, orderBy: { paidAt: "desc" } });
    expect(paid).toHaveLength(5);
    const extra = await debt();
    const batch = new Date();
    await db.userBadge.deleteMany({ where: { userId: D, badge: "settle_saint" } });
    await db.activity.deleteMany({ where: { userId: D, type: "BADGE", text: { contains: "Settle-Up Saint" } } });
    // 4 earlier marks + 2 in this batch = 6; the badge unlocks with the batch. Undoing one leaves 5.
    await unmarkPaid(db, { userId: D, transferIds: [paid[0].id] });
    await markPaid(db, { userId: D, transferIds: [paid[0].id, extra.id], at: batch });
    expect((await saint())?.unlockedAt).toEqual(batch);
    await unmarkPaid(db, { userId: D, transferIds: [extra.id] });
    expect(await saint()).not.toBeNull();
    expect(await saintFeed()).toHaveLength(1);
  });
});
