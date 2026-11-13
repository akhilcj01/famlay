import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * QA P1 (team/qa/last-run.md, cold-start): a catalog tile ("Dishwasher unloaded before leaving")
 * stopped at the model's clarify "Who is the other side?" and never reached Send. Every tile the
 * cold start can show, and every catalog chip, must land on a Send-ready tile with no question in
 * <= 3 taps. This walks the same path the UI takes, with the model mocked (no network):
 *   tap 1  tile href (/new?t={id}&go=1) -> /new resolves the catalog prompt -> /api/parse template
 *          mode (templatePromptFor + parseCatalogTemplate) -> an editable bet preview
 *   tap 2  "Send to group": the Wizard's createBetAction payload validates (createBetSchema)
 *   tap 3  only with zero groups: "Create group and send" or Copy link in the share sheet
 */
const sdk = vi.hoisted(() => ({
  create: (async () => {
    throw new Error("no reply configured");
  }) as (body: Record<string, unknown>) => Promise<unknown>,
  calls: 0,
}));

vi.mock("openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("openai")>();
  class FakeOpenAI {
    responses = {
      create: (body: Record<string, unknown>) => {
        sdk.calls++;
        return sdk.create(body);
      },
    };
  }
  return { ...real, default: FakeOpenAI, OpenAI: FakeOpenAI };
});
vi.mock("@/lib/env", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/env")>();
  return { ...real, env: () => ({ ...real.env(), OPENAI_MODEL: "gpt-5-nano" }) };
});

const { parseCatalogTemplate } = await import("@/lib/ai/parse");
const { TRY_INSTEAD, refusal } = await import("@/lib/ai/behavior");
const { A_FRIEND, EXAMPLE_PEOPLE, catalogTemplate, defaultOtherSide, relabelBet, templateHref, templatePromptFor } = await import("@/lib/catalog-bet");
const { CATALOG, coldStartIdeas } = await import("@/lib/cold-start");
const { createBetSchema, parseResultSchema } = await import("@/lib/validation");
const { defaultStake } = await import("@/lib/stakes");

type ParseResult = Awaited<ReturnType<typeof parseCatalogTemplate>>;

const ME = "zoe";

/** Every template the cold start can put on screen: each hour of two weeks, across the year, with and without an invite category. */
function coldStartIds(): Set<string> {
  const ids = new Set<string>();
  const invites = [null, "sports", "video_games", "board_games", "eating", "chores", "fitness", "dares", "other"];
  for (const month of [0, 2, 4, 6, 8, 10]) {
    for (let day = 0; day < 14; day++) {
      for (let hour = 0; hour < 24; hour++) {
        const now = new Date(Date.UTC(2026, month, 1 + day, hour, 30));
        for (const inviteCategory of invites) for (const count of [3, 5]) for (const idea of coldStartIdeas({ now, inviteCategory, count })) ids.add(idea.id);
      }
    }
  }
  return ids;
}

/** Tap 1: what the tile's link resolves to on /new (the catalog prompt for ?t=). */
function tapTile(id: string): { templateId: string; prompt: string } {
  const url = new URL(templateHref(id), "http://localhost");
  expect(url.pathname).toBe("/new");
  expect(url.searchParams.get("go")).toBe("1");
  const t = catalogTemplate(url.searchParams.get("t"));
  expect(t, id).not.toBeNull();
  return { templateId: t!.id, prompt: t!.prompt };
}

/** The bet preview is Send-ready: a bet (never clarify/refuse) the Wizard can post as is. */
function expectSendReady(r: ParseResult, label: string, otherSide: string) {
  expect(r.behavior, `${label}: ${JSON.stringify(r).slice(0, 300)}`).toBe("bet");
  if (r.behavior !== "bet") return;
  expect(parseResultSchema.safeParse(JSON.parse(JSON.stringify(r))).success, label).toBe(true);
  expect(r.markets.length, label).toBeGreaterThan(0);
  for (const m of r.markets) expect(m.outcomes.length, `${label} ${m.label}`).toBeGreaterThanOrEqual(2);
  // Example people never leak: they became the user, the other side, or "Friend N".
  const shown = [r.title, ...r.participants, ...r.markets.flatMap((m) => [m.label, ...m.outcomes.map((o) => o.label)])].join(" | ");
  for (const n of EXAMPLE_PEOPLE) if (n !== otherSide) expect(new RegExp(`(?<![\\p{L}])${n}(?![\\p{L}])`, "u").test(shown), `${label} still shows ${n}: ${shown}`).toBe(false);
  // Tap 2: Send. This is exactly what Wizard.send() hands to createBetAction.
  const { stakeType, stakeAmount } = defaultStake();
  const payload = {
    title: r.title,
    input: r.input,
    markets: r.markets.map((m) => ({ ...m, dist: undefined, line: m.line ?? null })),
    why: r.why,
    research: r.research ?? null,
    source: r.source,
    category: r.category,
    stakeType,
    stakeAmount,
    vig: 0,
    groupId: null,
    settleMode: "CREATOR",
    lineMode: "APPROVAL",
  };
  const ok = createBetSchema.safeParse(payload);
  expect(ok.success, `${label}: ${ok.success ? "" : JSON.stringify(ok.error.issues).slice(0, 300)}`).toBe(true);
}

