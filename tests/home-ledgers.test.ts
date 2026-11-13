import { describe, expect, it } from "vitest";
import { homeLedgers, netLine, ordinal, recordText, rivalBoard, seasonLine, type HLPick, type HLTransfer, type HomeLedgerInput } from "@/lib/home-ledgers";
import { lineHistory } from "@/lib/line-history";
import { headToHeadGames } from "@/lib/stats";

const ME = "me";
const users = [
  { id: ME, username: "Akhil" },
  { id: "tj", username: "TJ" },
  { id: "aj", username: "AJ" },
  { id: "ri", username: "Rishi" },
];
const d = (day: number, h = 12) => new Date(Date.UTC(2026, 10, day, h));

let n = 0;
/** One market where `me` and `them` took opposite sides. `result` is the viewer's. */
function game(them: string, result: "WIN" | "LOSS" | "PUSH" | "PENDING", day: number, opts: Partial<HLPick> = {}): HLPick[] {
  const m = `m${n++}`;
  const theirs = result === "WIN" ? "LOSS" : result === "LOSS" ? "WIN" : result;
  const settledAt = result === "PENDING" ? null : d(day, 20);
  const base = { betId: `b-${m}`, marketId: m, net: 0, stakeType: "POINTS", groupId: null, createdAt: d(day), settledAt, ...opts };
  return [
    { ...base, userId: ME, outcomeId: `${m}-a`, result, net: opts.net ?? 0 },
    { ...base, userId: them, outcomeId: `${m}-b`, result: theirs, net: -(opts.net ?? 0) },
  ];
}
const xfer = (fromId: string, toId: string, amount: number, stakeType: string, day: number, paid = false): HLTransfer => ({
  fromId,
  toId,
  amount,
  stakeType,
  createdAt: d(day),
  paidAt: paid ? d(day, 22) : null,
});
const input = (p: Partial<HomeLedgerInput>): HomeLedgerInput => ({ viewerId: ME, users, picks: [], transfers: [], groups: [], ...p });

