import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The real AI path (lib/ai/openai.ts aiJsonOutcome + lib/ai/parse.ts parseBet) with the OpenAI SDK
 * itself mocked: no network and no real key. The fake client either times out the way the SDK
 * does (rejects with APIConnectionTimeoutError once the per-request `timeout` passes), throws at
 * once, or answers with a fixed JSON reply.
 */
const sdk = vi.hoisted(() => ({
  create: (async () => {
    throw new Error("no reply configured");
  }) as (body: Record<string, unknown>, opts: { timeout?: number; signal?: AbortSignal }) => Promise<unknown>,
  bodies: [] as Record<string, unknown>[],
  model: "gpt-5-nano",
}));

vi.mock("openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("openai")>();
  class FakeOpenAI {
    responses = {
      create: (body: Record<string, unknown>, opts: { timeout?: number; signal?: AbortSignal } = {}) => {
        sdk.bodies.push(body);
        return sdk.create(body, opts);
      },
    };
  }
  return { ...real, default: FakeOpenAI, OpenAI: FakeOpenAI };
});

vi.mock("@/lib/env", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/env")>();
  return { ...real, env: () => ({ ...real.env(), OPENAI_MODEL: sdk.model }) };
});

const { APIConnectionTimeoutError } = await import("openai");
const { parseBet, PARSE_BUDGET_MS } = await import("@/lib/ai/parse");
const { aiJsonOutcome } = await import("@/lib/ai/openai");
const { parseResultSchema } = await import("@/lib/validation");
const { webSearchAllowed } = await import("@/lib/ai/models");
const { research } = await import("@/lib/ai/research");
type ParseResult = Awaited<ReturnType<typeof parseBet>>;

const ctx = {
  me: "Akhil",
  friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"],
  userId: null,
  useAi: true,
  ai: { noCache: true, noDailyCap: true },
};

/** Hangs until the SDK's own per-request timeout fires, then rejects like the real client. */
const hangThenTimeout = (_body: Record<string, unknown>, opts: { timeout?: number; signal?: AbortSignal }) =>
  new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(new APIConnectionTimeoutError()), opts.timeout ?? 600_000);
    opts.signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new Error("aborted"));
    });
  });

const reply = (json: unknown) => async () => ({ status: "completed", output: [], output_text: JSON.stringify(json), usage: { input_tokens: 10, output_tokens: 10 } });

const KEY = process.env.OPENAI_API_KEY;
beforeEach(() => {
  process.env.OPENAI_API_KEY = "test-key-not-real"; // aiEnabled() only checks presence; the SDK is fake
  sdk.bodies = [];
  sdk.model = "gpt-5-nano";
});
afterEach(() => {
  process.env.OPENAI_API_KEY = KEY;
  vi.useRealTimers();
});

/** Run parseBet with a hanging client; fake timers jump past the 10s parse budget. */
async function parseWithTimeout(text: string): Promise<ParseResult> {
  vi.useFakeTimers();
  sdk.create = hangThenTimeout;
  const p = parseBet(text, ctx);
  await vi.advanceTimersByTimeAsync(PARSE_BUDGET_MS + 2_000);
  return p;
}

const bet = (r: ParseResult) => {
  expect(r.behavior).toBe("bet");
  if (r.behavior !== "bet") throw new Error(`expected a bet, got ${JSON.stringify(r)}`);
  expect(parseResultSchema.safeParse(JSON.parse(JSON.stringify(r))).success).toBe(true);
  return r;
};
/** A rules-parser draft: every market is tagged math, which the composer tile shows as "Model line". */
const isModelLineDraft = (r: Extract<ParseResult, { behavior: "bet" }>) => {
  expect(r.source).toBe("math");
  expect(r.markets.length).toBeGreaterThan(0);
  expect(r.markets.every((m) => m.oddsSource === "math")).toBe(true);
};

// Prompts copied from team/research/ai-eval-set.json (v1.1); checked against the file below when present.
const EVAL = {
  "eval-004": "3v3 after work, our team vs Akhil's, game to 15, we are bigger",
  "eval-024": "How many pizza slices can I finish in 10 minutes, O/U 3.5, Maya takes the over",
  "eval-028": "trash taken out by 10pm, yes or no, I always forget",
  "eval-037": "rideshare wait after I request, O/U 6.5 minutes",
} as const;

