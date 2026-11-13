import { describe, expect, it } from "vitest";
import { extractStatedLines, OTHER } from "@/lib/nl/lines";
import { parseBetText } from "@/lib/nl/parse";
import { cleanParticipants, normalizeKind, repairBet } from "@/lib/nl/repair";
import { buildMarket } from "@/lib/odds/models";
import type { Market, ParsedBet } from "@/lib/odds/types";
import { scoreCase, type Case } from "../scripts/eval";

/** Stated-line extraction + the deterministic post-model repair. Pure, no network. */
const ctx = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
const lines = (t: string) => extractStatedLines(t, ctx).map(({ index: _i, ...l }) => l);

describe("extractStatedLines", () => {
  it("point handicaps: the receiver gets +N", () => {
    expect(lines("Me vs TJ, game to 11 by 1s and 2s, winners out, I should get 2 points")).toEqual([{ type: "spread", subject: "Akhil", line: 2 }]);
    expect(lines("spot me 2 goals vs TJ")).toEqual([{ type: "spread", subject: "Akhil", line: 2 }]);
    expect(lines("TJ gets 3 points, game to 21")).toEqual([{ type: "spread", subject: "TJ", line: 3 }]);
    expect(lines("I'll give him 3 points, game to 11")).toEqual([{ type: "spread", subject: OTHER, line: 3 }]);
  });

  it("signed spreads keep their sign and their side", () => {
    expect(lines("Celtics vs Lakers tonight I got boston -3.5")).toEqual([{ type: "spread", subject: "boston", line: -3.5 }]);
    expect(lines("eagles +3.5 vs chiefs, I am on the eagles")).toEqual([{ type: "spread", subject: "eagles", line: 3.5 }]);
    expect(lines("me -2.5 vs AJ")).toEqual([{ type: "spread", subject: "Akhil", line: -2.5 }]);
    expect(lines("chiefs −7 vs bills")).toEqual([{ type: "spread", subject: "chiefs", line: -7 }]);
  });

  it("O/U totals with units, hooked to .5 when typed whole", () => {
    expect(lines("FC 26, Barca vs Madrid, I am better than TJ, O/U 3.5 goals")).toEqual([{ type: "total", line: 3.5, stated: 3.5, unit: "goals" }]);
    expect(lines("fifa tonight me n tj, ou 4 goals")).toEqual([{ type: "total", line: 4.5, stated: 4, unit: "goals" }]);
    expect(lines("AJ 8/20 vs Rishi 12/20, O/U 15.5 makes out of 30")).toEqual([{ type: "total", line: 15.5, stated: 15.5, unit: "makes" }]);
    expect(lines("I take the Celtics but I like over 220.5, me vs Jordan")).toEqual([{ type: "total", line: 220.5, stated: 220.5, unit: "" }]);
    expect(lines("over/under 6.5 for the rideshare")).toEqual([{ type: "total", line: 6.5, stated: 6.5, unit: "" }]);
  });

  it("time totals: min / minutes", () => {
    expect(lines("burrito race aj vs rishi ou 4.5 min who finsh first")).toEqual([{ type: "total", line: 4.5, stated: 4.5, unit: "minutes" }]);
    expect(lines("plank, O/U 2.5 minutes, hips cannot drop, me vs Maya")).toEqual([{ type: "total", line: 2.5, stated: 2.5, unit: "minutes" }]);
  });

  it("does not read records, scores, time limits or per-make rules as lines", () => {
    expect(lines("pizza in under 10 minutes vs TJ")).toEqual([]);
    expect(lines("game to 21, 5-minute halves, last one ended 3-2")).toEqual([]);
    expect(lines("TJ gets 1 point per make")).toEqual([]);
    expect(lines("I won 7 of last 10 vs TJ, 8/20 from three")).toEqual([]);
  });

  it("a total and a spread in one prompt are both kept", () => {
    expect(lines("Lakers vs Celtics, O/U 224.5, I take Boston -3.5").map((l) => l.type)).toEqual(["total", "spread"]);
  });
});

// ---------------- repair ----------------