describe("homeLedgers", () => {
  it("returns no rows for empty input", () => {
    expect(homeLedgers(input({}))).toEqual([]);
  });

  it("builds a friend row: record, streak, share, open count", () => {
    const picks = [...game("tj", "WIN", 1), ...game("tj", "LOSS", 2), ...game("tj", "WIN", 3), ...game("tj", "WIN", 4), ...game("tj", "PENDING", 5)];
    const [row] = homeLedgers(input({ picks }));
    expect(row.kind).toBe("friend");
    expect(row.title).toBe("vs TJ");
    expect(row.href).toBe("/rivals/tj");
    expect(row.record).toEqual({ wins: 3, losses: 1, pushes: 0 });
    expect(row.recordText).toBe("3-1");
    expect(row.streak).toEqual({ kind: "W", count: 2 });
    expect(row.share).toBe(0.75);
    expect(row.open).toBe(1);
    expect(row.tone).toBe("up");
    expect(row.standing).toBe("You lead");
  });

  it("counts pushes as ties: W-L-T, and they don't break a streak", () => {
    const picks = [...game("tj", "LOSS", 1), ...game("tj", "LOSS", 2), ...game("tj", "PUSH", 3)];
    const [row] = homeLedgers(input({ picks }));
    expect(row.recordText).toBe("0-2-1");
    expect(row.streak).toEqual({ kind: "L", count: 2 });
    expect(row.standing).toBe("TJ leads");
    expect(row.tone).toBe("down");
  });

  it("ignores same-side picks (not a head-to-head game)", () => {
    const picks: HLPick[] = [
      { userId: ME, betId: "b", marketId: "m", outcomeId: "x", result: "WIN", net: 10, createdAt: d(1), settledAt: d(1), stakeType: "POINTS", groupId: null },
      { userId: "tj", betId: "b", marketId: "m", outcomeId: "x", result: "WIN", net: 10, createdAt: d(1), settledAt: d(1), stakeType: "POINTS", groupId: null },
    ];
    expect(homeLedgers(input({ picks }))).toEqual([]);
  });

  it("nets per stake type from transfers, paid or not, Bragging first", () => {
    const transfers = [xfer("tj", ME, 40, "POINTS", 1), xfer("tj", ME, 19.36, "MONEY", 2, true), xfer(ME, "tj", 1, "MEALS", 3, true), xfer("tj", ME, 41, "CENTS", 3, true)];
    const [row] = homeLedgers(input({ transfers }));
    expect(row.nets.map((x) => x.text)).toEqual(["+40 pts", "+$19.36", "−1 meal", "+41¢"]);
    expect(row.nets.map((x) => x.tone)).toEqual(["up", "up", "down", "up"]);
    // all paid IOUs: nothing open, POINTS never count as an IOU
    expect(row.owed).toBeNull();
  });

  it("shows meals in whole units and drops a meal net that rounds to zero", () => {
    expect(netLine("MEALS", 1.6)?.text).toBe("+2 meals");
    expect(netLine("MEALS", -0.4)).toBeNull();
    expect(netLine("MONEY", -4.05)?.text).toBe("−$4.05");
    expect(netLine("POINTS", 0)).toBeNull();
  });

  it("floats rows with open IOUs to the top, then sorts by recent activity", () => {
    const picks = [...game("aj", "WIN", 10), ...game("ri", "WIN", 8)];
    const transfers = [xfer(ME, "tj", 2.22, "MONEY", 1), xfer("tj", ME, 5, "MONEY", 1)];
    const rows = homeLedgers(input({ picks, transfers }));
    expect(rows.map((r) => r.name)).toEqual(["TJ", "AJ", "Rishi"]);
    expect(rows[0].owed).toEqual({
      count: 2,
      theyOwe: [expect.objectContaining({ text: "$5" })],
      youOwe: [expect.objectContaining({ text: "$2.22" })],
    });
  });

  it("sorts by most recent activity when nobody owes anything", () => {
    const picks = [...game("tj", "WIN", 2), ...game("aj", "LOSS", 9), ...game("ri", "WIN", 5)];
    expect(homeLedgers(input({ picks })).map((r) => r.name)).toEqual(["AJ", "Rishi", "TJ"]);
  });

  it("privacy: transfers between two other people never reach the viewer", () => {
    const picks = game("tj", "WIN", 1);
    const transfers = [xfer("aj", "ri", 50, "MONEY", 2), xfer("tj", "aj", 5, "MONEY", 2)];
    const rows = homeLedgers(input({ picks, transfers }));
    expect(rows.map((r) => r.name)).toEqual(["TJ"]);
    expect(rows[0].nets).toEqual([]);
    expect(rows[0].owed).toBeNull();
  });

  it("builds a group row: record, place, own net only, open bets", () => {
    const g = "g1";
    const opt = { groupId: g, stakeType: "MONEY" };
    const picks = [
      ...game("tj", "WIN", 1, { ...opt, net: 10 }),
      ...game("aj", "WIN", 2, { ...opt, net: 5 }),
      ...game("tj", "LOSS", 3, { ...opt, net: -4 }),
    ];
    const rows = homeLedgers(input({ picks, groups: [{ id: g, name: "Sunday Run Club", members: users, openBets: 2, lastActivityAt: d(1) }] }));
    const row = rows.find((r) => r.kind === "group")!;
    expect(row.recordText).toBe("2-1");
    expect(row.place).toBe(1);
    expect(row.standing).toBe("1st of 4");
    expect(row.open).toBe(2);
    // the viewer's own +10 +5 −4, never another member's numbers
    expect(row.nets.map((x) => x.text)).toEqual(["+$11"]);
    expect(row.owed).toBeNull();
    expect(row.href).toBe("/groups/g1");
  });

  it("a group with nothing decided has no place yet", () => {
    const [row] = homeLedgers(input({ groups: [{ id: "g", name: "New crew", members: users.slice(0, 2), openBets: 0, lastActivityAt: d(1) }] }));
    expect(row.place).toBeNull();
    expect(row.standing).toBe("2 members");
    expect(row.share).toBeNull();
    expect(row.recordText).toBe("0-0");
  });
});

