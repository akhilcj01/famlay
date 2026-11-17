import { afterEach, describe, expect, it, vi } from "vitest";
import type { AiSlots } from "@/lib/voice/refine";
import type { VoiceBetParse, VoiceTurn } from "@/lib/voice/types";

/**
 * The back-and-forth (lib/voice/pipeline.ts): the model may ask the next question, three per bet
 * at most, never a repeat; a question never blocks the bet; replies move the line; the model's
 * estimate is steadied by the instant one; and with no model the rules follow-up is all there is.
 * No network: the model call (lib/ai/openai.ts aiJsonOutcome) is replaced by a scripted answer.
 */
const model = vi.hoisted(() => ({ next: null as unknown, calls: [] as { instructions: string; input: string }[], fail: false }));
vi.mock("@/lib/ai/openai", () => ({
  aiModel: () => "gpt-5-nano",
  aiJsonOutcome: async (c: { kind?: string; instructions: string; input: string; parse: (raw: unknown) => unknown }) => {
    // The narrow second ask for a bare number (estimateOnly) is not what these tests are about.
    if (c.kind === "voice-estimate") return { ok: false, reason: "disabled" };
    model.calls.push({ instructions: c.instructions, input: c.input });
    if (model.fail) return { ok: false, reason: "timeout" };
    const value = c.parse(model.next);
    return value ? { ok: true, value, cached: false, webSearch: false, sources: [] } : { ok: false, reason: "invalid" };
  },
}));

const { voiceBetPipeline, withOpeningQuestion, unfamiliarGame } = await import("@/lib/voice/pipeline");
const { mergeAiSlots, sameQuestion, blendWithHeuristic } = await import("@/lib/voice/refine");
const { parseVoiceBet } = await import("@/lib/voice/fallback");
const { withSuggestions, MAX_SUGGESTED } = await import("@/lib/voice/suggest");
const { MAX_QUESTIONS, exchangeText, voiceBetRequestSchema, zVoiceBetParse } = await import("@/lib/voice/types");
const { voiceBetActionSchema } = await import("@/lib/voice/action-schema");
const { voiceBetToCreatePayload } = await import("@/lib/voice/bet");

const EMPTY: AiSlots = { behavior: "create", refuse_reason: null, activity: null, game: null, sides: [], teams: [], record: null, modifiers: [], lines: [], stake: null, residual: null, follow_up: null };
const say = (slots: Partial<AiSlots>) => {
  model.next = { ...EMPTY, suggestions: [], field: [], understood: null, knows_game: true, next_question: null, ...slots };
};
const run = (text: string, more: { exchange?: VoiceTurn[]; prior?: VoiceBetParse; model?: boolean; me?: string } = {}) =>
  voiceBetPipeline({ text, me: more.me ?? "Akhil", friends: ["AJ", "TJ", "Rishi", "Maya"], model: more.model ?? true, exchange: more.exchange, prior: more.prior, answer: more.exchange?.[more.exchange.length - 1]?.answer ?? undefined });

afterEach(() => {
  model.next = null;
  model.calls = [];
  model.fail = false;
});

const KEMPS = "We're playing Kemps tonight, me and Sam against Dev and Leo, and it is going to get loud in here";

