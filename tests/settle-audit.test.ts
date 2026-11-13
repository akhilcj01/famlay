import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BetError, castVote, createBet, placePick, proposeLine, proposeSettlement, reopenBet, reviewLine, settleBet, voidBet } from "@/lib/bets";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { myBetResult } from "@/lib/result-view";

/**
 * Settlement audit (pass 5, chunk O). A money bet must always end with exactly one winning side
 * per market and one IOU per debtor/creditor pair, whatever the path: creator settle, group vote,
 * changed / conflicting votes, double submits (sequential and concurrent), reopen + re-settle,
 * multi-market bets and accepted user lines.
 */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
let A: string, B: string, C: string, D: string;

const input: AnyInput = { template: "ANY", prompt: "audit", participants: ["A", "B"], category: "other" };
const winner = (key = "ml") =>
  buildMarket(key, "moneyline", "Winner", [
    { key: "a", label: "A", prob: 0.5 },
    { key: "b", label: "B", prob: 0.5 },
  ], 0);
const overUnder = () =>
  buildMarket("ou", "total", "Makes O/U 15.5", [
    { key: "over", label: "Over 15.5", prob: 0.5 },
    { key: "under", label: "Under 15.5", prob: 0.5 },
  ], 0, { line: 15.5 });
const mk = (extra: Partial<Parameters<typeof createBet>[1]> = {}) =>
  createBet(db, { creatorId: A, title: "Audit bet", input, markets: [winner()], why: [], stakeType: "MONEY", stakeAmount: 10, ...extra });

async function book(betId: string) {
  const markets = await db.market.findMany({ where: { betId, status: "ACTIVE" }, orderBy: { sort: "asc" }, include: { outcomes: { orderBy: { sort: "asc" } } } });
  return markets;
}
async function state(betId: string) {
  return db.bet.findUniqueOrThrow({ where: { id: betId }, include: { transfers: true, picks: { include: { outcome: true } }, markets: true, proposals: true } });
}
/** Every settled market has exactly one winning outcome among its picks (or is void), and picks match it by id. */
async function expectCleanSettle(betId: string) {
  const s = await state(betId);
  for (const m of s.markets.filter((x) => x.status === "ACTIVE")) {
    const picks = s.picks.filter((p) => p.marketId === m.id);
    expect(m.result).not.toBeNull();
    if (m.result === "PUSH") {
      expect(picks.every((p) => p.result === "PUSH")).toBe(true);
      continue;
    }
    const win = await db.outcome.findFirstOrThrow({ where: { marketId: m.id, key: m.result! } });
    for (const p of picks) expect(p.result).toBe(p.outcomeId === win.id ? "WIN" : "LOSS");
    const winningOutcomes = new Set(picks.filter((p) => p.result === "WIN").map((p) => p.outcomeId));
    expect(winningOutcomes.size).toBeLessThanOrEqual(1);
  }
  const pairs = s.transfers.map((t) => `${t.fromId}->${t.toId}`);
  expect(new Set(pairs).size).toBe(pairs.length); // one IOU per debtor/creditor pair
  for (const t of s.transfers) expect(s.transfers.some((u) => u.fromId === t.toId && u.toId === t.fromId)).toBe(false); // never both ways
  return s;
}

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: n, usernameKey: n.toLowerCase(), emoji: "😎", email: `${n}@audit.test` } });
  [A, B, C, D] = (await Promise.all([u("sa_a"), u("sa_b"), u("sa_c"), u("sa_d")])).map((x) => x.id);
});
afterAll(() => db.$disconnect());