const ml = (a: string, b: string, pa = 0.5, kind: Market["kind"] = "moneyline"): Market => ({
  ...buildMarket("ml", kind, "Winner", [
    { key: "a", label: a, prob: pa },
    { key: "b", label: b, prob: 1 - pa },
  ], 0),
  oddsSource: "ai",
});
const ou = (line: number | undefined, label = `Over/Under ${line ?? ""}`, over = `Over ${line ?? 3.5}`): Market => ({
  ...buildMarket("total", "total", label, [
    { key: "over", label: over, prob: 0.5 },
    { key: "under", label: over.replace(/^Over/, "Under"), prob: 0.5 },
  ], 0, line != null ? { line } : {}),
  oddsSource: "ai",
});
const yn = (label: string, yes = 0.5): Market => ({
  ...buildMarket("p", "prop", label, [
    { key: "yes", label: "Yes", prob: yes },
    { key: "no", label: "No", prob: 1 - yes },
  ], 0),
  oddsSource: "ai",
});
const bet = (participants: string[], markets: Market[], category = "other"): ParsedBet => ({
  title: "Test bet",
  category,
  participants,
  markets,
  why: [],
  source: "ai",
  research: null,
  input: { template: "ANY", prompt: "", participants, category },
});

describe("repairBet: stated lines are forced onto the bet", () => {
  it("adds a dropped handicap as a two-way moneyline with the signed line", () => {
    const t = "Me vs TJ, game to 11 by 1s and 2s, winners out, I should get 2 points";
    const r = repairBet(bet(["Akhil", "TJ"], [ml("Akhil", "TJ", 0.5, "winner")], "sports"), t, ctx);
    const s = r.markets.find((m) => m.line === 2)!;
    expect(s).toMatchObject({ kind: "moneyline", line: 2 });
    expect(s.outcomes.map((o) => o.label)).toEqual(["Akhil +2", "TJ -2"]);
    expect(r.markets[0].kind).toBe("moneyline"); // the game winner stays first
  });

  it("replaces a yes/no 'Celtics -3.5' prop with a real spread, resolving the city to the team", () => {
    const t = "Celtics vs Lakers tonight I got boston -3.5";
    const r = repairBet(bet(["Celtics", "Lakers"], [yn("Celtics -3.5", 0.57)], "sports"), t, ctx);
    expect(r.markets).toHaveLength(1);
    expect(r.markets[0]).toMatchObject({ kind: "moneyline", line: -3.5 });
    expect(r.markets[0].outcomes.map((o) => o.label)).toEqual(["Celtics -3.5", "Lakers +3.5"]);
    expect(r.markets[0].outcomes[0].prob).toBeCloseTo(0.57);
  });

  it("+ spread: the sides become the two real teams, not the user", () => {
    const t = "eagles +3.5 vs chiefs, I am on the eagles";
    const r = repairBet(bet(["Akhil", "Chiefs"], [yn("Eagles cover +3.5 vs Chiefs")], "sports"), t, ctx);
    expect(r.participants).toEqual(["Eagles", "Chiefs"]);
    expect(r.markets[0]).toMatchObject({ kind: "moneyline", line: 3.5 });
    expect(r.markets[0].outcomes.map((o) => o.label)).toEqual(["Eagles +3.5", "Chiefs -3.5"]);
  });

  it("sets a total's missing line from the text, and hooks a whole number", () => {
    const r = repairBet(bet(["Akhil", "TJ"], [ou(undefined, "Total Goals Over/Under 3.5", "Over 3.5")], "video_games"), "FC 26, Barca vs Madrid, I am better than TJ, O/U 3.5 goals", ctx);
    expect(r.markets.find((m) => m.kind === "total")?.line).toBe(3.5);
    const h = repairBet(bet(["Akhil", "TJ"], [ou(4, "Over 4 goals", "Over 4")], "video_games"), "fifa tonight me n tj, he thinks hes him, ou 4 goals", ctx);
    const tot = h.markets.find((m) => m.kind === "total")!;
    expect(tot.line).toBe(4.5);
    expect(tot.outcomes.map((o) => o.label)).toEqual(["Over 4.5", "Under 4.5"]);
  });

  it("minutes total: re-lines a total the model left at null, keeps the unit text", () => {
    const r = repairBet(bet(["Aj", "Rishi"], [ou(undefined, "Finish time over/under 4.5 min", "Over 4.5 min")], "eating"), "burrito race aj vs rishi ou 4.5 min who finsh first", ctx);
    const tot = r.markets.find((m) => m.kind === "total")!;
    expect(tot.line).toBe(4.5);
    expect(tot.outcomes[0].label).toBe("Over 4.5 min");
    expect(r.participants).toEqual(["AJ", "Rishi"]);
  });

  it("adds a stated total the model dropped entirely, at the user's number", () => {
    const r = repairBet(bet(["Akhil", "Maya"], [ml("Akhil", "Maya")], "fitness"), "plank, O/U 2.5 minutes, me vs Maya", ctx);
    const tot = r.markets.find((m) => m.kind === "total")!;
    expect(tot.line).toBe(2.5);
    expect(tot.outcomes[0].prob).toBeCloseTo(0.5, 1);
  });

  it("overrides a total posted at a different number when it is the only one", () => {
    const r = repairBet(bet(["Akhil", "TJ"], [ml("Akhil", "TJ"), ou(2.5)], "video_games"), "fc26 me vs tj, ou 3.5", ctx);
    expect(r.markets.filter((m) => m.kind === "total").map((m) => m.line)).toEqual([3.5]);
  });

  it("adds the head-to-head winner when the model only priced the total", () => {
    const two = repairBet(bet(["AJ", "Rishi"], [ou(4.5)], "eating"), "AJ vs Rishi, who finishes the burrito faster, O/U 4.5 minutes", ctx);
    expect(two.markets.map((m) => m.kind)).toEqual(["moneyline", "total"]);
    const four = repairBet(bet(["Akhil", "AJ", "Rishi", "Maya"], [ou(75.5)], "board_games"), "Catan game night tonight, 4 players, O/U 75.5 minutes, me AJ Rishi Maya", ctx);
    expect(four.markets[0].kind).toBe("winner");
    expect(four.markets[0].outcomes).toHaveLength(4);
  });

  it("does not add a winner to a solo-vs-line bet", () => {
    const r = repairBet(bet(["Akhil", "Maya"], [ou(3.5)], "eating"), "How many pizza slices can I finish in 10 minutes, O/U 3.5, Maya takes the over", ctx);
    expect(r.markets.map((m) => m.kind)).toEqual(["total"]);
  });

  it("turns a 'X does it first' yes/no into the head-to-head instead of stacking both", () => {
    const r = repairBet(bet(["Akhil", "TJ"], [yn("Akhil reaches 5 midrange jumpers first", 0.55)], "sports"), "warmup, first to 5 made midrange jumpers, me vs TJ", ctx);
    expect(r.markets).toHaveLength(1);
    expect(r.markets[0].kind).toBe("moneyline");
    expect(r.markets[0].outcomes.map((o) => [o.label, Number(o.prob.toFixed(2))])).toEqual([
      ["Akhil", 0.55],
      ["TJ", 0.45],
    ]);
  });

  it("a stated line already right is left alone", () => {
    const b = bet(["Akhil", "Maya"], [ml("Akhil", "Maya"), ou(13.5)], "sports");
    const r = repairBet(b, "ten free throws each, O/U 13.5 combined, me vs Maya", ctx);
    expect(r.markets).toEqual(b.markets);
  });
});