describe("a conversation about one bet", () => {
  it("the model's question rides along with a sendable ticket", async () => {
    say({ understood: "Kemps: partners collect four of a kind and signal each other. Extra words.", next_question: "Have these two teams played Kemps before, and who usually wins" });
    const p = await run(KEMPS);
    expect(zVoiceBetParse.safeParse(p).success).toBe(true);
    expect(p.sides.map((s) => s.label)).toEqual(["Akhil + Sam", "Dev + Leo"]);
    expect(p.followUp).toEqual({ question: "Have these two teams played Kemps before, and who usually wins?", slot: "context" });
    // A question sharpens the line. It never blocks: the bet is a "create" and builds a payload as it stands.
    expect(p.behavior).toBe("create");
    expect(voiceBetToCreatePayload(p, { transcript: KEMPS }).ok).toBe(true);
    expect(p.understanding).toBe("Kemps: partners collect four of a kind and signal each other");
    expect(p.activity).toBe("kemps");
    expect(p.reasoning).not.toContain("Follow-up is required");
  });

  it("the reply reaches the model with the whole exchange, moves the line, and is never pasted into the rules read", async () => {
    say({ understood: "Kemps: partners collect four of a kind and signal each other", next_question: "Have these two teams played Kemps before, and who usually wins?" });
    const first = await run(KEMPS);
    const exchange: VoiceTurn[] = [{ question: first.followUp!.question, answer: "Dev and Leo have played for years, we just learned" }];
    say({ residual: { on: "Dev + Leo", chance: 0.7, why: "Dev and Leo have played for years and the other two just learned" }, next_question: "Does either team have a signal the other knows about, from past games played?" });
    const second = await run(KEMPS, { exchange, prior: first });
    const sent = model.calls[1].input;
    expect(sent).toContain("Q: Have these two teams played Kemps before, and who usually wins?\nA: Dev and Leo have played for years, we just learned");
    expect(sent).toContain("Questions you may still ask: 2.");
    expect([second.chanceSource, second.chanceOn, second.chance]).toEqual(["ai", "Dev + Leo", 0.7]);
    expect(second.reasoning).toContain("played for years");
    // The question text never becomes a side, a line or part of the rules read.
    expect(second.sides.map((s) => s.label)).toEqual(["Akhil + Sam", "Dev + Leo"]);
    expect(second.lines.filter((l) => !l.suggested).map((l) => l.label)).toEqual(["Winner"]);
    expect(second.followUp?.slot).toBe("context");
  });

  it("never more than three questions, skipped ones included", async () => {
    expect(MAX_QUESTIONS).toBe(3);
    const asked: VoiceTurn[] = [
      { question: "Have they played before, and who usually wins?", answer: "Dev and Leo, nearly every time" },
      { question: "How long have Dev and Leo played together?", answer: null },
      { question: "Is anyone playing hurt or out of practice?", answer: "no" },
    ];
    say({ next_question: "How good is Sam at card games in general, from experience?" });
    const prior = parseVoiceBet(KEMPS, { me: "Akhil", friends: [] });
    const p = await run(KEMPS, { exchange: asked, prior });
    expect(p.followUp).toBeNull();
    expect(model.calls[0].input).toContain("Questions you may still ask: 0. next_question must be null.");
    expect(model.calls[0].input).toContain("A: (skipped)");
    // With one left it may ask one more.
    const two = await run(KEMPS, { exchange: asked.slice(0, 2), prior });
    expect(two.followUp?.question).toBe("How good is Sam at card games in general, from experience?");
  });

  it("never repeats or rephrases a question, and never asks about the stake, the odds or what the user wants", async () => {
    const prior = parseVoiceBet(KEMPS, { me: "Akhil", friends: [] });
    const exchange: VoiceTurn[] = [{ question: "Have these two teams played Kemps before, and who usually wins?", answer: "they do" }];
    for (const again of ["Have these two teams played Kemps before, and who usually wins?", "Who tends to win when these teams have played Kemps before?", "How much is the stake for this one, since they played before?", "Do you want me to adjust the odds given they have played before?", "What is the serve order, and who played first last time?"]) {
      say({ next_question: again });
      expect((await run(KEMPS, { exchange, prior })).followUp, again).toBeNull();
    }
    expect(sameQuestion("Who usually wins Mario Kart among you four?", "Who usually finishes highest in Mario Kart among you four, Priya or someone else?")).toBe(true);
    expect(sameQuestion("Have they played before?", "How far is the run and what are their usual paces?")).toBe(false);
  });

  it("an unfamiliar game: it says so, asks how you win, and holds the number until told", async () => {
    const text = "me vs Sam at Zonkadoodle, best of three";
    say({ activity: "zonkadoodle", knows_game: false, understood: null, next_question: null, residual: { on: "Sam", chance: 0.8, why: "A guess." }, suggestions: [{ kind: "over_under", label: "Total zonks", line: 4.5, unit: "zonks", chance: 0.5 }] });
    const p = await run(text, { me: "Rohan" });
    expect(p.followUp).toEqual({ question: "I don't know Zonkadoodle. How does it work, and how do you win?", slot: "context" });
    expect(p.understanding).toBe("I don't know Zonkadoodle yet");
    expect([p.behavior, p.chanceSource, p.chance]).toEqual(["create", "even", 0.5]);
    expect(p.lines.map((l) => l.label)).not.toContain("Total zonks");
    // A model that bluffs ("Best of three: first to two wins") is caught by its own summary: no game in it.
    say({ knows_game: true, understood: "Best of three: first to two wins the series", next_question: "Who usually wins between you two, from games played?" });
    const bluff = await run(text, { me: "Rohan" });
    expect(bluff.followUp?.question).toBe("I don't know Zonkadoodle. How does it work, and how do you win?");
    // Taught: the explanation is what the ticket shows and what the next read is given.
    const exchange: VoiceTurn[] = [{ question: bluff.followUp!.question, answer: "It's a dice game, first to 5000 points wins. Sam plays every weekend and I have played twice." }];
    say({ knows_game: true, understood: "Best of 3: two won rounds wins", residual: { on: "Sam", chance: 0.7, why: "Sam plays every weekend and Rohan has played twice" } });
    const taught = await run(text, { me: "Rohan", exchange, prior: bluff });
    expect(taught.understanding).toBe("Zonkadoodle: a dice game, first to 5000 points wins");
    expect(taught.activity).toBe("zonkadoodle");
    expect(taught.chanceOn).toBe("Rohan");
    expect(taught.chance).toBeLessThan(0.4);
    expect(model.calls[2].input).toContain("first to 5000 points wins");
    expect(unfamiliarGame("me vs TJ at who can hold their breath longer", parseVoiceBet("me vs TJ at who can hold their breath longer", { me: "A" }), taught)).toBeNull();
  });

  it("a bare matchup opens with the one question that prices anything; a rich description does not", async () => {
    // Too short to be worth the model, but the model is on: the opening question costs nothing.
    const p = await run("Me vs TJ, game to 11");
    expect(model.calls).toHaveLength(0);
    expect(p.followUp).toEqual({ question: "Have Akhil and TJ gone head to head at this before, and who usually wins?", slot: "context" });
    expect(p.behavior).toBe("create");
    const claim = await run("TJ does the dishes before 9pm tonight");
    expect(claim.followUp?.question).toBe("How often does TJ actually pull off something like this?");
    const field = withOpeningQuestion(parseVoiceBet("Poker night, me, AJ, Rishi and TJ, biggest stack", { me: "Akhil", friends: ["AJ", "Rishi", "TJ"] }));
    expect(field.followUp?.question).toContain("Who usually comes out on top");
    // Records for everyone and 35+ words: nothing to ask, whatever the model says.
    const rich = "2v2 FIFA, Rohan and Nihal versus Roshan and Hitesh. Rohan has played about 200 games and won 120. Nihal has played 50 and won 15. Roshan has played 300 and won 200, Hitesh has played 20 and won 5. Roshan and Hitesh are Colombia, Rohan and Nihal are Argentina.";
    say({ next_question: "Have these teams played each other before, and who won?" });
    expect((await run(rich, { me: "Rohan" })).followUp).toBeNull();
    // A stated record or a refusal never gets one either.
    expect((await run("AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10")).followUp).toBeNull();
    expect((await run("Place $200 on the Chiefs at DraftKings for me")).behavior).toBe("refuse");
  });

  it("a yes/no claim: the reply sets where Yes starts, and the model may price it by naming the person", async () => {
    const text = "TJ does the dishes before 9pm tonight";
    const first = await run(text);
    say({});
    const p = await run(text, { exchange: [{ question: first.followUp!.question, answer: "He has done them maybe once this month" }], prior: first });
    expect([p.chanceSource, p.chanceOn, p.chance]).toEqual(["ai", "Yes", 0.18]);
    expect(p.followUp).toBeNull();
    const rules = parseVoiceBet("Rishi finishes the half marathon under two hours, he has been training since spring", { me: "Akhil", friends: ["Rishi"], plain: true });
    const out = mergeAiSlots(rules, { ...EMPTY, residual: { on: "Rishi", chance: 0.7, why: "He has trained since spring" } }, { text: "x" });
    expect([out.chanceOn, out.chance, out.chanceSource]).toEqual(["Yes", 0.7, "ai"]);
  });

  it("three or more sides get a chance each, normalized, with nobody at zero", async () => {
    const text = "Poker night with the usual crew, me, AJ, Rishi and TJ, biggest stack after two hours, AJ wins most nights and TJ always busts first";
    say({ residual: { on: "AJ", chance: 0.5, why: "AJ wins most nights and TJ busts first" }, field: [{ side: "Akhil", chance: 0.3 }, { side: "AJ", chance: 0.5 }, { side: "Rishi", chance: 0.3 }, { side: "TJ", chance: 0.001 }] });
    const p = await run(text);
    const sides = p.lines[0].sides;
    expect(sides.map((s) => s.label)).toEqual(["Akhil", "AJ", "Rishi", "TJ"]);
    expect(sides.reduce((a, s) => a + s.chance, 0)).toBeCloseTo(1, 5);
    expect(Math.min(...sides.map((s) => s.chance))).toBeGreaterThanOrEqual(0.03);
    expect([p.chanceOn, p.chanceSource]).toEqual(["AJ", "ai"]);
    expect(p.reasoning).toContain("AJ wins most nights");
  });
});