describe("AI timeout / failure -> editable 'Model line' draft that keeps every stated number", () => {
  it("the hanging client really times out inside the parse budget (and is reported as a timeout)", async () => {
    vi.useFakeTimers();
    sdk.create = hangThenTimeout;
    const started = Date.now();
    const p = aiJsonOutcome({ kind: "t", instructions: "x", input: "y", schemaName: "s", schema: {}, parse: (v) => v, deadline: started + PARSE_BUDGET_MS, noCache: true });
    await vi.advanceTimersByTimeAsync(PARSE_BUDGET_MS + 2_000);
    expect(await p).toEqual({ ok: false, reason: "timeout" });
  });

  it("eval-024: O/U 3.5 survives the timeout", async () => {
    const r = bet(await parseWithTimeout(EVAL["eval-024"]));
    isModelLineDraft(r);
    const totals = r.markets.filter((m) => m.kind === "total");
    expect(totals.map((m) => m.line)).toEqual([3.5]);
    expect(totals[0].outcomes.map((o) => o.label)).toEqual(["Over 3.5", "Under 3.5"]);
    // the other stated number (10 minutes) stays in the question; Maya is a bettor, the eater is the user
    expect(r.title).toContain("10 minutes");
    expect(r.participants).toContain("Akhil");
    expect(sdk.bodies.length).toBeGreaterThan(0); // the model really was called
  });

  it("eval-004: team sides and 'game to 15' survive the timeout", async () => {
    const r = bet(await parseWithTimeout(EVAL["eval-004"]));
    isModelLineDraft(r);
    expect(r.participants).toEqual(["Our team", "Akhil's team"]);
    const ml = r.markets[0];
    expect(ml.kind).toBe("moneyline");
    expect(ml.outcomes.map((o) => o.label)).toEqual(["Our team", "Akhil's team"]);
    expect(ml.outcomes[0].prob).toBeGreaterThanOrEqual(0.5); // "we are bigger"
    expect(r.title).toContain("game to 15");
    expect(r.title).toContain("3v3");
  });

  it("eval-028: yes/no with the 10pm deadline survives the timeout", async () => {
    const r = bet(await parseWithTimeout(EVAL["eval-028"]));
    isModelLineDraft(r);
    expect(r.markets).toHaveLength(1);
    const m = r.markets[0];
    expect(m.kind).toBe("prop");
    expect(m.outcomes.map((o) => o.label)).toEqual(["Yes", "No"]);
    expect(m.outcomes[1].prob).toBeGreaterThan(m.outcomes[0].prob); // "I always forget" leans No
    expect(r.title).toContain("10pm");
  });

  it("eval-037: O/U 6.5 minutes survives the timeout", async () => {
    const r = bet(await parseWithTimeout(EVAL["eval-037"]));
    isModelLineDraft(r);
    const t = r.markets.find((m) => m.kind === "total");
    expect(t).toMatchObject({ line: 6.5, unit: "minutes" });
  });

  it("spreads, odds and counts survive: TJ -2 / Akhil +2, O/U 4.5, best of 3", async () => {
    const r = bet(await parseWithTimeout("1v1 best of 3 games to 21, TJ -2, Akhil +2, O/U 4.5 threes"));
    isModelLineDraft(r);
    const spread = r.markets.find((m) => m.key.startsWith("spread"));
    expect(spread).toMatchObject({ kind: "moneyline", line: -2 });
    expect(spread!.outcomes.map((o) => o.label)).toEqual(["TJ -2", "Akhil +2"]);
    expect(r.markets.find((m) => m.kind === "total")?.line).toBe(4.5);
    expect(r.title).toContain("best of 3");
    expect(r.title).toContain("21");
  });

  it.each([
    ["an immediate SDK timeout error", async () => Promise.reject(new APIConnectionTimeoutError())],
    ["a network error", async () => Promise.reject(new Error("ECONNRESET"))],
    ["junk output", reply({ nope: true })],
  ])("%s -> the same draft, never an error result", async (_name, create) => {
    sdk.create = create as typeof sdk.create;
    const r = bet(await parseBet(EVAL["eval-024"], ctx));
    isModelLineDraft(r);
    expect(r.markets.find((m) => m.kind === "total")?.line).toBe(3.5);
  });

  it("missing key -> the same draft, with no SDK call at all", async () => {
    process.env.OPENAI_API_KEY = "";
    for (const id of ["eval-024", "eval-028", "eval-037"] as const) {
      const r = bet(await parseBet(EVAL[id], ctx));
      isModelLineDraft(r);
    }
    expect(sdk.bodies).toHaveLength(0);
  });

  it("refusals still win over the draft when the model times out", async () => {
    const r = await parseWithTimeout("put $200 on the Chiefs moneyline at DraftKings for me");
    expect(r).toMatchObject({ behavior: "refuse", category: "sportsbook" });
    expect(sdk.bodies).toHaveLength(0);
  });
});