describe("kind mapping follows the outcome shape", () => {
  it("over/under -> total, yes/no -> prop, names -> moneyline / winner", () => {
    expect(normalizeKind(ou(3.5), []).kind).toBe("total");
    expect(normalizeKind({ ...yn("Red card"), kind: "custom" }, []).kind).toBe("prop");
    expect(normalizeKind({ ...ml("Akhil", "TJ"), kind: "prop" }, ["Akhil", "TJ"]).kind).toBe("moneyline");
    expect(normalizeKind({ ...ml("Akhil", "TJ"), kind: "winner" }, ["Akhil", "TJ"]).kind).toBe("moneyline");
    const four = buildMarket("w", "prop", "Winner", ["Akhil", "AJ", "Rishi", "TJ"].map((p, i) => ({ key: `p${i}`, label: p, prob: 1 })), 0);
    expect(normalizeKind(four, ["Akhil", "AJ", "Rishi", "TJ"]).kind).toBe("winner");
    // a total mislabelled as prop gets its line from the outcome labels
    expect(normalizeKind({ ...ou(undefined, "Wait", "Over 6.5 minutes"), kind: "prop" }, [])).toMatchObject({ kind: "total", line: 6.5 });
  });

  it("matches the eval scorer's kind map (spread rides on moneyline with the line in labels)", () => {
    const t = "Celtics vs Lakers tonight I got boston -3.5";
    const r = repairBet(bet(["Celtics", "Lakers"], [yn("Celtics -3.5")], "sports"), t, ctx);
    const c: Case = {
      id: "t",
      prompt: t,
      category: "sports",
      expected_behavior: "create",
      tags: [],
      notes: "",
      clarify_question: null,
      refuse_reason: null,
      expected_parse: {
        participants: ["Celtics", "Lakers"],
        markets: [
          {
            label: "Spread",
            market_type: "spread",
            kind: "moneyline",
            line: -3.5,
            unit: "points",
            sides: [
              { label: "Celtics -3.5", prob_min: 0.4, prob_max: 0.6 },
              { label: "Lakers +3.5", prob_min: 0.4, prob_max: 0.6 },
            ],
          },
        ],
      },
    };
    const s = scoreCase(c, { ...r, behavior: "bet" }, "Akhil");
    expect(s.hardFails).toEqual([]);
    expect(s.score).toBe(10);
  });
});