describe("creator settle", () => {
  it("a two-sided money bet yields exactly one winning side and one IOU", async () => {
    const bet = await mk();
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    await settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "b" } });
    const s = await expectCleanSettle(bet.id);
    expect(s.picks.find((p) => p.userId === B)?.result).toBe("WIN");
    expect(s.picks.find((p) => p.userId === A)?.result).toBe("LOSS");
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: A, toId: B, amount: 10 });
  });

  it("a sequential double submit is a no-op (same result) or refused (different result)", async () => {
    const bet = await mk();
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    await settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } });
    await settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } }); // double tap: fine, nothing changes
    await expect(settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "b" } })).rejects.toThrow("Already settled");
    const s = await expectCleanSettle(bet.id);
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: B, toId: A });
    expect(await db.activity.count({ where: { betId: bet.id, type: "SETTLED" } })).toBe(1);
  });

  it("concurrent settles (Promise.all) produce one settlement and one IOU", async () => {
    const bet = await mk();
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    const out = await Promise.allSettled([
      settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } }),
      settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } }),
      settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } }),
    ]);
    for (const r of out) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(BetError);
    const s = await expectCleanSettle(bet.id);
    expect(s.transfers).toHaveLength(1);
    expect(await db.activity.count({ where: { betId: bet.id, type: "SETTLED" } })).toBe(1);
  });

  it("concurrent settles to different sides: exactly one wins, the bet is consistent", async () => {
    const bet = await mk();
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    const out = await Promise.allSettled([
      settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } }),
      settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "b" } }),
    ]);
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const s = await expectCleanSettle(bet.id);
    expect(s.picks.filter((p) => p.result === "WIN")).toHaveLength(1);
    expect(s.transfers).toHaveLength(1);
  });

  it("reopen + re-settle to the other side flips cleanly", async () => {
    const bet = await mk();
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    await settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } });
    await reopenBet(db, { userId: A, betId: bet.id });
    await expect(reopenBet(db, { userId: A, betId: bet.id })).rejects.toThrow(BetError); // double reopen
    await settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "b" } });
    const s = await expectCleanSettle(bet.id);
    expect(s.picks.find((p) => p.userId === B)?.result).toBe("WIN");
    expect(s.picks.find((p) => p.userId === A)?.result).toBe("LOSS");
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: A, toId: B, amount: 10 });
  });

  it("void after a concurrent settle can't leave a half-settled bet", async () => {
    const bet = await mk();
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    await Promise.allSettled([
      settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } }),
      voidBet(db, { userId: A, betId: bet.id }),
    ]);
    const s = await state(bet.id);
    if (s.status === "VOID") {
      expect(s.transfers).toHaveLength(0);
      expect(s.picks.every((p) => p.result === "PUSH")).toBe(true);
    } else {
      expect(s.status).toBe("SETTLED");
      await expectCleanSettle(bet.id);
      expect(s.transfers).toHaveLength(1);
    }
  });
});

