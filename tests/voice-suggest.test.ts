import { describe, expect, it } from "vitest";
import { voiceBetToCreatePayload } from "@/lib/voice/bet";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { repriceParse, setUserChance } from "@/lib/voice/price";
import { mergeAiSlots, shouldRefine, type AiSlots } from "@/lib/voice/refine";
import { MAX_SUGGESTED, suggestLines, withSuggestions } from "@/lib/voice/suggest";
import { zVoiceBetParse, type VoiceBetParse } from "@/lib/voice/types";
import { createBetSchema } from "@/lib/validation";

/**
 * Suggested lines (lib/voice/suggest.ts): more to bet on than who wins, priced from the main line,
 * added as a separate step so parseVoiceBet's own output never changes. And the looser model merge
 * (lib/voice/refine.ts): the model's read of teams, its estimate and its extra lines, inside the
 * guarantees (user-set prices, stated lines and stated records always win; names are never invented).
 */
const ME = { me: "Rohan", friends: [] as string[] };
const CREW = { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
const OWNER =
  "2v2 FIFA, Rohan and Nihal versus Roshan and Hitesh. Team RN is Rohan and Nihal, team RH is Roshan and Hitesh. Rohan has played about 200 games and won 120. Nihal has played 50 and won 15. Roshan has played 300 and won 200, Hitesh has played 20 and won 5. Roshan and Hitesh are Colombia, Rohan and Nihal are Argentina.";
const sums = (p: VoiceBetParse) => p.lines.map((l) => l.sides.reduce((a, s) => a + s.chance, 0));
const byLabel = (p: VoiceBetParse, label: string) => p.lines.find((l) => l.label === label)!;

describe("suggested lines", () => {
  it("parseVoiceBet itself never adds them", () => {
    for (const text of [OWNER, "Me vs TJ, game to 11", "AJ vs TJ in FC 26"]) expect(parseVoiceBet(text, CREW).lines.some((l) => l.suggested)).toBe(false);
  });

  it("FIFA: total goals, a goal handicap, both teams to score and a side's goals (four at most)", () => {
    const base = parseVoiceBet(OWNER, ME);
    const p = withSuggestions(base);
    expect(zVoiceBetParse.safeParse(p).success).toBe(true);
    expect(p.lines[0]).toEqual(base.lines[0]);
    expect(p.lines.slice(1).map((l) => l.label)).toEqual(["Total goals", "Goal handicap", "Both teams to score", "Team RN goals"]);
    expect(p.lines.slice(1).every((l) => l.suggested === true)).toBe(true);
    for (const s of sums(p)) expect(s).toBeCloseTo(1, 5);
    const total = byLabel(p, "Total goals");
    expect(total.market_type).toBe("over_under");
    expect(total.line! % 1).toBe(0.5);
    expect(total.sides.map((s) => s.label)).toEqual([`Over ${total.line}`, `Under ${total.line}`]);
    // The favorite gives the goals, and covering 1.5 is less likely than winning.
    const hcap = byLabel(p, "Goal handicap");
    expect(hcap.sides.map((s) => s.label)).toEqual(["Team RN -1.5", "Team RH +1.5"]);
    expect(hcap.sides[0].chance).toBeLessThan(base.chance!);
    expect(hcap.sides[0].chance).toBeGreaterThan(0.05);
    // Argentina is the stronger attack, so Team RN's goals line is the likelier over.
    const both = suggestLines(base);
    expect(both.map((l) => l.label)).toContain("Team RH goals");
    expect(both.find((l) => l.label === "Team RN goals")!.sides[0].chance).toBeGreaterThan(both.find((l) => l.label === "Team RH goals")!.sides[0].chance);
  });

  it("follows the main line: a heavier favorite covers the handicap more often, and re-pricing keeps positions", () => {
    const p = withSuggestions(parseVoiceBet(OWNER, ME));
    const moved = withSuggestions(setUserChance(p, 0.85, "Team RN"));
    expect(moved.lines.map((l) => l.label)).toEqual(p.lines.map((l) => l.label));
    expect(moved.lines[0].sides[0].chance).toBe(0.85);
    expect(byLabel(moved, "Goal handicap").sides[0].chance).toBeGreaterThan(byLabel(p, "Goal handicap").sides[0].chance + 0.1);
    // The underdog becomes the favorite: the handicap flips to them.
    const flipped = withSuggestions(setUserChance(p, 0.2, "Team RN"));
    expect(byLabel(flipped, "Goal handicap").sides[0].label).toBe("Team RH -1.5");
    expect(withSuggestions(moved)).toBe(moved);
  });

  it("suggested prices survive the slider and a re-price on their own", () => {
    const p = withSuggestions(parseVoiceBet(OWNER, ME));
    const total = byLabel(p, "Total goals").sides[0].chance;
    expect(total).not.toBe(0.5);
    expect(byLabel(repriceParse(p), "Total goals").sides[0].chance).toBe(total);
    expect(byLabel(setUserChance(p, 0.6, "Team RN"), "Total goals").sides[0].chance).toBe(total);
  });

  it("a game to a target: total points and a point handicap from the same race", () => {
    const even = withSuggestions(parseVoiceBet("Me vs TJ, game to 11", CREW));
    expect(even.lines.map((l) => l.label)).toEqual(["First to 11", "Total points", "Point handicap"]);
    const total = byLabel(even, "Total points");
    expect(total.line).toBeGreaterThan(11);
    expect(total.line).toBeLessThan(22);
    expect(Math.abs(total.sides[0].chance - 0.5)).toBeLessThan(0.15);
    const fav = withSuggestions(parseVoiceBet("AJ vs TJ 1v1 basketball to 21, AJ beat TJ 8 of 10", CREW));
    const hcap = byLabel(fav, "Point handicap");
    expect(hcap.line_on).toBe("AJ");
    expect(hcap.line).toBeLessThan(-1.5);
    expect(Math.abs(hcap.sides[0].chance - 0.5)).toBeLessThan(0.12);
    for (const s of sums(fav)) expect(s).toBeCloseTo(1, 5);
  });

  it("best of five: total games and a game handicap; golf: a stroke handicap", () => {
    const series = withSuggestions(parseVoiceBet("Me vs TJ at ping pong, best of 5", CREW));
    expect(series.lines.map((l) => l.label)).toEqual(["Best of 5", "Total games", "Game handicap"]);
    expect(byLabel(series, "Total games").line).toBeGreaterThanOrEqual(3.5);
    const golf = withSuggestions(parseVoiceBet("Me vs TJ, 18 holes of golf", CREW));
    expect(golf.lines.map((l) => l.label)).toEqual(["Lowest net", "Stroke handicap"]);
    expect(byLabel(golf, "Stroke handicap").unit).toBe("strokes");
  });

  it("nothing made up where there is no natural second line", () => {
    for (const text of ["Poker night, me, AJ, Rishi and TJ, biggest stack", "Will Rishi do the dishes by 8", "Me vs TJ at chess", "Trivia night, me vs Maya", "Parlay: I'll beat TJ to 11 and AJ beats Rishi at FIFA", "First to 11 tonight"]) {
      const base = parseVoiceBet(text, CREW);
      expect(suggestLines(base)).toEqual([]);
      expect(withSuggestions(base)).toBe(base);
    }
  });

  it("a line the user stated is never dropped, repeated or re-priced", () => {
    const base = parseVoiceBet("Me vs AJ in FC 26, over under 4.5 goals, I'm giving him 1.5 goals", CREW);
    const p = withSuggestions(base);
    const stated = p.lines.filter((l) => !l.suggested);
    expect(stated).toEqual(base.lines);
    expect(p.lines.filter((l) => /^total/i.test(l.label))).toHaveLength(1);
    expect(p.lines.filter((l) => l.market_type === "spread")).toHaveLength(1);
    expect(p.lines.filter((l) => l.suggested).length).toBeLessThanOrEqual(MAX_SUGGESTED);
  });

  it("every suggested line posts as a market with its own price", () => {
    const p = withSuggestions(parseVoiceBet(OWNER, ME));
    const built = voiceBetToCreatePayload(p, { transcript: OWNER });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const payload = createBetSchema.parse(built.payload);
    expect(payload.markets.map((m) => m.kind)).toEqual(["moneyline", "total", "moneyline", "custom", "total"]);
    expect(payload.markets[0].outcomes.map((o) => o.label)).toEqual(["Team RN (Argentina)", "Team RH (Colombia)"]);
    expect(payload.markets[1].outcomes[0].prob).toBeCloseTo(byLabel(p, "Total goals").sides[0].chance, 6);
    expect(payload.input).toMatchObject({ participants: ["Rohan", "Nihal", "Roshan", "Hitesh"] });
    // A parlay backs whichever side of each leg the creator chose.
    const parlay = voiceBetToCreatePayload(p, { selected: [0, 1], parlay: true, parlayPicks: { 0: 1, 1: 1 } });
    expect(parlay.ok && parlay.payload.markets[0].outcomes[0].prob).toBeCloseTo(p.lines[0].sides[1].chance * p.lines[1].sides[1].chance, 5);
  });
});

describe("mergeAiSlots: the model reads the whole thing", () => {
  const EMPTY: AiSlots = { behavior: "create", refuse_reason: null, activity: null, game: null, sides: [], teams: [], record: null, modifiers: [], lines: [], stake: null, residual: null, follow_up: null };
  const TEXT = "fifa tonight me and nihal are playing roshan with hitesh, they took colombia, we took argentina, roshan wins most of his games";
  const AI_TEAMS: AiSlots = {
    ...EMPTY,
    activity: "fifa",
    game: "2v2",
    sides: [{ label: "Rohan + Nihal", members: ["Rohan", "Nihal"] }, { label: "Roshan + Hitesh", members: ["Roshan", "Hitesh"] }],
    teams: [{ side: "Rohan", label: "Argentina" }, { side: "Roshan + Hitesh", label: "Colombia" }],
    residual: { on: "Roshan + Hitesh", chance: 0.58, why: "Roshan wins most of his games. Argentina is the stronger team but not by enough" },
    suggestions: [
      { kind: "yes_no", label: "Roshan scores 2+ goals", line: null, unit: null, chance: 0.4 },
      { kind: "over_under", label: "Rohan shots on target", line: 3.5, unit: "shots", chance: 0.55 },
      { kind: "side", label: "First to score", line: null, unit: null, chance: 0.47 },
      { kind: "over_under", label: "Corners", line: null, unit: null, chance: 0.5 },
      { kind: "yes_no", label: "Goes to penalties", line: null, unit: null, chance: 1.4 },
    ],
  };

  it("takes the model's teams when every name was said, with its estimate, reason and extra lines", () => {
    const rules = parseVoiceBet(TEXT, { ...ME, plain: true });
    const out = mergeAiSlots(rules, AI_TEAMS, { text: TEXT, me: "Rohan" });
    expect(zVoiceBetParse.safeParse(out).success).toBe(true);
    expect(out.behavior).toBe("create");
    expect(out.sides).toEqual([{ label: "Rohan + Nihal", members: ["Rohan", "Nihal"] }, { label: "Roshan + Hitesh", members: ["Roshan", "Hitesh"] }]);
    // Said of one member, the club is the team's.
    expect(out.teams).toHaveLength(2);
    expect(out.teams).toEqual(expect.arrayContaining([{ side: "Rohan + Nihal", label: "Argentina" }, { side: "Roshan + Hitesh", label: "Colombia" }]));
    expect([out.chanceSource, out.chanceOn, out.chance]).toEqual(["ai", "Roshan + Hitesh", 0.58]);
    expect(out.reasoning).toContain("Roshan wins most of his games");
    expect(out.reasoning).toContain("Roshan + Hitesh at 58% and Rohan + Nihal at 42%");
    const main = out.lines.find((l) => !l.suggested)!;
    expect(main.sides).toEqual([{ label: "Rohan + Nihal", chance: 0.42 }, { label: "Roshan + Hitesh", chance: 0.58 }]);
    // Suggestions: validated one by one (no line on an over/under and an impossible chance are dropped).
    const extra = out.lines.filter((l) => l.suggested);
    expect(extra.map((l) => l.label)).toEqual(["Roshan scores 2+ goals", "Rohan shots on target", "First to score"]);
    expect(extra[0].sides).toEqual([{ label: "Yes", chance: 0.4 }, { label: "No", chance: 0.6 }]);
    expect(extra[1].sides.map((s) => s.label)).toEqual(["Over 3.5", "Under 3.5"]);
    expect(extra[2].sides).toEqual([{ label: "Rohan + Nihal", chance: 0.47 }, { label: "Roshan + Hitesh", chance: 0.53 }]);
    // The server's last pass keeps them next to the generated lines.
    const full = withSuggestions(out, { rebuild: true });
    expect(full.lines.map((l) => l.label)).toEqual(["Winner", "Total goals", "Goal handicap", "Roshan scores 2+ goals", "Rohan shots on target"]);
    expect(full.lines.filter((l) => l.suggested)).toHaveLength(MAX_SUGGESTED);
  });

  it("never takes a name nobody said", () => {
    const rules = parseVoiceBet("Me vs TJ, game to 11, he has been playing a lot lately and I have not", { ...CREW, plain: true });
    const invented: AiSlots = { ...EMPTY, sides: [{ label: "Akhil + Dave", members: ["Akhil", "Dave"] }, { label: "TJ", members: [] }] };
    expect(mergeAiSlots(rules, invented, { text: "Me vs TJ, game to 11, he has been playing a lot lately and I have not", me: "Akhil" }).sides).toEqual(rules.sides);
  });

  it("a price the user set stays on its side even when the model renames the teams", () => {
    const text = "Rohan and Nihal vs Roshan and Hitesh in FIFA, call it 70 percent for Rohan";
    const rules = parseVoiceBet(text, { ...ME, plain: true });
    expect([rules.chanceSource, rules.chance]).toEqual(["user_set", 0.7]);
    const out = mergeAiSlots(rules, { ...EMPTY, sides: [{ label: "Rohan + Nihal", members: ["Rohan", "Nihal"] }, { label: "Roshan + Hitesh", members: ["Roshan", "Hitesh"] }], residual: { on: "Roshan + Hitesh", chance: 0.8, why: "They are better." } }, { text, me: "Rohan" });
    expect([out.chanceSource, out.chance, out.chanceOn]).toEqual(["user_set", 0.7, "Rohan + Nihal"]);
    expect(out.lines[0].sides.map((s) => s.chance)).toEqual([0.7, 0.3]);
  });

  it("a stated record with nothing else said is still Laplace, whatever the model thinks", () => {
    const text = "AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10";
    const rules = parseVoiceBet(text, { ...CREW, plain: true });
    const out = mergeAiSlots(rules, { ...EMPTY, residual: { on: "TJ", chance: 0.9, why: "TJ is due." }, suggestions: [{ kind: "yes_no", label: "Goes to overtime", line: null, unit: null, chance: 0.2 }] }, { text, me: "Akhil" });
    expect([out.chanceSource, out.chance, out.chanceOn]).toEqual(["laplace", 0.75, "AJ"]);
    expect(out.lines.filter((l) => l.suggested).map((l) => l.label)).toEqual(["Goes to overtime"]);
  });

  it("an estimate answers the 'what is the edge' question instead of asking it", () => {
    const text = "me vs rohan at chess he is way better than me";
    const rules = parseVoiceBet(text, { ...CREW, plain: true });
    expect(rules.followUp?.slot).toBe("modifiers");
    const out = mergeAiSlots(rules, { ...EMPTY, residual: { on: "Rohan", chance: 0.8, why: "Rohan is said to be way better." } }, { text, me: "Akhil" });
    expect([out.behavior, out.followUp, out.chanceSource, out.chance]).toEqual(["create", null, "ai", 0.8]);
    // With no estimate the one question still stands.
    expect(mergeAiSlots(rules, EMPTY, { text, me: "Akhil" }).followUp?.slot).toBe("modifiers");
  });

  it("a refusal still refuses, and junk suggestions never break the parse", () => {
    const rules = parseVoiceBet("Me vs TJ, game to 11", { ...CREW, plain: true });
    expect(mergeAiSlots(rules, { ...AI_TEAMS, behavior: "refuse", refuse_reason: "No." }, { text: "x" }).behavior).toBe("refuse");
    const junk = mergeAiSlots(rules, { ...EMPTY, suggestions: [{ kind: "over_under", label: "", line: 2.5, unit: null, chance: 0.5 }, { kind: "yes_no", label: "x".repeat(120), line: null, unit: null, chance: Number.NaN }] }, { text: "Me vs TJ, game to 11" });
    expect(junk.lines).toEqual(rules.lines);
  });

  it("shouldRefine: real context gets the model, a short clean bet does not", () => {
    const yes = "Me vs TJ in FIFA, he plays every day and I have not played in a year";
    expect(shouldRefine(parseVoiceBet(yes, { ...CREW, plain: true }), yes)).toBe(true);
    expect(shouldRefine(parseVoiceBet(OWNER, { ...ME, plain: true }), OWNER)).toBe(true);
    expect(shouldRefine(parseVoiceBet("Me vs TJ, game to 11", { ...CREW, plain: true }), "Me vs TJ, game to 11")).toBe(false);
    expect(shouldRefine(parseVoiceBet("AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10", { ...CREW, plain: true }), "AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10")).toBe(false);
  });
});
