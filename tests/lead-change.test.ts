import { describe, expect, it } from "vitest";
import { type H2HResult, isCelebration, isFresh, leadChange, leadMomentCopy, pickHomeEvent, quietLine } from "@/lib/lead-change";

const T0 = new Date("2026-11-01T12:00:00Z").getTime();
const at = (h: number) => new Date(T0 + h * 3_600_000);
/** "WLWP" -> one game per letter, an hour apart. */
const seq = (s: string, from = 0): H2HResult[] => [...s].map((c, i) => ({ betId: `b${from + i}`, result: c as "W" | "L" | "P", settledAt: at(from + i), title: `Bet ${from + i}` }));
const ev = (games: H2HResult[]) => leadChange({ friendId: "dev", friendName: "Dev", games });

describe("leadChange", () => {
  it("no games, no event", () => {
    expect(ev([])).toBeNull();
  });

  it("flip from behind: 5-6 -> 7-6 in one batch is took_lead", () => {
    const g = [...seq("WWWWWLLLLLL"), { betId: "x1", result: "W" as const, settledAt: at(20) }, { betId: "x2", result: "W" as const, settledAt: at(20) }];
    const e = ev(g)!;
    expect(e.kind).toBe("took_lead");
    expect(e.recordBefore).toEqual({ w: 5, l: 6, t: 0 });
    expect(e.recordAfter).toEqual({ w: 7, l: 6, t: 0 });
  });

  it("flip from tied: 6-6 -> 7-6 is took_lead, with a stable id and copy", () => {
    const e = ev(seq("WLWLWLWLWLWLW"))!;
    expect(e.kind).toBe("took_lead");
    expect(e.id).toBe("dev:b12:took_lead");
    expect(e.recordBefore).toEqual({ w: 6, l: 6, t: 0 });
    expect(e.recordAfter).toEqual({ w: 7, l: 6, t: 0 });
    expect(e.settledAt).toEqual(at(12));
    expect(e.friendName).toBe("Dev");
    expect(leadMomentCopy(e)).toEqual({ headline: "You took the lead over Dev", subline: "Was 6–6. The series flipped on Bet 12." });
    expect(isCelebration(e.kind)).toBe(true);
  });

  it("first-ever win (0-0 -> 1-0) is taking the lead, phrased as being up", () => {
    const e = ev(seq("W"))!;
    expect(e.kind).toBe("took_lead");
    expect(leadMomentCopy(e).headline).toBe("You're up on Dev, 1–0");
  });

  it("behind -> level is tied (celebrated, quietly)", () => {
    const e = ev(seq("LLW" + "W"))!;
    expect(e.kind).toBe("tied");
    expect(e.recordAfter).toEqual({ w: 2, l: 2, t: 0 });
    expect(leadMomentCopy(e).headline).toBe("You're level with Dev, 2–2");
    expect(isCelebration("tied")).toBe(true);
  });

  it("losing side: tied -> behind is lost_lead, with a quiet line leader-first", () => {
    const e = ev(seq("WLWLWLWLWLWLL"))!;
    expect(e.kind).toBe("lost_lead");
    expect(isCelebration(e.kind)).toBe(false);
    expect(quietLine(e)).toBe("Dev took the lead, 7–6");
  });

  it("losing side of a first result reads 'is up'", () => {
    expect(quietLine(ev(seq("L"))!)).toBe("Dev is up 1–0");
  });

  it("ahead -> level is caught (quiet, not celebrated)", () => {
    const e = ev(seq("WL" + "WL" + "W" + "L"))!;
    expect(e.kind).toBe("caught");
    expect(quietLine(e)).toBe("Dev drew level, 3–3");
    expect(isCelebration(e.kind)).toBe(false);
  });

  it("pushes neither change the lead nor break a streak", () => {
    // A push as the latest settlement: the lead is unchanged, so no event.
    expect(ev(seq("WLWP"))).toBeNull();
    // W W P W: the third W still makes a 3-streak (the push is skipped), and pushes count as T.
    const e = ev(seq("LWWPW"))!;
    expect(e.kind).toBe("streak_milestone");
    expect(e.milestone).toBe(3);
    expect(e.streak).toEqual({ kind: "W", count: 3 });
    expect(e.recordAfter).toEqual({ w: 3, l: 1, t: 1 });
  });

  it("a push between behind and level doesn't count as tying", () => {
    expect(ev(seq("LWLP"))).toBeNull();
  });

  it("streak milestones at 3, 5 and 10 when the lead doesn't change hands", () => {
    const three = ev(seq("LLLLWWW"))!; // still behind 3-4: no lead change, but W-3
    expect(three.kind).toBe("streak_milestone");
    expect(three.milestone).toBe(3);
    expect(leadMomentCopy(three).headline).toBe("Three straight vs Dev");
    expect(ev(seq("WWWW"))).toBeNull(); // W-4 is not a milestone
    expect(ev(seq("WWWWW"))!.milestone).toBe(5);
    expect(ev(seq("WWWWWWWWWW"))!.milestone).toBe(10);
    expect(ev(seq("WWWWWWWWWWW"))).toBeNull();
  });

  it("took_lead beats a milestone, which still rides on the event", () => {
    // Level beats a milestone too: 2-3 -> 3-3 on the third straight W is "tied".
    expect(ev(seq("LLLWWW"))!.kind).toBe("tied");
    const f = ev(seq("LLWWW"))!; // 2-2 -> 3-2 on the third straight W
    expect(f.kind).toBe("took_lead");
    expect(f.milestone).toBe(3);
    expect(f.streak).toEqual({ kind: "W", count: 3 });
  });

  it("no event when the last settlement didn't change the lead", () => {
    expect(ev(seq("WWLW"))).toBeNull(); // 2-1 -> 3-1
    expect(ev(seq("LLWL"))).toBeNull(); // 1-2 -> 1-3
    expect(ev(seq("WWLLWW" + "L"))).toBeNull(); // 4-2 -> 4-3: still ahead
  });

  it("orders by settledAt, not by input order", () => {
    const g = seq("WLWLWLWLWLWLW").reverse();
    const e = ev(g)!;
    expect(e.kind).toBe("took_lead");
    expect(e.betId).toBe("b12");
  });

  it("multiple bets settled at once are one batch", () => {
    // 3-4, then two bets settle at the same instant: W and W -> 5-4.
    const g = [...seq("WLWLWLL"), { betId: "m1", result: "W" as const, settledAt: at(30) }, { betId: "m2", result: "W" as const, settledAt: at(30) }];
    const e = ev(g)!;
    expect(e.kind).toBe("took_lead");
    expect(e.recordBefore).toEqual({ w: 3, l: 4, t: 0 });
    expect(e.recordAfter).toEqual({ w: 5, l: 4, t: 0 });
    // Same id whatever order the batch arrives in.
    const swapped = [...g.slice(0, 7), g[8], g[7]];
    expect(ev(swapped)!.id).toBe(e.id);
    expect(e.id).toBe("dev:m2:took_lead");
  });

  it("a batch that nets out (one W, one L) at level changes nothing", () => {
    const g = [...seq("WL"), { betId: "m1", result: "W" as const, settledAt: at(9) }, { betId: "m2", result: "L" as const, settledAt: at(9) }];
    expect(ev(g)).toBeNull();
  });
});