describe("multi-market bets", () => {
  it("markets don't cross-contaminate: shared outcome keys settle per market by outcome id", async () => {
    // Two markets whose outcomes share keys ("a" / "b"): a result for one must not decide the other.
    const bet = await mk({ markets: [winner("g1"), winner("g2")] });
    const [m1, m2] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m1.outcomes[0].id }); // A: g1 a
    await placePick(db, { userId: B, outcomeId: m1.outcomes[1].id }); // B: g1 b
    await placePick(db, { userId: B, outcomeId: m2.outcomes[0].id }); // B: g2 a
    await placePick(db, { userId: C, outcomeId: m2.outcomes[1].id }); // C: g2 b
    await settleBet(db, { userId: A, betId: bet.id, results: { [m1.id]: "a", [m2.id]: "b" } });
    const s = await expectCleanSettle(bet.id);
    const r = (u: string, mid: string) => s.picks.find((p) => p.userId === u && p.marketId === mid)?.result;
    expect([r(A, m1.id), r(B, m1.id), r(B, m2.id), r(C, m2.id)]).toEqual(["WIN", "LOSS", "LOSS", "WIN"]);
    expect(s.transfers.map((t) => `${t.fromId}->${t.toId}:${t.amount}`).sort()).toEqual([`${B}->${A}:10`, `${B}->${C}:10`].sort());
  });

  it("opposite debts between the same two people on one bet net to a single IOU", async () => {
    const bet = await mk({ markets: [winner(), overUnder()] });
    const [ml, ou] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: ml.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: ml.outcomes[1].id });
    await placePick(db, { userId: A, outcomeId: ou.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: ou.outcomes[1].id });
    // A wins the winner market, B wins the total: 10 each way, nobody owes anybody.
    await settleBet(db, { userId: A, betId: bet.id, results: { [ml.id]: "a", [ou.id]: "under" } });
    const s = await expectCleanSettle(bet.id);
    expect(s.transfers).toHaveLength(0);
    // Picks still record their own result.
    expect(s.picks.filter((p) => p.userId === A).map((p) => p.result).sort()).toEqual(["LOSS", "WIN"]);
  });

  it("an accepted user line settles on its own outcomes; a still-proposed line is rejected, never settled", async () => {
    const bet = await mk();
    const line = { label: "B airballs", kind: "prop", line: null, outcomes: [{ label: "Yes", prob: 0.3 }, { label: "No", prob: 0.7 }] };
    const accepted = await proposeLine(db, { userId: B, betId: bet.id, ...line });
    await reviewLine(db, { userId: A, marketId: accepted.id, approve: true });
    const pending = await proposeLine(db, { userId: B, betId: bet.id, ...line, label: "B dunks" });
    const [ml, prop] = await book(bet.id);
    expect(prop.id).toBe(accepted.id);
    await placePick(db, { userId: A, outcomeId: ml.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: ml.outcomes[1].id });
    await placePick(db, { userId: A, outcomeId: prop.outcomes.find((o) => o.key === "no")!.id });
    await placePick(db, { userId: C, outcomeId: prop.outcomes.find((o) => o.key === "yes")!.id });
    await settleBet(db, { userId: A, betId: bet.id, results: { [ml.id]: "b", [prop.id]: "no" } });
    const s = await expectCleanSettle(bet.id);
    expect((await db.market.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe("REJECTED");
    expect(s.picks.find((p) => p.userId === A && p.marketId === ml.id)?.result).toBe("LOSS");
    expect(s.picks.find((p) => p.userId === A && p.marketId === prop.id)?.result).toBe("WIN");
    expect(s.picks.find((p) => p.userId === C)?.result).toBe("LOSS");
  });

  it("rejects a result key that isn't one of the market's own outcomes", async () => {
    const bet = await mk({ markets: [winner(), overUnder()] });
    const [ml, ou] = await book(bet.id);
    await placePick(db, { userId: B, outcomeId: ml.outcomes[1].id });
    await expect(settleBet(db, { userId: A, betId: bet.id, results: { [ml.id]: "over", [ou.id]: "under" } })).rejects.toThrow("Invalid result");
    expect((await state(bet.id)).status).toBe("OPEN");
  });
});