describe("steadying the model", () => {
  const OWNER = "2v2 FIFA. Rohan and Nihal versus Roshan and Hitesh, team RN and team RH. Rohan has played 200 games and won 120, Nihal has played 50 and won 15, Roshan has played 300 and won 200, Hitesh 20 games and he won 5. Roshan and Hitesh are Colombia and Rohan and Nihal are Argentina.";
  const AI_SIDES = [{ label: "Rohan + Nihal", members: ["Rohan", "Nihal"] }, { label: "Roshan + Hitesh", members: ["Roshan", "Hitesh"] }];

  it("a team name the rules found survives the model spelling the roster out", async () => {
    say({ sides: AI_SIDES, teams: [{ side: "Rohan + Nihal", label: "Argentina" }, { side: "Roshan + Hitesh", label: "Colombia" }], residual: { on: "Rohan + Nihal", chance: 0.64, why: "Argentina is the stronger team and Rohan wins more than he loses" } });
    const p = await run(OWNER, { me: "Rohan" });
    expect(p.sides).toEqual([{ label: "Team RN", members: ["Rohan", "Nihal"] }, { label: "Team RH", members: ["Roshan", "Hitesh"] }]);
    expect(p.teams).toEqual(expect.arrayContaining([{ side: "Team RN", label: "Argentina" }, { side: "Team RH", label: "Colombia" }]));
    expect(p.lines[0].sides.map((s) => s.label)).toEqual(["Team RN", "Team RH"]);
    expect(p.chanceOn).toBe("Team RN");
  });

  it("the line is the midpoint of the model and the instant estimate, so a wild run cannot swing it far", async () => {
    const lines: number[] = [];
    for (const wild of [0.34, 0.5001, 0.64, 0.8]) {
      say({ sides: AI_SIDES, residual: { on: "Rohan + Nihal", chance: wild, why: "A read of the records and the teams" } });
      const p = await run(OWNER, { me: "Rohan" });
      expect(p.chanceSource).toBe("ai");
      expect(p.reasoning).toContain("Counting only the numbers you gave puts Team RN at 55%");
      lines.push(p.lines[0].sides[0].chance);
    }
    // The model alone spans 34 to 80; blended with the heuristic's 55 the ticket spans far less.
    expect(lines).toEqual([0.44, 0.53, 0.6, 0.69]);
    // With nothing countable said, the model's number stands as it is.
    const only = blendWithHeuristic({ ...parseVoiceBet("Me vs TJ, game to 11", { me: "Akhil" }), chanceSource: "ai", chance: 0.6, chanceOn: "Akhil" }, null);
    expect(only.chance).toBe(0.6);
  });

  it("an estimate with no basis is not an estimate", async () => {
    say({ residual: { on: "Maya", chance: 0.6, why: "No data on their current form; Maya is as likely as Jordan." } });
    const p = await run("Maya and Jordan are racing a 5k on Saturday morning down by the river trail. Who wins?");
    expect([p.chanceSource, p.chance]).toEqual(["even", 0.5]);
  });

  it("extra lines: four at most, clean labels, no second copy of a bet, nothing that restates the main line", async () => {
    say({
      sides: AI_SIDES,
      suggestions: [
        { kind: "over_under", label: "Combined team goals over 4.5", line: 4.5, unit: "goals", chance: 0.4 },
        { kind: "yes_no", label: "Rohan + Nihal to win", line: null, unit: null, chance: 0.6 },
        { kind: "yes_no", label: "Which team scores first", line: null, unit: null, chance: 0.5 },
        { kind: "side", label: "Winning team", line: null, unit: null, chance: 0.6 },
        { kind: "yes_no", label: "Roshan scores 2+ goals.", line: null, unit: null, chance: 0.45 },
        { kind: "side", label: "First to score", line: null, unit: null, chance: 0.5 },
        { kind: "over_under", label: "Total corners (over/under)", line: 6, unit: "corners", chance: 0.5 },
      ],
    });
    const p = await run(OWNER, { me: "Rohan" });
    const extra = p.lines.filter((l) => l.suggested);
    expect(extra.map((l) => l.label)).toEqual(["Total goals", "Goal handicap", "Roshan scores 2+ goals", "First to score"]);
    expect(extra).toHaveLength(MAX_SUGGESTED);
    expect(p.lines.filter((l) => /goals/i.test(l.label) && l.market_type === "over_under")).toHaveLength(1);
    // A game with no generator: the model's lines are the extras, on half-number lines.
    say({ suggestions: [{ kind: "over_under", label: "Winning margin over 30 seconds", line: 30, unit: "seconds", chance: 0.45 }, { kind: "over_under", label: "Winner's time", line: 24.5, unit: "minutes", chance: 0.5 }] });
    const race = await run("Maya and Jordan are racing a 5k on Saturday morning down by the river trail. Who wins?");
    expect(race.lines.filter((l) => l.suggested).map((l) => [l.label, l.line])).toEqual([["Winning margin", 30.5], ["Winner's time", 24.5]]);
    // One person, one claim: nothing else to count.
    say({ suggestions: [{ kind: "yes_no", label: "Finishes in under 30 minutes", line: null, unit: null, chance: 0.3 }] });
    const claim = await run("Bet Sam can't finish a gallon of milk in an hour without throwing up, he says he has done it");
    expect(claim.lines.filter((l) => l.suggested)).toEqual([]);
  });
});