describe("pickHomeEvent / isFresh", () => {
  const now = at(48);
  const a = ev(seq("WLW"))!; // took_lead at h2
  const b = { ...ev(seq("LW", 40))!, id: "dev:b41:tied" }; // tied at h41
  const lost = ev(seq("WLL", 20))!;

  it("picks the most recent unseen celebration", () => {
    expect(b.kind).toBe("tied");
    expect(pickHomeEvent([a, b, lost, null], new Set(), now)!.id).toBe(b.id);
    expect(pickHomeEvent([a, b], new Set([b.id]), now)!.id).toBe(a.id);
    expect(pickHomeEvent([lost], new Set(), now)).toBeNull();
  });

  it("drops events older than 7 days", () => {
    expect(isFresh(a, new Date(a.settledAt.getTime() + 6 * 86_400_000))).toBe(true);
    expect(isFresh(a, new Date(a.settledAt.getTime() + 8 * 86_400_000))).toBe(false);
    expect(pickHomeEvent([a], new Set(), new Date(a.settledAt.getTime() + 8 * 86_400_000))).toBeNull();
  });
});

describe("leadMomentData", () => {
  it("builds the moment for celebrations only, with the viewer's live link or none (minted on tap), and no amounts", async () => {
    const { leadMomentData } = await import("@/lib/lead-moment");
    const e = ev(seq("WLWLW"))!;
    const link = { url: "https://callit.app/r/AAAAAAAAAAAAAAAAAAAAAA", imageUrl: "/r/AAAAAAAAAAAAAAAAAAAAAA/card?size=square&v=3-2-0" };
    const d = leadMomentData(e, { id: "akhil", username: "Akhil" }, link)!;
    expect(d).toMatchObject({ kind: "took_lead", kicker: "New leader", before: { w: 2, l: 2 }, after: { w: 3, l: 2 }, headline: "You took the lead over Dev" });
    expect(d.share).toMatchObject({ friendId: e.friendId, url: link.url, imageUrl: link.imageUrl });
    expect(leadMomentData(e, { id: "akhil", username: "Akhil" }, null)!.share).toMatchObject({ url: null, imageUrl: null });
    expect(JSON.stringify(d)).not.toMatch(/[$¢]|pts|meal|IOU|\/vs\//);
    expect(leadMomentData(ev(seq("WLWLL"))!, { id: "akhil", username: "Akhil" }, null)).toBeNull();
  });
});
