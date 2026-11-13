import { describe, expect, it } from "vitest";
import { buildTasteProfile, suggestBets, type TasteEvent } from "@/lib/personalize";

const now = new Date(2026, 10, 13, 12); // a Friday
const ev = (p: Partial<TasteEvent>): TasteEvent => ({ kind: "picked", category: "sports", stakeType: "MONEY", hour: 20, friends: [], at: now, ...p });

describe("personalization", () => {
  const events = [
    ev({ category: "eating", friends: ["TJ"], stakeType: "MEALS" }),
    ev({ category: "eating", friends: ["TJ"], stakeType: "MEALS", kind: "created" }),
    ev({ category: "eating", friends: ["AJ"], stakeType: "MEALS" }),
    ev({ category: "video_games", friends: ["AJ"], at: new Date(now.getTime() - 120 * 86400_000) }),
  ];
  const profile = buildTasteProfile(events, now);

  it("ranks categories, friends and stakes with recency weighting", () => {
    expect(profile.categories[0].category).toBe("eating");
    expect(profile.friends[0].username).toBe("TJ");
    expect(profile.stakeType).toBe("MEALS");
    expect(profile.peakHour).toBe(20);
    expect(profile.events).toBe(4);
  });

  it("suggests a rematch first, then favorite categories with real friends", () => {
    const s = suggestBets(profile, { me: "Akhil", friends: ["TJ", "AJ"], lastLoss: { opponent: "TJ", title: "Burrito race", category: "eating" }, now });
    expect(s[0].id).toBe("rematch");
    expect(s[0].prompt).toContain("TJ");
    expect(s.some((x) => x.category === "eating" && x.id.startsWith("fav"))).toBe(true);
    expect(s.length).toBeLessThanOrEqual(4);
    expect(new Set(s.map((x) => x.prompt)).size).toBe(s.length);
    for (const x of s) expect(x.prompt).not.toMatch(/\{(me|a|b|c)\}/);
  });

  it("brand-new users still get varied ideas", () => {
    const s = suggestBets(buildTasteProfile([], now), { me: "Sam", friends: [], now });
    expect(s.length).toBe(4);
    expect(new Set(s.map((x) => x.category)).size).toBeGreaterThan(1);
  });

  it("is stable within a day", () => {
    const a = suggestBets(profile, { me: "Akhil", friends: ["TJ", "AJ"], now });
    const b = suggestBets(profile, { me: "Akhil", friends: ["TJ", "AJ"], now: new Date(now.getTime() + 3600_000) });
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
  });
});