describe("group vote", () => {
  const voteBet = async () => {
    const bet = await mk({ settleMode: "VOTE" });
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    return { bet, m };
  };

  it("vote settle: exactly one winning side and one IOU", async () => {
    const { bet, m } = await voteBet();
    expect(await proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } })).toBe("OPEN"); // 1 of 2
    const p = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    expect(await castVote(db, { userId: A, proposalId: p.id, vote: "CONFIRM" })).toBe("ACCEPTED");
    const s = await expectCleanSettle(bet.id);
    expect(s.picks.find((x) => x.userId === B)?.result).toBe("WIN");
    expect(s.picks.find((x) => x.userId === A)?.result).toBe("LOSS");
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: A, toId: B });
    expect(s.disputed).toBe(false);
  });

  it("conflicting votes (1-1) don't settle", async () => {
    const { bet, m } = await voteBet();
    await proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } });
    const p = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    expect(await castVote(db, { userId: A, proposalId: p.id, vote: "DISPUTE" })).toBe("REJECTED");
    const s = await state(bet.id);
    expect(s.status).toBe("OPEN");
    expect(s.transfers).toHaveLength(0);
    expect(s.picks.every((x) => x.result === "PENDING")).toBe(true);
    // A vote on the closed proposal changes nothing.
    await expect(castVote(db, { userId: A, proposalId: p.id, vote: "CONFIRM" })).rejects.toThrow("closed");
    expect((await state(bet.id)).status).toBe("OPEN");
  });

  it("a changed vote replaces the old one (one vote per user)", async () => {
    const bet = await mk({ settleMode: "VOTE" });
    const [m] = await book(bet.id);
    for (const [u, i] of [[A, 0], [B, 1], [C, 0], [D, 1]] as const) await placePick(db, { userId: u, outcomeId: m.outcomes[i].id });
    // 4 participants, 3 needed. B proposes (1 confirm), C disputes, then changes to confirm, then D confirms.
    await proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } });
    const p = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    expect(await castVote(db, { userId: C, proposalId: p.id, vote: "DISPUTE" })).toBe("OPEN");
    expect(await castVote(db, { userId: C, proposalId: p.id, vote: "CONFIRM" })).toBe("OPEN");
    expect(await castVote(db, { userId: C, proposalId: p.id, vote: "CONFIRM" })).toBe("OPEN"); // repeat: still one vote
    expect(await db.settleVote.count({ where: { proposalId: p.id } })).toBe(2);
    expect(await castVote(db, { userId: D, proposalId: p.id, vote: "CONFIRM" })).toBe("ACCEPTED");
    const s = await expectCleanSettle(bet.id);
    expect(s.picks.filter((x) => x.result === "WIN").map((x) => x.userId).sort()).toEqual([B, D].sort());
    expect(s.disputed).toBe(false); // the dispute was withdrawn and the majority agreed
  });

  it("double-submitted proposals (concurrent) leave one open proposal and settle once", async () => {
    const { bet, m } = await voteBet();
    const out = await Promise.allSettled([
      proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } }),
      proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } }),
    ]);
    // Same person, same result: the second tap is a no-op, not an error.
    expect(out.map((r) => r.status)).toEqual(["fulfilled", "fulfilled"]);
    expect(await db.settleProposal.count({ where: { betId: bet.id } })).toBe(1);
    expect(await db.settleVote.count({ where: { proposal: { betId: bet.id } } })).toBe(1);
    const p = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    await castVote(db, { userId: A, proposalId: p.id, vote: "CONFIRM" });
    const s = await expectCleanSettle(bet.id);
    expect(s.transfers).toHaveLength(1);
  });

  it("racing proposals for opposite sides: one proposal, never IOUs both ways (the D5 symptom)", async () => {
    const { bet, m } = await voteBet();
    const out = await Promise.allSettled([
      proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } }),
      proposeSettlement(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } }),
    ]);
    expect(out.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const ps = await db.settleProposal.findMany({ where: { betId: bet.id } });
    expect(ps).toHaveLength(1);
    // The other side confirms what's on the table; a second confirm on anything is refused.
    await castVote(db, { userId: ps[0].proposerId === A ? B : A, proposalId: ps[0].id, vote: "CONFIRM" });
    const s = await expectCleanSettle(bet.id);
    expect(s.transfers).toHaveLength(1);
    expect(s.picks.filter((x) => x.result === "WIN")).toHaveLength(1);
  });

  it("concurrent confirms (double tap and two voters) settle once with one IOU", async () => {
    const bet = await mk({ settleMode: "VOTE" });
    const [m] = await book(bet.id);
    for (const [u, i] of [[A, 0], [B, 1], [C, 1]] as const) await placePick(db, { userId: u, outcomeId: m.outcomes[i].id });
    await proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } });
    const p = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    const out = await Promise.allSettled([
      castVote(db, { userId: A, proposalId: p.id, vote: "CONFIRM" }),
      castVote(db, { userId: A, proposalId: p.id, vote: "CONFIRM" }),
      castVote(db, { userId: C, proposalId: p.id, vote: "CONFIRM" }),
    ]);
    expect(out.some((r) => r.status === "fulfilled" && r.value === "ACCEPTED")).toBe(true);
    for (const r of out) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(BetError);
    const s = await expectCleanSettle(bet.id);
    expect(s.transfers).toHaveLength(2); // A pays B and C once each
    expect(await db.activity.count({ where: { betId: bet.id, type: "SETTLED" } })).toBe(1);
  });

  it("a stale proposal can't settle a bet that was reopened and re-proposed", async () => {
    const { bet, m } = await voteBet();
    await proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } });
    const p1 = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    await castVote(db, { userId: A, proposalId: p1.id, vote: "CONFIRM" });
    await reopenBet(db, { userId: A, betId: bet.id });
    await expect(castVote(db, { userId: A, proposalId: p1.id, vote: "CONFIRM" })).rejects.toThrow("closed");
    await proposeSettlement(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } });
    const p2 = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id, status: "OPEN" } });
    expect(await castVote(db, { userId: B, proposalId: p2.id, vote: "CONFIRM" })).toBe("ACCEPTED");
    const s = await expectCleanSettle(bet.id);
    expect(s.picks.find((x) => x.userId === A)?.result).toBe("WIN");
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: B, toId: A });
  });

  it("a proposal goes stale if a new line went live after it was made", async () => {
    const bet = await mk({ settleMode: "VOTE", lineMode: "OPEN" });
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    await proposeSettlement(db, { userId: B, betId: bet.id, results: { [m.id]: "b" } });
    const p = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id } });
    await proposeLine(db, { userId: A, betId: bet.id, label: "Late line", kind: "prop", line: null, outcomes: [{ label: "Yes", prob: 0.5 }, { label: "No", prob: 0.5 }] });
    await expect(castVote(db, { userId: A, proposalId: p.id, vote: "CONFIRM" })).rejects.toThrow(BetError);
    expect((await state(bet.id)).status).toBe("OPEN");
    expect((await db.settleProposal.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("WITHDRAWN");
  });
});