describe("clarify trigger: a stated line with a clear subject creates a bet (eval-037)", () => {
  const CLARIFY = {
    behavior: "clarify",
    refuse_category: null,
    question: "Whose wait, and over or under 6.5 minutes of what?",
    options: ["My rideshare wait", "TJ's rideshare wait"],
    title: "",
    category: "other",
    participants: [],
    markets: [],
    why: [],
    sources: [],
  };
  const BET = {
    ...CLARIFY,
    behavior: "bet",
    question: null,
    options: [],
    title: "Rideshare wait after Akhil requests",
    participants: ["Akhil"],
    markets: [{ label: "Wait time", kind: "total", line: 6.5, outcomes: [{ label: "Over 6.5", prob: 0.5 }, { label: "Under 6.5", prob: 0.5 }] }],
    why: ["A typical city pickup is 5-8 minutes."],
  };

  it("AI path: the model clarifies, the 'no questions' retry returns the bet", async () => {
    const replies = [CLARIFY, BET];
    sdk.create = async () => reply(replies.shift())();
    const r = bet(await parseBet(EVAL["eval-037"], ctx));
    expect(sdk.bodies).toHaveLength(2);
    expect(String(sdk.bodies[1].instructions)).toContain("do not ask another");
    expect(r.source).toBe("ai");
    expect(r.markets.find((m) => m.kind === "total")).toMatchObject({ line: 6.5 });
  });

  it("AI path: the model insists on clarifying -> the rules parser's bet with O/U 6.5", async () => {
    sdk.create = reply(CLARIFY);
    const r = bet(await parseBet(EVAL["eval-037"], ctx));
    isModelLineDraft(r);
    const t = r.markets.find((m) => m.kind === "total");
    expect(t).toMatchObject({ line: 6.5, unit: "minutes" });
    expect(t!.outcomes.map((o) => o.label)).toEqual(["Over 6.5", "Under 6.5"]);
    expect(r.participants).toEqual(["Akhil"]);
  });

  it("fallback path (timeout): O/U 6.5 bet, no question", async () => {
    const r = bet(await parseWithTimeout(EVAL["eval-037"]));
    expect(r.markets.find((m) => m.kind === "total")?.line).toBe(6.5);
  });

  it("fallback path (no key): O/U 6.5 bet, no question", async () => {
    const r = bet(await parseBet(EVAL["eval-037"], { ...ctx, useAi: false }));
    expect(r.markets.find((m) => m.kind === "total")?.line).toBe(6.5);
  });

  it.each(["the game tonight ou 15.5", "O/U 3.5", "NFL Sunday"])("no subject still clarifies: %s", async (text) => {
    sdk.create = reply({ ...CLARIFY, question: "Which game, and 15.5 of what?" });
    const r = await parseBet(text, ctx);
    expect(r.behavior).toBe("clarify");
  });

  it("the instructions tell the model a stated line plus a subject is a bet", async () => {
    sdk.create = reply(BET);
    await parseBet(EVAL["eval-037"], ctx);
    expect(String(sdk.bodies[0].instructions)).toContain("rideshare wait after I request, O/U 6.5 minutes");
  });
});

