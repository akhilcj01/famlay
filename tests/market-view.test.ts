import { describe, expect, it } from "vitest";
import {
  activityText,
  categoryText,
  fmtImplied,
  fmtOdds,
  fmtPriceDecimal,
  hasMovement,
  identityColor,
  IDENTITY_COLORS,
  ladderRows,
  leadingIndex,
  monogram,
  moveFromHistory,
  outcomeTone,
  settleRuleText,
  slipOutcome,
  snapHalf,
  sourceTagLabel,
  stakeSummary,
  stepAmerican,
  streakText,
  undoLeft,
  whySourceLabel,
} from "@/lib/market-view";

describe("source tag labels", () => {
  it("maps each market oddsSource to its short tag", () => {
    expect(sourceTagLabel("live")).toBe("Live");
    expect(sourceTagLabel("ai")).toBe("AI line");
    expect(sourceTagLabel("math")).toBe("Model line");
    expect(sourceTagLabel("user", "TJ")).toBe("Set by TJ");
  });
  it("falls back safely", () => {
    expect(sourceTagLabel("user")).toBe("Set by a friend");
    expect(sourceTagLabel(undefined)).toBe("Model line");
    expect(sourceTagLabel("bogus")).toBe("Model line");
  });
  it("labels the bet-level why source without emoji", () => {
    expect(whySourceLabel("math")).toBe("Model line");
    expect(whySourceLabel("ai")).toBe("AI line");
    expect(whySourceLabel("ai+web")).toBe("AI + web");
    expect(whySourceLabel("research+math")).toBe("AI + web");
  });
});

describe("odds and implied % formatting", () => {
  it("formats American odds with a real minus sign", () => {
    expect(fmtOdds(148)).toBe("+148");
    expect(fmtOdds(-149)).toBe("−149");
    expect(fmtOdds(100)).toBe("EVEN");
  });
  it("formats implied % as a whole number, never 0% or 100%", () => {
    expect(fmtImplied(0.462)).toBe("46%");
    expect(fmtImplied(0.5)).toBe("50%");
    expect(fmtImplied(0.001)).toBe("1%");
    expect(fmtImplied(0.999)).toBe("99%");
    expect(fmtImplied(Number.NaN)).toBe("–");
  });
  it("formats Novig-style decimal prices from odds", () => {
    expect(fmtPriceDecimal(150)).toBe("0.40");
    expect(fmtPriceDecimal(-150)).toBe("0.60");
  });
  it("steps American odds across the ±100 gap", () => {
    expect(stepAmerican(110, -10)).toBe(100);
    expect(stepAmerican(100, -10)).toBe(-110);
    expect(stepAmerican(-110, 10)).toBe(-100);
    expect(stepAmerican(-100, 10)).toBe(110);
    expect(stepAmerican(150, 10)).toBe(160);
    expect(stepAmerican(4900, 10)).toBe(4900);
  });
  it("snaps totals to .5", () => {
    expect(snapHalf(3)).toBe(3.5);
    expect(snapHalf(15.5)).toBe(15.5);
    expect(snapHalf(0)).toBe(0.5);
  });
  it("prices the pick slip from the stake and the locked odds", () => {
    expect(slipOutcome(10, 148, "POINTS")).toEqual({ win: "+15 pts", lose: "−10 pts", suggestPoints: false });
    expect(slipOutcome(10, -362, "MONEY")).toMatchObject({ win: "+$2.76", lose: "−$10" });
    // Count stakes: whole meals, the odds set how many each side puts up.
    expect(slipOutcome(1, -200, "MEALS")).toEqual({ win: "+1 meal", lose: "−2 meals", units: "You put up 2 meals to win 1", suggestPoints: false });
    expect(slipOutcome(1, -362, "MEALS")).toEqual({ win: "+1 meal", lose: "−4 meals", units: "You put up 4 meals to win 1", suggestPoints: false });
    expect(slipOutcome(1, 362, "MEALS")).toEqual({ win: "+4 meals", lose: "−1 meal", units: "You put up 1 meal to win 4", suggestPoints: false });
    expect(slipOutcome(1, 150, "MEALS")).toMatchObject({ units: "You put up 1 meal to win 2", suggestPoints: true });
  });
});

