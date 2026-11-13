import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BetError, STAKE_SWITCH_LOCKED, canSwitchStakeToPoints, createBet, placePick, switchStakeToPoints } from "@/lib/bets";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { STAKES, stakeTerms } from "@/lib/stakes";

/**
 * Creator-only "Switch to points" on a posted bet (§4.3 slip row): allowed only while nobody but the
 * creator has picked. Runs against the throwaway SQLite DB (tests/global-setup.ts).
 */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
let A: string, B: string;

const input: AnyInput = { template: "ANY", prompt: "test", participants: ["A", "B"], category: "eating" };
// A lopsided line, so whole meals can't match the odds (the slip suggests points).
const lopsided = () => [
  buildMarket("ml", "moneyline", "Winner", [
    { key: "a", label: "A", prob: 0.78 },
    { key: "b", label: "B", prob: 0.22 },
  ], 0),
];
const mk = (creatorId: string) => createBet(db, { creatorId, title: "Burrito race", input, markets: lopsided(), why: [], stakeType: "MEALS", stakeAmount: 1 });
const outcomes = (betId: string) => db.outcome.findMany({ where: { market: { betId } }, orderBy: { sort: "asc" } });

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: n, usernameKey: n.toLowerCase(), emoji: "😎", email: `${n}@x.test` } });
  [A, B] = (await Promise.all([u("sw_creator"), u("sw_friend")])).map((x) => x.id);
});
afterAll(() => db.$disconnect());

describe("switchStakeToPoints", () => {
  it("lets the creator switch before anyone picks, and writes a feed row", async () => {
    const bet = await mk(A);
    expect(canSwitchStakeToPoints(bet, A, [])).toBe(true);
    const r = await switchStakeToPoints(db, { betId: bet.id, userId: A });
    expect(r).toEqual({ stakeType: "POINTS", stakeAmount: STAKES.POINTS.defaultAmount });
    const after = await db.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(after.stakeType).toBe("POINTS");
    expect(after.stakeAmount).toBe(STAKES.POINTS.defaultAmount);
    const feed = await db.activity.findMany({ where: { betId: bet.id, type: "STAKE_SWITCHED" } });
    expect(feed).toHaveLength(1);
    expect(feed[0].userId).toBe(A);
    expect(feed[0].text).toBe("switched the stake to points");
    // Second switch: already points.
    await expect(switchStakeToPoints(db, { betId: bet.id, userId: A })).rejects.toThrow(BetError);
  });

  it("re-stakes the creator's own pick at its locked odds", async () => {
    const bet = await mk(A);
    const [a] = await outcomes(bet.id);
    const mine = await placePick(db, { userId: A, outcomeId: a.id });
    expect(mine.stake).toBe(stakeTerms(1, mine.odds, "MEALS").risk);
    expect(canSwitchStakeToPoints(bet, A, [A])).toBe(true);
    await switchStakeToPoints(db, { betId: bet.id, userId: A });
    const pick = await db.pick.findUniqueOrThrow({ where: { id: mine.id } });
    expect(pick.odds).toBe(mine.odds);
    expect(pick.stake).toBe(stakeTerms(STAKES.POINTS.defaultAmount, mine.odds, "POINTS").risk);
  });

  it("rejects a non-creator", async () => {
    const bet = await mk(A);
    expect(canSwitchStakeToPoints(bet, B, [])).toBe(false);
    await expect(switchStakeToPoints(db, { betId: bet.id, userId: B })).rejects.toThrow("Only the creator can change the stake");
    expect((await db.bet.findUniqueOrThrow({ where: { id: bet.id } })).stakeType).toBe("MEALS");
    expect(await db.activity.count({ where: { betId: bet.id, type: "STAKE_SWITCHED" } })).toBe(0);
  });

  it("rejects once a friend has picked, with friendly copy, and changes nothing", async () => {
    const bet = await mk(A);
    const [, b] = await outcomes(bet.id);
    const theirs = await placePick(db, { userId: B, outcomeId: b.id });
    expect(canSwitchStakeToPoints(bet, A, [B])).toBe(false);
    await expect(switchStakeToPoints(db, { betId: bet.id, userId: A })).rejects.toThrow(STAKE_SWITCH_LOCKED);
    const after = await db.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(after.stakeType).toBe("MEALS");
    expect(after.stakeAmount).toBe(1);
    expect((await db.pick.findUniqueOrThrow({ where: { id: theirs.id } })).stake).toBe(theirs.stake);
    expect(await db.activity.count({ where: { betId: bet.id, type: "STAKE_SWITCHED" } })).toBe(0);
  });

  it("rejects on a closed bet", async () => {
    const bet = await mk(A);
    await db.bet.update({ where: { id: bet.id }, data: { status: "VOID" } });
    expect(canSwitchStakeToPoints({ ...bet, status: "VOID" }, A, [])).toBe(false);
    await expect(switchStakeToPoints(db, { betId: bet.id, userId: A })).rejects.toThrow("This bet is closed");
  });

  it("a friend picking after the switch locks in on points", async () => {
    const bet = await mk(A);
    await switchStakeToPoints(db, { betId: bet.id, userId: A });
    const [, b] = await outcomes(bet.id);
    const theirs = await placePick(db, { userId: B, outcomeId: b.id });
    expect(theirs.stake).toBe(stakeTerms(STAKES.POINTS.defaultAmount, theirs.odds, "POINTS").risk);
  });
});