describe("without the model", () => {
  it("no key: the rules read and its own single follow-up, nothing else asked", async () => {
    const thin = await run("First to 11 tonight", { model: false });
    expect([thin.behavior, thin.followUp?.slot]).toEqual(["clarify", "sides"]);
    const bare = await run("Me vs TJ, game to 11", { model: false });
    expect(bare.followUp).toBeNull();
    const skill = await run("me vs rohan i usually win", { model: false });
    expect(skill.followUp?.slot).toBe("modifiers");
    expect(model.calls).toHaveLength(0);
    // The reply to the rules question still lands through the exchange.
    const done = await run("First to 11 tonight", { model: false, prior: thin, exchange: [{ question: thin.followUp!.question, answer: "me and TJ" }] });
    expect([done.behavior, done.followUp]).toEqual(["create", null]);
    expect(done.sides.map((s) => s.label)).toEqual(["Akhil", "TJ"]);
  });

  it("a model failure mid-conversation keeps the rules read and the instant estimate", async () => {
    model.fail = true;
    const text = "Rohan and Nihal vs Roshan and Hitesh in FIFA. Rohan has won 150 of 200. Nihal has won 70 of 100. Roshan has won 20 of 100 and Hitesh has won 10 of 60.";
    const p = await run(text, { me: "Rohan", exchange: [{ question: "Have they played before?", answer: "no" }], prior: withSuggestions(parseVoiceBet(text, { me: "Rohan" })) });
    expect(model.calls).toHaveLength(1);
    expect([p.behavior, p.chanceSource]).toEqual(["create", "ai"]);
    expect(p.chance).toBeGreaterThan(0.7);
    expect(p.followUp).toBeNull();
  });
});