describe("eval prompts match the eval set", () => {
  const file = join(__dirname, "../team/research/ai-eval-set.json");
  it.skipIf(!existsSync(file))("prompts and expected lines are current", () => {
    const set = JSON.parse(readFileSync(file, "utf8")) as { cases: { id: string; prompt: string; expected_behavior: string; expected_parse: { markets: { line: number | null }[] } | null }[] };
    for (const [id, prompt] of Object.entries(EVAL)) {
      const c = set.cases.find((x) => x.id === id)!;
      expect(c.prompt).toBe(prompt);
      expect(c.expected_behavior).toBe("create");
    }
    expect(set.cases.find((c) => c.id === "eval-024")!.expected_parse!.markets[0].line).toBe(3.5);
    expect(set.cases.find((c) => c.id === "eval-037")!.expected_parse!.markets[0].line).toBe(6.5);
  });
});

describe("web search is never attached for gpt-5-nano (parse, odds research, the OpenAI layer)", () => {
  const hasWebTool = (b: Record<string, unknown>) => Array.isArray(b.tools) && (b.tools as { type: string }[]).some((t) => t.type === "web_search");
  const NFL_BET = {
    behavior: "bet",
    refuse_category: null,
    question: null,
    options: [],
    title: "Chiefs vs Eagles",
    category: "sports",
    participants: ["Chiefs", "Eagles"],
    markets: [{ label: "Winner", kind: "moneyline", line: null, outcomes: [{ label: "Chiefs", prob: 0.55 }, { label: "Eagles", prob: 0.45 }] }],
    why: [],
    sources: [],
  };

  it("webSearchAllowed: off for gpt-5-nano (and dated snapshots), on for other models", () => {
    for (const m of ["gpt-5-nano", "GPT-5-NANO", " gpt-5-nano-2025-08-07"]) expect(webSearchAllowed(m)).toBe(false);
    for (const m of ["gpt-5-mini", "gpt-5", "gpt-4.1-mini", "gpt-5-nanotech"]) expect(webSearchAllowed(m)).toBe(true);
  });

  it("aiJsonOutcome drops the tool (and the race) for nano even when a caller asks for it", async () => {
    sdk.create = reply({ ok: 1 });
    const r = await aiJsonOutcome({ kind: "t", instructions: "x", input: "y", schemaName: "s", schema: {}, parse: (v) => v, webSearch: true, raceWithoutWeb: true, noCache: true });
    expect(r).toMatchObject({ ok: true, webSearch: false });
    expect(sdk.bodies).toHaveLength(1);
    expect(sdk.bodies.some(hasWebTool)).toBe(false);
    expect(sdk.bodies[0]).not.toHaveProperty("tool_choice");
  });

  it("aiJsonOutcome keeps the existing web-search design for other models", async () => {
    sdk.model = "gpt-5-mini";
    sdk.create = reply({ ok: 1 });
    await aiJsonOutcome({ kind: "t", instructions: "x", input: "y", schemaName: "s", schema: {}, parse: (v) => v, webSearch: true, noCache: true });
    expect(sdk.bodies.some(hasWebTool)).toBe(true);
    expect(sdk.bodies[0].model).toBe("gpt-5-mini");
  });

  it("parse: a real pro game with nano -> one plain call, no tool, no 'search' instruction", async () => {
    sdk.create = reply(NFL_BET);
    const r = await parseBet("chiefs vs eagles sunday I take chiefs ml", ctx);
    expect(r.behavior).toBe("bet");
    expect(sdk.bodies).toHaveLength(1);
    expect(sdk.bodies[0].model).toBe("gpt-5-nano");
    expect(hasWebTool(sdk.bodies[0])).toBe(false);
    expect(String(sdk.bodies[0].instructions)).not.toContain("search for current reference odds");
  });

  it("parse: the same prompt on another model still races a web-search call", async () => {
    sdk.model = "gpt-5-mini";
    sdk.create = reply(NFL_BET);
    await parseBet("chiefs vs eagles sunday I take chiefs ml", ctx);
    expect(sdk.bodies.some(hasWebTool)).toBe(true);
    expect(sdk.bodies.some((b) => !hasWebTool(b))).toBe(true); // the plain racer
  });

  it("odds research (FC team ratings) with nano -> no tool", async () => {
    const team = (name: string) => ({ name, att: 85, mid: 84, def: 83 });
    sdk.create = reply({ teamA: team("Barcelona"), teamB: team("Real Madrid"), summary: "Close.", sources: [] });
    const input = { template: "VIDEO_GAME" as const, game: "FC 26", playerA: "Akhil", playerB: "TJ", teamA: "barcelona", teamB: "real-madrid", skill: 0 };
    const r = await research(input, null, { noCache: true, noDailyCap: true });
    expect(r).not.toBeNull();
    expect(sdk.bodies).toHaveLength(1);
    expect(hasWebTool(sdk.bodies[0])).toBe(false);
    sdk.model = "gpt-5-mini";
    sdk.bodies = [];
    await research(input, null, { noCache: true, noDailyCap: true });
    expect(sdk.bodies.some(hasWebTool)).toBe(true);
  });
});