describe("movement", () => {
  it("hides movement when there is no real history", () => {
    expect(moveFromHistory([])).toBeNull();
    expect(moveFromHistory([0.5])).toBeNull();
    expect(moveFromHistory([0.5, 0.5, 0.5])).toBeNull();
    expect(hasMovement([0.5, 0.5])).toBe(false);
  });
  it("measures points since the opening price", () => {
    expect(moveFromHistory([0.42, 0.44, 0.46])).toEqual({ dir: "up", points: 4 });
    expect(moveFromHistory([0.6, 0.55])).toEqual({ dir: "down", points: 5 });
    expect(moveFromHistory([0.5, 0.6, 0.502])).toEqual({ dir: "flat", points: 0 });
    expect(moveFromHistory([0.4, 0.5], 0.43)).toEqual({ dir: "up", points: 3 });
  });
  it("finds the leading outcome", () => {
    expect(leadingIndex([0.3, 0.5, 0.2])).toBe(1);
    expect(leadingIndex([0.5, 0.5])).toBe(0);
  });
});

describe("color only carries meaning", () => {
  it("tints yes/no and over/under only", () => {
    expect(outcomeTone(["over", "under"], "over")).toBe("yes");
    expect(outcomeTone(["over", "under"], "under")).toBe("no");
    expect(outcomeTone(["yes", "no"], "no")).toBe("no");
  });
  it("keeps head-to-head and 1X2 neutral regardless of position", () => {
    expect(outcomeTone(["a", "b"], "a")).toBe("neutral");
    expect(outcomeTone(["a", "draw", "b"], "b")).toBe("neutral");
    expect(outcomeTone(["yes", "no", "maybe"], "yes")).toBe("neutral");
  });
});

describe("settlement rule", () => {
  const ou = { kind: "total", line: 3.5, unit: "goals", outcomes: [{ key: "over", label: "Over 3.5" }, { key: "under", label: "Under 3.5" }] };
  it("describes totals, yes/no and winners", () => {
    expect(settleRuleText(ou, "CREATOR", "Akhil")).toBe("Settles on: the final goals, over or under 3.5. Akhil confirms.");
    expect(settleRuleText({ kind: "prop", outcomes: [{ key: "yes", label: "Yes" }, { key: "no", label: "No" }] }, "CREATOR")).toBe("Settles on: whether it happens, yes or no. Creator confirms.");
    expect(settleRuleText({ kind: "moneyline", outcomes: [{ key: "a", label: "AJ" }, { key: "b", label: "TJ" }] }, "VOTE")).toBe("Settles on: who wins. Majority vote confirms.");
  });
});

describe("undo countdown", () => {
  const paid = new Date("2026-11-13T00:00:00Z");
  it("counts hours, then minutes", () => {
    expect(undoLeft(paid, paid.getTime() + 30 * 60_000)).toBe("23h left");
    expect(undoLeft(paid, paid.getTime() + 23 * 3_600_000 + 46 * 60_000)).toBe("14m left");
    expect(undoLeft(paid, paid.getTime() + 24 * 3_600_000 - 10_000)).toBe("1m left");
  });
  it("closes at 24h", () => {
    expect(undoLeft(paid, paid.getTime() + 24 * 3_600_000)).toBeNull();
    expect(undoLeft(paid.toISOString(), paid.getTime() + 25 * 3_600_000)).toBeNull();
  });
});

