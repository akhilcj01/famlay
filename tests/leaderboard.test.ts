import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBet, placePick, settleBet } from "@/lib/bets";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { compareStandings, groupLeaderboard, pointsOf, type StandingStats } from "@/lib/stats";

/** Group leaderboards: record, then win rate, then bragging-rights points; never an amount. */
const row = (username: string, wins: number, losses: number, points = 0, id = username): StandingStats => ({
  user: { id, username },
  wins,
  losses,
  winPct: wins + losses ? wins / (wins + losses) : 0,
  points,
});
const order = (rows: StandingStats[]) => [...rows].sort(compareStandings).map((r) => r.user.username);

describe("compareStandings", () => {
  it("record (wins minus losses) first", () => {
    // 5-1 (+4), then 3-0 (+3), then 6-4 (+2): more wins alone doesn't lead.
    expect(order([row("a", 6, 4), row("b", 3, 0), row("c", 5, 1)])).toEqual(["c", "b", "a"]);
  });

  it("then win rate on the same record", () => {
    // Both +2: 2-0 (100%) over 7-5 (58%).
    expect(order([row("a", 7, 5), row("b", 2, 0)])).toEqual(["b", "a"]);
  });

  it("then bragging-rights points on the same record and rate", () => {
    expect(order([row("a", 3, 1, 50), row("b", 3, 1, 250), row("c", 3, 1, -40)])).toEqual(["b", "a", "c"]);
  });

  it("then a deterministic tie-break: more wins, username (case-insensitive), id", () => {
    // Even records at 50%: 3-3 over 1-1 (more wins), then names, then ids.
    expect(order([row("x", 1, 1), row("y", 3, 3)])).toEqual(["y", "x"]);
    expect(order([row("Zed", 0, 0), row("amy", 0, 0), row("Bob", 0, 0)])).toEqual(["amy", "Bob", "Zed"]);
    expect(order([row("sam", 1, 1, 0, "id2"), row("Sam", 1, 1, 0, "id1")])).toEqual(["Sam", "sam"]);
    // Input order never matters.
    const xs = [row("c", 2, 1, 10), row("a", 2, 1, 10), row("b", 4, 3, 10), row("d", 2, 1, 10, "d0")];
    expect(order(xs)).toEqual(order([...xs].reverse()));
  });

  it("points count only settled POINTS picks, never money or meals", () => {
    expect(
      pointsOf([
        { result: "WIN", net: 100, stakeType: "POINTS" },
        { result: "LOSS", net: -40, stakeType: "POINTS" },
        { result: "PENDING", net: 0, stakeType: "POINTS" },
        { result: "WIN", net: 37.13, stakeType: "MONEY" },
        { result: "WIN", net: 2, stakeType: "MEALS" },
      ]),
    ).toBe(60);
  });
});

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `lb${Date.now().toString(36)}`;
const input: AnyInput = { template: "ANY", prompt: "leaderboard", participants: ["A", "B"], category: "sports" };
const market = () => buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "A", prob: 0.5 }, { key: "b", label: "B", prob: 0.5 }], 0);
let groupId: string;
const ids: Record<string, string> = {};

beforeAll(async () => {
  for (const n of ["ann", "ben", "cat"]) {
    const name = `${tag}${n}`;
    ids[n] = (await db.user.create({ data: { username: name, usernameKey: name, emoji: "x", email: `${name}@lb.test` } })).id;
  }
  groupId = (await db.group.create({ data: { name: "LB", inviteCode: `${tag}inv`, members: { create: Object.values(ids).map((userId) => ({ userId })) } } })).id;
  // ann beats ben for money (big net), cat beats ben twice for points: cat 2-0, ann 1-0, ben 0-3.
  const bet = async (stakeType: "MONEY" | "POINTS", stakeAmount: number, winner: string, loser: string) => {
    const b = await createBet(db, { creatorId: ids[winner], title: "A vs B", input, groupId, markets: [market()], why: [], stakeType, stakeAmount });
    await placePick(db, { userId: ids[winner], outcomeId: b.markets[0].outcomes[0].id });
    await placePick(db, { userId: ids[loser], outcomeId: b.markets[0].outcomes[1].id });
    await settleBet(db, { userId: ids[winner], betId: b.id, results: { [b.markets[0].id]: "a" } });
  };
  await bet("MONEY", 500, "ann", "ben");
  await bet("POINTS", 100, "cat", "ben");
  await bet("POINTS", 100, "cat", "ben");
});
afterAll(() => db.$disconnect());

describe("groupLeaderboard", () => {
  it("ranks by record, and its rows carry no amounts of any kind", async () => {
    const board = await groupLeaderboard(db, groupId);
    expect(board.map((r) => r.user.id)).toEqual([ids.cat, ids.ann, ids.ben]);
    expect(board.map((r) => `${r.wins}-${r.losses}`)).toEqual(["2-0", "1-0", "0-3"]);
    expect(board[0].points).toBeGreaterThan(0);
    expect(board[1].points).toBe(0); // money winnings are not points
    const json = JSON.stringify(board);
    expect(json).not.toMatch(/"(net|stake|stakeAmount|amount|netByStake|money)"/);
    expect(json).not.toContain("$");
    expect(json).not.toContain("@lb.test"); // only id, username, emoji of each user
    for (const r of board) expect(Object.keys(r.user).sort()).toEqual(["emoji", "id", "username"]);
  });
});