describe("rivalBoard", () => {
  it("ranks friends by your record vs them, skipping undecided rivalries", () => {
    const picks = [...game("tj", "WIN", 1), ...game("tj", "LOSS", 2), ...game("aj", "WIN", 3), ...game("ri", "PENDING", 4)];
    const board = rivalBoard(homeLedgers(input({ picks })));
    expect(board.map((r) => [r.name, r.recordText, r.pct])).toEqual([
      ["AJ", "1-0", 100],
      ["TJ", "1-1", 50],
    ]);
  });
});

describe("seasonLine and helpers", () => {
  it("formats the season strip", () => {
    const s = seasonLine({ wins: 7, losses: 3, pushes: 0, streak: { type: "W", count: 3 }, net: { MEALS: -2, POINTS: 40 } });
    expect(s.record).toBe("7-3");
    expect(s.streak).toBe("W-3");
    expect(s.nets.map((x) => x.text)).toEqual(["+40 pts", "−2 meals"]);
    expect(seasonLine({ wins: 1, losses: 0, pushes: 0, streak: { type: "W", count: 1 }, net: {} }).streak).toBeNull();
  });
  it("record and ordinals", () => {
    expect(recordText({ wins: 6, losses: 1, pushes: 1 })).toBe("6-1-1");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
  });
});

describe("headToHeadGames", () => {
  it("one game per (market, opponent), first pick counts, pending has a null result", () => {
    const base = { betId: "b", marketId: "m", createdAt: d(1), settledAt: null };
    const games = headToHeadGames(ME, [
      { ...base, userId: ME, outcomeId: "a", result: "PENDING" },
      { ...base, userId: "tj", outcomeId: "b", result: "PENDING" },
      { ...base, userId: "tj", outcomeId: "a", result: "PENDING", createdAt: d(2) },
      { ...base, userId: "aj", outcomeId: "a", result: "PENDING" },
    ]);
    expect(games).toEqual([{ opponentId: "tj", betId: "b", marketId: "m", result: null, at: d(1) }]);
  });
});

describe("lineHistory", () => {
  const outcomes = [
    { id: "aj", label: "AJ", odds: -160, prob: 0.62 },
    { id: "ak", label: "Akhil", odds: 160, prob: 0.38 },
  ];
  it("opening vs now and moves newest first, naming the pick that moved it", () => {
    const ticks = [
      { outcomeId: "aj", odds: -150, prob: 0.6, at: d(1, 9) },
      { outcomeId: "ak", odds: 150, prob: 0.4, at: d(1, 9) },
      { outcomeId: "aj", odds: -160, prob: 0.62, at: d(1, 10) },
      { outcomeId: "ak", odds: 160, prob: 0.38, at: d(1, 10) },
    ];
    const h = lineHistory(outcomes, ticks, [{ outcomeId: "aj", username: "TJ", at: d(1, 10) }]);
    expect(h.sides).toEqual([
      { id: "aj", label: "AJ", open: "−150", now: "−160", moved: true },
      { id: "ak", label: "Akhil", open: "+150", now: "+160", moved: true },
    ]);
    expect(h.moves).toHaveLength(2);
    expect(h.moves.map((m) => [m.side, m.from, m.to, m.dir, m.points, m.cause])).toEqual([
      ["AJ", "−150", "−160", "up", 2, "TJ took AJ"],
      ["Akhil", "+150", "+160", "down", 2, "TJ took AJ"],
    ]);
  });
  it("no ticks after the opener means no moves, and the opener is the current price", () => {
    const h = lineHistory(outcomes, []);
    expect(h.moves).toEqual([]);
    expect(h.sides.every((s) => !s.moved && s.open === s.now)).toBe(true);
  });
});