const ALL_IDS = CATALOG.map((t) => t.id);
const COLD = coldStartIds();
const KEY = process.env.OPENAI_API_KEY;

describe("catalog tiles never ask a question", () => {
  it("cold start shows only catalog templates, and many of them", () => {
    expect(COLD.size).toBeGreaterThanOrEqual(15);
    for (const id of COLD) expect(ALL_IDS, id).toContain(id);
    // The P1 tile is one of them (weekday mornings).
    expect(COLD).toContain("chores-dishwasher-unloaded-morning");
  });

  it("other side: exactly one other member -> them; otherwise 'A friend'", () => {
    expect(defaultOtherSide(["Maya"])).toBe("Maya");
    expect(defaultOtherSide(["Maya", "Maya"])).toBe("Maya");
    expect(defaultOtherSide(["Maya", "TJ"])).toBe(A_FRIEND);
    expect(defaultOtherSide([])).toBe(A_FRIEND);
    expect(defaultOtherSide(null)).toBe(A_FRIEND);
  });

  describe("rules path (no model)", () => {
    for (const id of ALL_IDS) {
      it(`${id}${COLD.has(id) ? " (cold start)" : ""}: tile -> Send in <= 3 taps`, async () => {
        let taps = 0;
        const { templateId, prompt } = tapTile(id);
        taps++;
        expect(templatePromptFor(templateId, prompt, { me: ME })).toBe(prompt);
        const r = await parseCatalogTemplate(prompt, { me: ME, friends: [], otherSide: A_FRIEND, userId: null, useAi: false });
        expectSendReady(r, id, A_FRIEND);
        taps++; // Send
        taps++; // zero groups: "Create group and send" or Copy link
        expect(taps).toBeLessThanOrEqual(3);
      });
    }
  });

  describe("model path: the model asks a question or refuses on every call", () => {
    beforeAll(() => {
      process.env.OPENAI_API_KEY = "test-key-not-real";
    });
    afterAll(() => {
      process.env.OPENAI_API_KEY = KEY;
    });
    const EMPTY = { refuse_category: null, question: null, options: [], title: "", category: "other", participants: [], markets: [], why: [], sources: [] };
    const asks = { ...EMPTY, behavior: "clarify", question: "Who is the other side?", options: ["TJ", "Rishi"] };
    const balks = { ...EMPTY, behavior: "refuse", refuse_category: "nonconsent" };
    const reply = (json: unknown) => ({ status: "completed", output: [], output_text: JSON.stringify(json), usage: { input_tokens: 10, output_tokens: 10 } });

    for (const id of [...COLD]) {
      it(`${id}: a model clarify still lands on Send, with the group's one other member as the other side`, async () => {
        sdk.create = async () => reply(asks);
        const { prompt } = tapTile(id);
        const r = await parseCatalogTemplate(prompt, { me: ME, friends: ["Maya"], otherSide: defaultOtherSide(["Maya"]), userId: null, useAi: true, ai: { noCache: true, noDailyCap: true } });
        expectSendReady(r, id, "Maya");
      });
    }

    it("the P1 prompt with a model clarify and a model refusal: a Yes/No bet, no question", async () => {
      for (const answer of [asks, balks]) {
        sdk.calls = 0;
        sdk.create = async () => reply(answer);
        const { prompt } = tapTile("chores-dishwasher-unloaded-morning");
        const r = await parseCatalogTemplate(prompt, { me: ME, friends: [], otherSide: A_FRIEND, userId: null, useAi: true, ai: { noCache: true, noDailyCap: true } });
        expectSendReady(r, "dishwasher", A_FRIEND);
        expect(sdk.calls).toBeGreaterThan(0); // the model really was asked (and overruled)
        if (r.behavior === "bet") expect(r.markets[0].outcomes.map((o) => o.label)).toEqual(["Yes", "No"]);
      }
    });
  });

  it("names the other side on a head-to-head template, and the user on their own side", async () => {
    const { prompt } = tapTile("eat-burrito-speed"); // "AJ vs Rishi, who finishes the burrito faster, O/U 4.5 minutes"
    const r = await parseCatalogTemplate(prompt, { me: ME, friends: [], otherSide: "Maya", userId: null, useAi: false });
    expect(r.behavior).toBe("bet");
    if (r.behavior !== "bet") return;
    expect(r.participants).toEqual(expect.arrayContaining([ME, "Maya"]));
    expect(r.markets[0].outcomes.map((o) => o.label)).toEqual([ME, "Maya"]);
    expect(r.markets.find((m) => m.kind === "total")?.line).toBe(4.5);
    // Renaming the chip relabels every surface (the Wizard does this client-side).
    const renamed = relabelBet(r, { Maya: "Jordan" });
    expect(renamed.markets[0].outcomes.map((o) => o.label)).toEqual([ME, "Jordan"]);
    expect(renamed.participants).toContain("Jordan");
  });

  it("fc26-career-match: people are the sides, Brighton is only a club label (PRD 6.2)", async () => {
    const { prompt } = tapTile("fc26-career-match");
    expect(prompt).toContain("(Brighton)");
    const r = await parseCatalogTemplate(prompt, { me: ME, friends: [], otherSide: "Maya", userId: null, useAi: false });
    expect(r.behavior).toBe("bet");
    if (r.behavior !== "bet") return;
    expect(r.participants).toEqual([ME, "Maya"]);
    const winner = r.markets.find((m) => m.kind === "moneyline")!;
    expect(winner.outcomes.map((o) => o.label)).toEqual([ME, "Maya"]);
    // No club is ever a participant or a side of any market.
    const sides = [...r.participants, ...r.markets.flatMap((m) => m.outcomes.map((o) => o.label))];
    for (const club of ["Brighton", "Liverpool"]) expect(sides).not.toContain(club);
  });

  it("'Try instead' chips (catalog ids) run in template mode too", async () => {
    for (const [category, ideas] of Object.entries(TRY_INSTEAD)) {
      for (const idea of ideas) {
        const ctx = { me: ME, friends: ["Maya"] };
        const text = idea.prompt.replaceAll("{f}", "Maya").replaceAll("{me}", ME);
        const prompt = templatePromptFor(idea.id, text, ctx);
        expect(prompt, `${category}/${idea.id}`).toBe(text);
        const r = await parseCatalogTemplate(prompt!, { ...ctx, otherSide: A_FRIEND, userId: null, useAi: false });
        expectSendReady(r, `${category}/${idea.id}`, "Maya");
      }
    }
    // The refusal's own chip resolves to the same template prompt.
    const ref = refusal("nonconsent", "x", { me: ME, friends: ["Maya"] });
    expect(templatePromptFor(ref.tryInsteadId!, ref.tryInstead, { me: ME, friends: ["Maya"] })).toBe(ref.tryInstead);
  });

  /**
   * Every catalog tile that states more than one market keeps all of them in the draft a model
   * timeout falls back to (DIRECTION §4.11). On timeout parseBet returns exactly the rules draft
   * (tests/ai-fallback.test.ts proves that with the model mocked to time out), so this checks the
   * rules path for each tile. Each entry: a market matched by kind + label, optional line and sides.
   */
  describe("multi-market tiles keep every stated market on AI timeout (rules draft)", () => {
    type Want = { kind?: string; label?: RegExp; line?: number; sides?: string[] };
    const STATED: Record<string, Want[]> = {
      "fc26-corners-cards": [{ kind: "total", label: /corners/i, line: 8.5 }, { kind: "prop", label: /red card/i, sides: ["Yes", "No"] }, { kind: "moneyline", sides: [ME, A_FRIEND] }],
      "fc26-both-teams-score": [{ label: /both teams score/i, sides: ["Yes", "No"] }, { kind: "total", line: 3.5 }],
      "fc26-clubs-1v1": [{ kind: "moneyline", sides: [`${ME} (BAR)`, `${A_FRIEND} (RMA)`] }, { kind: "total", line: 3.5 }],
      "fc26-ultimate-team": [{ kind: "moneyline", sides: [ME, A_FRIEND] }, { kind: "total", line: 3.5 }],
      "watch-soccer-match": [{ kind: "winner", sides: ["City", "Draw", "Arsenal"] }, { kind: "total", line: 2.5 }, { label: /both teams score/i, sides: ["Yes", "No"] }],
      "watch-nfl-game": [{ kind: "moneyline", sides: ["Cowboys", "Eagles"] }, { kind: "total" }],
      "watch-nba-game": [{ label: /spread/i, line: -3.5 }, { kind: "total", line: 224.5 }],
      "pickup-threes-makes-out-of-20": [{ kind: "moneyline", sides: [ME, A_FRIEND] }, { kind: "total", line: 15.5 }],
      "pickup-5v5-full-court": [{ kind: "moneyline", sides: ["shirts", "skins"] }, { kind: "total", line: 28.5 }],
      "eat-burrito-speed": [{ kind: "moneyline", sides: [ME, A_FRIEND] }, { kind: "total", line: 4.5 }],
      "drink-smoothie-speed": [{ kind: "moneyline", sides: [ME, A_FRIEND] }, { kind: "total", line: 5.5 }],
      "catan-four-player": [{ kind: "winner" }, { kind: "total", line: 75.5 }],
      "codenames-team-game": [{ label: /our team wins/i, sides: ["Yes", "No"] }, { kind: "total", line: 8.5 }],
      "league-of-legends-game": [{ label: /^we win$/i, sides: ["Yes", "No"] }, { kind: "total", line: 32.5 }],
      "fortnite-duos-placement": [{ label: /top 10/i, sides: ["Yes", "No"] }, { kind: "total", line: 4.5 }],
      "flag-football-touchdowns": [{ label: new RegExp(`^${ME} throws at least one$`), sides: ["Yes", "No"] }, { kind: "total", line: 5.5 }],
      "trivia-geoguessr-round": [{ label: new RegExp(`^${ME} beats ${A_FRIEND}'s score$`), sides: ["Yes", "No"] }, { kind: "total", line: 18500.5 }],
      "fitness-steps-today": [{ label: /10000 steps/, sides: ["Yes", "No"] }, { kind: "total", line: 11500.5 }],
    };
    const matches = (m: { kind: string; label: string; line?: number | null; outcomes: { label: string }[] }, w: Want) =>
      (!w.kind || m.kind === w.kind) && (!w.label || w.label.test(m.label)) && (w.line == null || m.line === w.line) && (!w.sides || JSON.stringify(m.outcomes.map((o) => o.label)) === JSON.stringify(w.sides));

    for (const [id, wants] of Object.entries(STATED)) {
      it(`${id}: ${wants.length} stated markets`, async () => {
        const { prompt } = tapTile(id);
        const r = await parseCatalogTemplate(prompt, { me: ME, friends: [], otherSide: A_FRIEND, userId: null, useAi: false });
        expectSendReady(r, id, A_FRIEND);
        if (r.behavior !== "bet") return;
        const shown = r.markets.map((m) => `${m.kind}:${m.label}@${m.line}[${m.outcomes.map((o) => o.label).join("/")}]`).join(" ; ");
        for (const w of wants) expect(r.markets.some((m) => matches(m, w)), `${id} is missing ${JSON.stringify({ ...w, label: w.label?.source })}: ${shown}`).toBe(true);
      });
    }

    it("every tile with a stated O/U keeps that exact line", async () => {
      const { extractStatedLines } = await import("@/lib/nl/lines");
      for (const t of CATALOG) {
        const totals = extractStatedLines(t.prompt).filter((l) => l.type === "total");
        if (!totals.length) continue;
        const r = await parseCatalogTemplate(t.prompt, { me: ME, friends: [], otherSide: A_FRIEND, userId: null, useAi: false });
        if (r.behavior !== "bet") throw new Error(`${t.id}: ${r.behavior}`);
        for (const l of totals) expect(r.markets.some((m) => m.kind === "total" && m.line === l.line), `${t.id}: O/U ${l.line}`).toBe(true);
      }
    });
  });

  it("edited text is not a template: the composer parses it normally", () => {
    expect(templatePromptFor("chores-dishwasher-unloaded-morning", "Dishwasher is unloaded before I leave for work, vs him", { me: ME })).toBeNull();
    expect(templatePromptFor("not-a-template", "anything", { me: ME })).toBeNull();
  });
});
