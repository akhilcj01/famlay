import { describe, expect, it } from "vitest";
import { headToHeadStreak, rivalStreaks, streakLabel, type StreakPick } from "@/lib/stats";

/** Rival streaks: pure calc over settled picks, same opposite-sides rule as rivalry(). */
let n = 0;
const day = (d: number) => new Date(Date.UTC(2026, 10, d, 12));
/** One market where `me` and `them` took opposite sides; `res` is me's result. */
function game(me: string, them: string, res: "WIN" | "LOSS" | "PUSH" | "PENDING", d: number): StreakPick[] {
  const marketId = `m${++n}`;
  const flip = res === "WIN" ? "LOSS" : res === "LOSS" ? "WIN" : res;
  const at = res === "PENDING" ? null : day(d);
  return [
    { userId: me, marketId, outcomeId: `${marketId}a`, result: res, settledAt: at, createdAt: day(d) },
    { userId: them, marketId, outcomeId: `${marketId}b`, result: flip, settledAt: at, createdAt: day(d) },
  ];
}

describe("rivalStreaks", () => {
  it("win streak: counts consecutive most-recent wins", () => {
    const picks = [...game("me", "tj", "LOSS", 1), ...game("me", "tj", "WIN", 2), ...game("me", "tj", "WIN", 3), ...game("me", "tj", "WIN", 4), ...game("me", "tj", "WIN", 5)];
    expect(rivalStreaks("me", picks)).toEqual([{ opponentId: "tj", kind: "W", count: 4 }]);
    expect(rivalStreaks("tj", picks)).toEqual([{ opponentId: "me", kind: "L", count: 4 }]);
  });

  it("loss streak, ordered by settle time not input order", () => {
    const picks = [...game("me", "aj", "LOSS", 9), ...game("me", "aj", "WIN", 3), ...game("me", "aj", "LOSS", 8)];
    expect(rivalStreaks("me", picks)).toEqual([{ opponentId: "aj", kind: "L", count: 2 }]);
  });

  it("a result the other way breaks the streak; pushes and pending picks are skipped", () => {
    const picks = [
      ...game("me", "tj", "WIN", 1),
      ...game("me", "tj", "WIN", 2),
      ...game("me", "tj", "LOSS", 3), // breaks the 2-game run
      ...game("me", "tj", "WIN", 4),
      ...game("me", "tj", "PUSH", 5), // skipped, doesn't break
      ...game("me", "tj", "WIN", 6),
      ...game("me", "tj", "PENDING", 7), // not settled yet
    ];
    expect(rivalStreaks("me", picks)).toEqual([{ opponentId: "tj", kind: "W", count: 2 }]);
  });

  it("ignores same-side picks and markets I didn't play", () => {
    const same: StreakPick[] = [
      { userId: "me", marketId: "s1", outcomeId: "x", result: "WIN", settledAt: day(1), createdAt: day(1) },
      { userId: "tj", marketId: "s1", outcomeId: "x", result: "WIN", settledAt: day(1), createdAt: day(1) },
    ];
    const notMine = game("aj", "tj", "WIN", 2);
    expect(rivalStreaks("me", [...same, ...notMine])).toEqual([]);
  });

  it("no history, or only pushes: no streak", () => {
    expect(rivalStreaks("me", [])).toEqual([]);
    expect(rivalStreaks("me", game("me", "tj", "PUSH", 1))).toEqual([]);
    expect(headToHeadStreak([])).toBeNull();
  });

  it("handles several opponents, longest first", () => {
    const picks = [...game("me", "tj", "WIN", 1), ...game("me", "aj", "LOSS", 1), ...game("me", "aj", "LOSS", 2), ...game("me", "aj", "LOSS", 3)];
    expect(rivalStreaks("me", picks)).toEqual([
      { opponentId: "aj", kind: "L", count: 3 },
      { opponentId: "tj", kind: "W", count: 1 },
    ]);
  });

  it("labels", () => {
    expect(streakLabel({ kind: "W", count: 4 }, "TJ")).toBe("Won last 4 vs TJ");
    expect(streakLabel({ kind: "L", count: 1 })).toBe("Lost the last one");
  });
});