describe("participants", () => {
  it("me/I -> the user, known names in their case, junk dropped", () => {
    expect(cleanParticipants(["me", "tj"], "me vs tj", ctx)).toEqual(["Akhil", "TJ"]);
    expect(cleanParticipants(["Akhil", "Friends"], "trash out by 10pm, I always forget", ctx)).toEqual(["Akhil"]);
    expect(cleanParticipants(["Akhil", "group: AJ, Rishi"], "rideshare wait after I request, O/U 6.5", ctx)).toEqual(["Akhil"]);
  });

  it("'Me' outcome labels and lowercase team names are canonicalized", () => {
    const r = repairBet(bet(["me", "rishi"], [ml("Me", "Rishi")], "board_games"), "chess blitz me vs rishi, I usually beat him", ctx);
    expect(r.participants).toEqual(["Akhil", "Rishi"]);
    expect(r.markets[0].outcomes.map((o) => o.label)).toEqual(["Akhil", "Rishi"]);
    expect(cleanParticipants(["chiefs", "eagles"], "chiefs vs eagles sunday", ctx)).toEqual(["Chiefs", "Eagles"]);
  });

  it("the user is not a side when the text never mentions them", () => {
    expect(cleanParticipants(["Akhil", "TJ"], "TJ shows up on time tomorrow, yes or no", ctx)).toEqual(["TJ"]);
  });
});

describe("rules parser: the speaker and the asked-for markets", () => {
  it("'I usually go 8/20' is the user's rate, not a player named 'go'", () => {
    const r = parseBetText("I usually go 8/20 from three, TJ goes about 6/20, 20 attempts each, who hits more", ctx);
    expect(r.input.template).toBe("SHOOTING");
    expect(r.participants).toEqual(["Akhil", "TJ"]);
    expect(r.markets.map((m) => m.key)).toEqual(["ml"]); // no total was asked for
    expect(r.markets[0].outcomes[0].prob).toBeGreaterThan(0.55);
  });

  it("'12 of 20' reads as a shooting rate and the stated total sets the volume", () => {
    const r = parseBetText("aj vs rishi 3s, aj been 8/20 rishi 12 of 20, ou 15.5 combined", ctx);
    expect(r.input.template).toBe("SHOOTING");
    expect(r.participants).toEqual(["AJ", "Rishi"]);
    const t = r.markets.find((m) => m.kind === "total")!;
    expect(t.line).toBe(15.5);
    expect(t.outcomes[0].prob).toBeGreaterThan(0.35);
    expect(t.outcomes[0].prob).toBeLessThan(0.55);
  });

  it("an H2H record bet answers with the winner only, plus what was stated", () => {
    const r = parseBetText("best of 5 smash me vs rishi, I won 4 of the last 6", ctx);
    expect(r.markets.map((m) => m.key)).toEqual(["ml"]);
    const s = parseBetText("me vs TJ FC 26, I won 7 of last 10, also O/U 3.5 and first scorer", ctx);
    expect(s.markets.map((m) => m.kind)).toEqual(["moneyline", "total", "prop"]);
    expect(s.markets[1].label).toBe("Total 3.5");
  });

  it("a lone 'vs TJ' puts the user on the other side", () => {
    expect(parseBetText("large smoothie, no ice leftover, O/U 5.5 minutes, vs TJ", ctx).participants).toEqual(["Akhil", "TJ"]);
    expect(parseBetText("laundry folded before midnight vs TJ, I usually win these", ctx).participants).toEqual(["Akhil", "TJ"]);
  });

  it("titles fit a share card", () => {
    expect(parseBetText("me vs TJ FC 26, I won 7 of last 10, also O/U 3.5 and first scorer anytime I have the better attack", ctx).title.length).toBeLessThanOrEqual(80);
  });
});