describe("typography helpers", () => {
  it("writes streaks typographically", () => {
    expect(streakText({ kind: "W", count: 3 })).toBe("W-3");
    expect(streakText({ kind: "L", count: 1 })).toBe("L-1");
  });
  it("builds monograms without emoji", () => {
    expect(monogram("Akhil")).toBe("A");
    expect(monogram("Sunday Run Club", 2)).toBe("SR");
    expect(monogram("tj_23", 2)).toBe("T2");
    expect(monogram("\u{1F525} Hoopers", 2)).toBe("HO");
  });
  it("assigns a stable identity color", () => {
    expect(identityColor("user-1")).toBe(identityColor("user-1"));
    expect(IDENTITY_COLORS).toContain(identityColor("abc"));
  });
  it("labels categories and stakes in text", () => {
    expect(categoryText("video_games")).toBe("Video games");
    expect(categoryText("whatever")).toBe("Custom");
    expect(stakeSummary("POINTS", 100)).toBe("For bragging rights");
    // Count stakes put up whole units scaled by the odds (stakeTerms), never a flat "1 meal per pick".
    expect(stakeSummary("MEALS", 1)).toBe("Meals · whole units");
    expect(stakeSummary("MEALS", 1, true, -362)).toBe("4 meals to win 1");
    expect(stakeSummary("MEALS", 1, true, 362)).toBe("1 meal to win 4");
    expect(stakeSummary("MEALS", 1, false, -362)).toBe("Stakes private");
    expect(stakeSummary("MONEY", 10)).toBe("Money · $10 per pick");
    expect(stakeSummary("CENTS", 25)).toBe("Cents · 25¢ per pick");
    expect(stakeSummary("MONEY", 10, false)).toBe("Stakes private");
  });
  it("rewrites feed copy for display only", () => {
    expect(activityText("opened “Burrito race” · 1 meal a pick")).toBe("opened “Burrito race” · meals, whole units");
    expect(activityText("opened “Burrito race” · 2 meals a pick")).toBe("opened “Burrito race” · meals, whole units");
    expect(activityText("opened “FC 26” · $10 a pick")).toBe("opened “FC 26” · $10 a pick");
    expect(activityText("locked TJ -362 · Most free throws")).toBe("locked TJ \u2212362 · Most free throws");
    expect(activityText("locked Mary-Kate +120 · 3-2 final")).toBe("locked Mary-Kate +120 · 3-2 final");
  });
});

describe("friends price ladder", () => {
  const AJ = { id: "aj", username: "AJ" };
  const TJ = { id: "tj", username: "TJ" };
  const RI = { id: "ri", username: "Rishi" };
  const market = {
    id: "m1",
    outcomes: [
      { id: "over", label: "Over 3.5", odds: 148 },
      { id: "under", label: "Under 3.5", odds: -170 },
    ],
    picks: [
      { outcomeId: "over", odds: 160, user: AJ },
      { outcomeId: "over", odds: 160, user: RI },
      { outcomeId: "under", odds: -170, user: TJ },
    ],
  };
  it("uses only real data: posted prices and the prices friends locked at", () => {
    const rows = ladderRows(market);
    expect(rows.map((r) => [r.side, r.odds, r.current, r.who.length])).toEqual([
      ["Over 3.5", 160, false, 2],
      ["Over 3.5", 148, true, 0],
      ["Under 3.5", -170, true, 1],
    ]);
  });
  it("adds a friend's matching active line as its own takeable row", () => {
    const rows = ladderRows(market, [{ marketId: "m2", offeredBy: "AJ", outcomes: [{ id: "o2", label: "over 3.5", odds: 155 }, { id: "u2", label: "Other", odds: -180 }], picks: [] }]);
    const offered = rows.find((r) => r.offeredBy === "AJ");
    expect(offered).toMatchObject({ marketId: "m2", outcomeId: "o2", odds: 155, current: true });
    expect(rows.some((r) => r.side === "Other")).toBe(false);
  });
  it("shows just the posted line when nobody is on it", () => {
    expect(ladderRows({ ...market, picks: [] })).toHaveLength(2);
  });
});