describe("'You called it' view model", () => {
  const net = (m: Record<string, number>) => (id: string) => m[id] ?? 0;
  it("only winners get it, from their own picks", () => {
    expect(myBetResult("SETTLED", [{ id: "p1", result: "WIN" }], net({ p1: 10 })).won).toBe(true);
    expect(myBetResult("SETTLED", [{ id: "p1", result: "LOSS" }], net({ p1: -10 })).won).toBe(false);
    expect(myBetResult("SETTLED", [{ id: "p1", result: "PUSH" }], net({})).won).toBe(false);
    expect(myBetResult("OPEN", [{ id: "p1", result: "WIN" }], net({ p1: 10 })).won).toBe(false);
    expect(myBetResult("SETTLED", [], net({})).won).toBe(false);
  });
  it("mixed records: called it only when you came out ahead", () => {
    expect(myBetResult("SETTLED", [{ id: "p1", result: "WIN" }, { id: "p2", result: "LOSS" }], net({ p1: 10, p2: -10 })).won).toBe(false);
    expect(myBetResult("SETTLED", [{ id: "p1", result: "WIN" }, { id: "p2", result: "LOSS" }], net({ p1: 15, p2: -10 })).won).toBe(true);
    expect(myBetResult("SETTLED", [{ id: "p1", result: "WIN" }, { id: "p2", result: "LOSS" }], net({ p1: 5, p2: -10 })).won).toBe(false);
    expect(myBetResult("SETTLED", [{ id: "p1", result: "WIN" }, { id: "p2", result: "PUSH" }], net({ p1: 10 })).won).toBe(true);
  });
  it("record and net come from the viewer's picks only", () => {
    const r = myBetResult("SETTLED", [{ id: "p1", result: "WIN" }, { id: "p2", result: "LOSS" }, { id: "p3", result: "PUSH" }], net({ p1: 15, p2: -10 }));
    expect(r).toMatchObject({ net: 5, record: "1W · 1L · 1P" });
  });
  it("on a real settled two-sided bet, exactly one of the two sees it", async () => {
    const bet = await mk();
    const [m] = await book(bet.id);
    await placePick(db, { userId: A, outcomeId: m.outcomes[0].id });
    await placePick(db, { userId: B, outcomeId: m.outcomes[1].id });
    await settleBet(db, { userId: A, betId: bet.id, results: { [m.id]: "a" } });
    const s = await state(bet.id);
    const seen = [A, B].map((u) => {
      const mine = s.picks.filter((p) => p.userId === u);
      return myBetResult(s.status, mine, (id) => mine.find((p) => p.id === id)?.net ?? 0).won;
    });
    expect(seen).toEqual([true, false]);
  });
});