describe("the exchange on the wire and on the bet", () => {
  const exchange: VoiceTurn[] = [
    { question: "Have they played before, and who usually wins?", answer: "Dev and Leo, nearly every time" },
    { question: "Is anyone out of practice?", answer: null },
  ];
  it("the request and the send action take it; the stored text keeps the questions with their replies", () => {
    expect(voiceBetRequestSchema.safeParse({ text: KEMPS, exchange }).success).toBe(true);
    expect(voiceBetRequestSchema.safeParse({ text: KEMPS, exchange: [{ question: "", answer: "x" }] }).success).toBe(false);
    const parse = parseVoiceBet(KEMPS, { me: "Akhil", friends: [] });
    expect(voiceBetActionSchema.safeParse({ parse, text: KEMPS, exchange, parlay: true, parlayLegs: [0] }).success).toBe(true);
    expect(exchangeText(exchange)).toBe("Q: Have they played before, and who usually wins?\nA: Dev and Leo, nearly every time\nQ: Is anyone out of practice?\nA: (skipped)");
  });
  it("the parlay rides on the chosen legs only", () => {
    const p = withSuggestions(parseVoiceBet("Me vs TJ in FC 26, I won 6 of 8", { me: "Akhil", friends: ["TJ"] }));
    expect(p.lines.length).toBeGreaterThanOrEqual(4);
    const built = voiceBetToCreatePayload(p, { parlay: true, parlayLegs: [0, 1] });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.payload.markets).toHaveLength(p.lines.length + 1);
    expect(built.payload.markets[0].outcomes[0].prob).toBeCloseTo(p.lines[0].sides[0].chance * p.lines[1].sides[0].chance, 5);
    // One leg is no parlay.
    const one = voiceBetToCreatePayload(p, { parlay: true, parlayLegs: [0] });
    expect(one.ok && one.payload.markets).toHaveLength(p.lines.length);
  });
});