describe("amount visibility (§4.6, pick slip)", () => {
  // P1 3f37507: amounts only for people with a pick, and the creator when they're a side.
  const referee = { creatorId: "c", creatorName: "cam", pickerIds: ["p1", "p2"], sides: ["Lefty", "Righty", "Lefty", "Righty"] };
  it("shows amounts to pickers, never to a group member who isn't on the bet", async () => {
    const { canSeeAmounts } = await import("@/lib/market-view");
    expect(canSeeAmounts({ viewerId: "p1", ...referee })).toBe(true);
    expect(canSeeAmounts({ viewerId: "p2", ...referee })).toBe(true);
    expect(canSeeAmounts({ viewerId: "member", ...referee })).toBe(false);
    expect(canSeeAmounts({ viewerId: null, ...referee })).toBe(false);
    expect(canSeeAmounts({ viewerId: undefined, ...referee })).toBe(false);
  });

  it("hides amounts from a creator who only organizes / referees the bet", async () => {
    const { canSeeAmounts } = await import("@/lib/market-view");
    expect(canSeeAmounts({ viewerId: "c", ...referee })).toBe(false);
    expect(canSeeAmounts({ viewerId: "c", creatorId: "c", pickerIds: [] })).toBe(false);
    // A side that merely contains the name isn't the creator ("Cameron" isn't "cam").
    expect(canSeeAmounts({ viewerId: "c", ...referee, sides: ["Cameron", "TJ"] })).toBe(false);
  });

  it("shows amounts to a creator who is a side: a pick, a named participant or an outcome", async () => {
    const { betSideNames, canSeeAmounts } = await import("@/lib/market-view");
    expect(canSeeAmounts({ viewerId: "c", ...referee, pickerIds: ["c", "p1"] })).toBe(true);
    const named = betSideNames(JSON.stringify({ template: "ANY", prompt: "me vs TJ at pool", participants: ["Cam", "TJ"], category: "games" }), ["Cam", "TJ"]);
    expect(canSeeAmounts({ viewerId: "c", ...referee, sides: named })).toBe(true);
    // Template inputs and spread labels: "cam -2" is cam's side.
    expect(betSideNames({ template: "H2H", playerA: "cam", playerB: "TJ" })).toEqual(["cam", "TJ"]);
    expect(canSeeAmounts({ viewerId: "c", ...referee, sides: betSideNames("{}", ["cam −2", "TJ +2"]) })).toBe(true);
    // Being named doesn't let anyone else in: only the creator is matched by name.
    expect(canSeeAmounts({ viewerId: "member", ...referee, sides: named })).toBe(false);
    expect(betSideNames("not json")).toEqual([]);
  });

  it("gives outsiders a private slip: no amounts, units, win/lose or switch nudge", async () => {
    const { slipView, AMOUNTS_HIDDEN_NOTE } = await import("@/lib/market-view");
    const hidden = slipView("MEALS", null, -200);
    expect(hidden).toEqual({ visible: false, stake: "Stakes private", note: AMOUNTS_HIDDEN_NOTE });
    expect(AMOUNTS_HIDDEN_NOTE).toBe("Amounts show once you're in the bet.");
    expect(JSON.stringify(hidden)).not.toMatch(/meal|\d/);
    expect(slipView("MONEY", undefined, 150)).toMatchObject({ visible: false, stake: "Stakes private" });
    expect(slipView("POINTS", null, 150)).toMatchObject({ visible: false, stake: "For bragging rights" });
    expect(slipView("MEALS", null, 150)).not.toHaveProperty("suggestPoints");
  });

  it("shows insiders exactly what they saw before", async () => {
    const { slipView } = await import("@/lib/market-view");
    expect(slipView("MEALS", 1, -200)).toEqual({ visible: true, stake: "Meals · whole units", ...slipOutcome(1, -200, "MEALS") });
    expect(slipView("MEALS", 1, -200)).toMatchObject({ units: "You put up 2 meals to win 1", win: "+1 meal", lose: "−2 meals" });
    expect(slipView("MONEY", 10, -362)).toMatchObject({ visible: true, stake: "Money · $10 per pick", win: "+$2.76", lose: "−$10" });
  });

  it("labels stake types as text chips", async () => {
    const { stakeTypeLabel } = await import("@/lib/market-view");
    expect(["POINTS", "MONEY", "MEALS", "CENTS", "CUSTOM", "???"].map(stakeTypeLabel)).toEqual(["Bragging", "IOU money", "Meals", "Cents", "A favor", "Bragging"]);
  });
});
