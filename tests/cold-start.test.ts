import { describe, expect, it } from "vitest";
import { CATALOG, coldStartIdeas, localParts, timeBucket } from "@/lib/cold-start";

const ids = (x: { id: string }[]) => x.map((i) => i.id);
const INSTANT = new Set(["pickup-basketball", "chores", "eating-drinking", "wild", "board-games"]);

describe("cold-start ideas (R13 §2)", () => {
  it("Friday evening, Nov 13 2026, New York: the spec's slate, titles and reasons", () => {
    const s = coldStartIdeas({ now: new Date("2026-11-14T00:30:00Z") }); // Fri 7:30 PM ET
    expect(ids(s)).toEqual(["watch-nfl-game", "pickup-threes-makes-out-of-20", "fc26-clubs-1v1", "eat-burrito-speed", "catan-four-player"]);
    expect(s.map((x) => [x.title, x.reason])).toEqual([
      ["Watch the NFL game", "Friday night window"],
      ["Three-point makes out of 20", "Same-day pickup"],
      ["FC 26 club vs club", "Evening match"],
      ["Burrito finish time", "Done tonight"],
      ["Catan four-player game", "Weekend table"],
    ]);
    expect(s.every((x) => x.prompt.length > 0)).toBe(true);
  });

  it("weekday morning: the spec's slate", () => {
    const s = coldStartIdeas({ now: new Date("2026-11-10T13:00:00Z") }); // Tue 8:00 AM ET
    expect(ids(s)).toEqual(["chores-dishwasher-unloaded-morning", "travel-commute-door-to-door", "fitness-steps-today", "work-meeting-starts-late", "eat-burrito-speed"]);
  });

  it("uses the user's timezone, else America/New_York", () => {
    const at = new Date("2026-11-14T00:30:00Z");
    expect(timeBucket(localParts(at))).toBe("friday_evening");
    expect(timeBucket(localParts(at, "Asia/Tokyo"))).toBe("weekend_morning");
    expect(timeBucket(localParts(at, "Not/AZone"))).toBe("friday_evening");
  });

  it("drops a watch-* template in that league's offseason", () => {
    const july = coldStartIdeas({ now: new Date("2026-07-17T23:00:00Z") });
    expect(ids(july)).not.toContain("watch-nfl-game");
    expect(ids(july)).not.toContain("watch-nba-game");
  });

  it("boosts the invite's category", () => {
    const s = coldStartIdeas({ now: new Date("2026-11-14T00:30:00Z"), inviteCategory: "video_games" });
    expect(s[0].id).toBe("fc26-clubs-1v1");
  });

  it("over a whole week: 3-5 ideas, one per category, at least one instant-action, catalog ids only", () => {
    const known = new Set(CATALOG.map((t) => t.id));
    for (let h = 0; h < 24 * 7; h += 1) {
      const s = coldStartIdeas({ now: new Date(Date.UTC(2026, 10, 9, h)) });
      expect(s.length).toBeGreaterThanOrEqual(3);
      expect(s.length).toBeLessThanOrEqual(5);
      expect(new Set(s.map((x) => x.category)).size).toBe(s.length);
      expect(s.some((x) => INSTANT.has(x.category))).toBe(true);
      expect(s.every((x) => known.has(x.id))).toBe(true);
    }
    expect(coldStartIdeas({ count: 3 })).toHaveLength(3);
  });

  it("forces an instant-action template in when the greedy pass has none", () => {
    const only = CATALOG.filter((t) => ["sports", "video-games", "trivia", "chores"].includes(t.category));
    const s = coldStartIdeas({ now: new Date("2026-11-14T00:30:00Z"), templates: only, count: 3 });
    // greedy would be sports, video-games, trivia (chores weighs 0 on a Friday night)
    expect(s.map((x) => x.category)).toEqual(["sports", "video-games", "chores"]);
  });
});
