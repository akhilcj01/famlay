import { describe, expect, it } from "vitest";
import { BADGES, EMPTY_FACTS, evaluateBadges, type BadgeFacts } from "@/lib/badges";

const f = (p: Partial<BadgeFacts>): BadgeFacts => ({ ...EMPTY_FACTS, ...p });

describe("badges", () => {
  it("has unique ids and covers the spec", () => {
    const ids = BADGES.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ["first_pick", "streak_3", "streak_5", "streak_10", "underdog", "rivalry_king", "group_champ", "settle_saint", "night_owl", "creator_10"])
      expect(ids).toContain(id);
  });

  it("a brand-new user has nothing", () => {
    expect(evaluateBadges(EMPTY_FACTS)).toEqual([]);
  });

  it("first call and first bet", () => {
    expect(evaluateBadges(f({ picks: 1 }))).toEqual(["first_pick"]);
    expect(evaluateBadges(f({ betsCreated: 1 }))).toEqual(["first_bet"]);
  });

  it("hot streak tiers stack", () => {
    expect(evaluateBadges(f({ bestStreak: 2 }))).not.toContain("streak_3");
    expect(evaluateBadges(f({ bestStreak: 5 }))).toEqual(expect.arrayContaining(["streak_3", "streak_5"]));
    expect(evaluateBadges(f({ bestStreak: 5 }))).not.toContain("streak_10");
    expect(evaluateBadges(f({ bestStreak: 10 }))).toContain("streak_10");
  });

  it("underdog needs +300 or longer", () => {
    expect(evaluateBadges(f({ longestWinOdds: 299 }))).not.toContain("underdog");
    expect(evaluateBadges(f({ longestWinOdds: 300 }))).toContain("underdog");
    expect(evaluateBadges(f({ longestWinOdds: -500 }))).not.toContain("underdog");
  });

  it("sharp needs volume and a 60% hit rate", () => {
    expect(evaluateBadges(f({ wins: 9, decided: 10 }))).not.toContain("sharp");
    expect(evaluateBadges(f({ wins: 12, decided: 20 }))).toContain("sharp");
    expect(evaluateBadges(f({ wins: 11, decided: 20 }))).not.toContain("sharp");
  });

  it("social, settle-up, night owl, rivalry, group champ, creator milestones", () => {
    const got = evaluateBadges(
      f({ opponents: 5, debtsPaid: 5, nightOwlPicks: 1, rivalryBest: 5, groupChamp: true, betsCreated: 25, linesAdded: 1, multiWayWins: 1, categories: 4, groupsCreated: 1 }),
    );
    expect(got).toEqual(
      expect.arrayContaining(["social", "settle_saint", "night_owl", "rivalry_king", "group_champ", "first_bet", "creator_10", "creator_25", "line_maker", "oracle", "explorer", "founder"]),
    );
  });

  it("progress never exceeds the target", () => {
    const big = f({ picks: 99, betsCreated: 99, bestStreak: 99, debtsPaid: 99, opponents: 99, rivalryBest: 99 });
    for (const b of BADGES) {
      const [cur, target] = b.progress(big);
      expect(cur).toBeLessThanOrEqual(target);
    }
  });
});
