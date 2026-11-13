import { describe, expect, it } from "vitest";
import { userSlides, groupSlides } from "@/lib/wrapped-slides";
import { computeGroupWrapped, computeWrapped, periodStart, type Person, type WrappedPick } from "@/lib/wrapped";

const AJ: Person = { id: "aj", username: "AJ", emoji: "🔥" };
const TJ: Person = { id: "tj", username: "TJ", emoji: "🐐" };
const ME: Person = { id: "me", username: "Akhil", emoji: "🦈" };
let n = 0;
const pick = (p: Partial<WrappedPick>): WrappedPick => ({
  userId: "me",
  betId: `b${n}`,
  slug: `s${n++}`,
  title: "Bet",
  category: "sports",
  stakeType: "MONEY",
  stake: 10,
  odds: 100,
  result: "WIN",
  net: 10,
  createdAt: new Date(2026, 0, n),
  settledAt: new Date(2026, 0, n),
  opponents: [],
  ...p,
});

describe("Wrapped stats", () => {
  const picks = [
    pick({ result: "WIN", net: 10, opponents: [AJ] }),
    pick({ result: "WIN", net: 30, odds: 300, title: "Long shot", opponents: [AJ] }),
    pick({ result: "LOSS", net: -10, opponents: [TJ], category: "eating" }),
    pick({ result: "LOSS", net: -10, opponents: [TJ], category: "eating" }),
    pick({ result: "WIN", net: 2, stakeType: "MEALS", stake: 1, odds: 100, title: "Burrito", opponents: [TJ], category: "eating" }),
    pick({ result: "LOSS", net: -10, opponents: [TJ], category: "eating" }),
    pick({ result: "PUSH", net: 0, category: "eating" }),
    pick({ result: "PENDING", net: 0 }),
  ];
  const s = computeWrapped(picks, [{ badge: "streak_3" }, { badge: "nope" }]);

  it("counts the record", () => {
    expect(s.picks).toBe(8);
    expect(s.wins).toBe(3);
    expect(s.losses).toBe(3);
    expect(s.pushes).toBe(1);
    expect(s.winPct).toBeCloseTo(0.5);
    expect(s.net.MONEY).toBeCloseTo(10);
    expect(s.net.MEALS).toBeCloseTo(2);
  });

  it("biggest win is measured in units so stake types compare", () => {
    // 30/10 = 3u beats 2/1 = 2u and 10/10 = 1u
    expect(s.biggestWin?.title).toBe("Long shot");
    expect(s.longestShot?.odds).toBe(300);
  });

  it("finds the nemesis and the favorite victim", () => {
    expect(s.nemesis).toMatchObject({ username: "TJ", wins: 1, losses: 3 });
    expect(s.favoriteVictim).toMatchObject({ username: "AJ", wins: 2, losses: 0 });
  });

  it("favorite category, streak and known badges only", () => {
    expect(s.favoriteCategory).toMatchObject({ category: "eating", count: 5 });
    expect(s.bestStreak).toBe(2);
    expect(s.badges.map((b) => b.id)).toEqual(["streak_3"]);
  });

  it("empty period is safe", () => {
    const e = computeWrapped([]);
    expect(e).toMatchObject({ picks: 0, wins: 0, winPct: 0, biggestWin: null, nemesis: null, favoriteCategory: null });
    const slides = userSlides(e, "Akhil", "This week");
    expect(slides[0].id).toBe("intro");
    expect(slides.at(-1)?.id).toBe("outro");
  });

  it("slides skip what didn't happen and include highlights", () => {
    const ids = userSlides(s, "Akhil", "All time").map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(["intro", "record", "biggest", "nemesis", "category", "streak", "badges", "outro"]));
  });

  it("periods", () => {
    const now = new Date(2026, 10, 13);
    expect(periodStart("all", now)).toBeNull();
    expect(periodStart("year", now)?.getMonth()).toBe(0);
    expect(now.getTime() - periodStart("week", now)!.getTime()).toBe(7 * 86400_000);
  });
});

describe("Group Wrapped", () => {
  it("champ, most active, upset, rivalry", () => {
    const people = new Map([ME, AJ, TJ].map((p) => [p.id, p]));
    const ps = [
      pick({ userId: "me", betId: "x1", result: "WIN", opponents: [AJ] }),
      pick({ userId: "aj", betId: "x1", result: "LOSS", opponents: [ME] }),
      pick({ userId: "me", betId: "x2", result: "WIN", opponents: [AJ] }),
      pick({ userId: "aj", betId: "x2", result: "LOSS", opponents: [ME] }),
      pick({ userId: "tj", betId: "x3", result: "WIN", odds: 450, title: "Upset", opponents: [] }),
      pick({ userId: "aj", betId: "x4", result: "PENDING" }),
    ];
    const g = computeGroupWrapped(ps, people);
    expect(g.bets).toBe(4);
    expect(g.topWinner?.username).toBe("Akhil");
    expect(g.mostActive?.username).toBe("AJ");
    expect(g.biggestUpset).toMatchObject({ title: "Upset", odds: 450 });
    expect(g.hottestRivalry?.games).toBe(2);
    expect(groupSlides(g, { name: "Run Club", emoji: "🏀" }, "All time").map((s) => s.id)).toContain("champ");
  });
});