/**
 * Cold-start tile "fc26-corners-cards" (lib/bet-catalog.json) with the model timing out: the
 * "Model line" draft keeps every market the tile states (DIRECTION §4.11): the O/U 8.5 corners
 * total AND the red-card yes/no, with people on the sides (the user and "A friend"), never clubs.
 */
describe("catalog tile on AI timeout: FC 26, O/U 8.5 corners and will there be a red card", () => {
  const FC_TILE = "FC 26, O/U 8.5 corners and will there be a red card";

  async function tileWithTimeout(id: string) {
    const { catalogTemplate, A_FRIEND } = await import("@/lib/catalog-bet");
    const { parseCatalogTemplate } = await import("@/lib/ai/parse");
    const t = catalogTemplate(id)!;
    vi.useFakeTimers();
    sdk.create = hangThenTimeout;
    const p = parseCatalogTemplate(t.prompt, { me: "Zoe", friends: [], otherSide: A_FRIEND, userId: null, useAi: true, ai: { noCache: true, noDailyCap: true } });
    await vi.advanceTimersByTimeAsync(PARSE_BUDGET_MS + 2_000);
    return { prompt: t.prompt, r: bet(await p) };
  }

  it("is the catalog's exact text", async () => {
    const { catalogTemplate } = await import("@/lib/catalog-bet");
    expect(catalogTemplate("fc26-corners-cards")?.prompt).toBe(FC_TILE);
  });

  it("keeps the corners total and the red-card yes/no, sides are people", async () => {
    const { r } = await tileWithTimeout("fc26-corners-cards");
    expect(sdk.bodies.length).toBeGreaterThan(0); // the model really was asked, and timed out
    isModelLineDraft(r);

    const totals = r.markets.filter((m) => m.kind === "total");
    expect(totals).toHaveLength(1);
    expect(totals[0].line).toBe(8.5);
    expect(totals[0].label).toMatch(/corners/i);
    expect(totals[0].label).not.toMatch(/goals/i);
    expect(totals[0].outcomes.map((o) => o.label)).toEqual(["Over 8.5", "Under 8.5"]);

    const red = r.markets.filter((m) => /red card/i.test(m.label));
    expect(red).toHaveLength(1);
    expect(red[0].outcomes.map((o) => o.label)).toEqual(["Yes", "No"]);
    expect(red[0].outcomes[0].prob).toBeLessThan(0.5); // a red card is rare: No is the favourite

    // Sides: the user and "A friend". No club, no "Opponent" placeholder, no example name.
    expect(r.participants).toEqual(["Zoe", "A friend"]);
    for (const m of r.markets.filter((x) => x.kind === "moneyline")) expect(m.outcomes.map((o) => o.label)).toEqual(["Zoe", "A friend"]);
    const shown = [r.title, ...r.participants, ...r.markets.flatMap((m) => [m.label, ...m.outcomes.map((o) => o.label)])].join(" | ");
    expect(shown).not.toMatch(/Opponent|Barcelona|Madrid|Arsenal|City|\b(AJ|Rishi|TJ|Akhil)\b/);
  });

  it("the timeout draft is exactly the rules draft (so the no-model all-tiles test covers timeouts)", async () => {
    const { parseCatalogTemplate } = await import("@/lib/ai/parse");
    const { A_FRIEND } = await import("@/lib/catalog-bet");
    for (const id of ["fc26-corners-cards", "watch-soccer-match"]) {
      const { prompt, r } = await tileWithTimeout(id);
      vi.useRealTimers();
      const rules = await parseCatalogTemplate(prompt, { me: "Zoe", friends: [], otherSide: A_FRIEND, userId: null, useAi: false });
      expect(JSON.parse(JSON.stringify(r)), id).toEqual(JSON.parse(JSON.stringify(rules)));
    }
  });
});
