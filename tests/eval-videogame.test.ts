import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Case } from "../scripts/eval";

/**
 * Chunk G (eng pass 4): FC 26 / 2K / console-game regressions from the gpt-5-nano live eval.
 *   eval-012 3/10, 013 5/10, 018 4/10, 020 5/10, 039 5/10, plus the v1.2 club-nickname cases 063-066.
 * Club nicknames ("Barca", "Spurs", "Los Blancos", "Red Devils") made FC texts route into the
 * club-vs-club Poisson template: clubs became the sides, a 1X2 market led and BTTS / alt totals /
 * "wins by 2+" were added unasked. In a video game the sides are the PEOPLE; clubs are labels.
 *
 * Every case runs the full parse pipeline (lib/ai/parse.ts parseBet, what /api/parse calls) and is
 * scored by the eval's own scorer (scripts/eval.ts scoreCase):
 *   (a) the model times out on every call (pure rules/math fallback),
 *   (b) the model answers with clubs as the sides (research ratings for FC club matches, a
 *       club-sided bet for the parse call),
 *   (c) a club-sided model bet through the AI tail (marketsFromAi + repairBet), for every case,
 *       including the ones (b) prices on the research+math path.
 * The OpenAI SDK is mocked: no network, no real key.
 */
const sdk = vi.hoisted(() => ({
  create: (async () => {
    throw new Error("no reply configured");
  }) as (body: Record<string, unknown>) => Promise<unknown>,
  bodies: [] as Record<string, unknown>[],
}));

vi.mock("openai", async (importOriginal) => {
  const real = await importOriginal<typeof import("openai")>();
  class FakeOpenAI {
    responses = {
      create: (body: Record<string, unknown>) => {
        sdk.bodies.push(body);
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

const { APIConnectionTimeoutError } = await import("openai");
const { parseBet, parseCatalogTemplate, marketsFromAi } = await import("@/lib/ai/parse");
const { asBet } = await import("@/lib/ai/behavior");
const { repairBet } = await import("@/lib/nl/repair");
const { parseResultSchema } = await import("@/lib/validation");
const { A_FRIEND } = await import("@/lib/catalog-bet");
const { scoreCase } = await import("../scripts/eval");
type ParseResult = Awaited<ReturnType<typeof parseBet>>;
type Bet = Extract<ParseResult, { behavior: "bet" }>;

// The nine cases, copied from team/research/ai-eval-set.json v1.2 (checked against it below).
const FIXTURE = JSON.parse(readFileSync(join(__dirname, "fixtures/eval-videogame-cases.json"), "utf8")) as { version: number; context: { me: string; friends: string[] }; cases: Case[] };
const ME = FIXTURE.context.me;
const CASES = Object.fromEntries(FIXTURE.cases.map((c) => [c.id, c])) as Record<string, Case>;
const IDS = ["eval-012", "eval-013", "eval-018", "eval-020", "eval-039", "eval-063", "eval-064", "eval-065", "eval-066"] as const;
type Id = (typeof IDS)[number];
const ctx = { me: ME, friends: FIXTURE.context.friends, vig: 0, userId: null, useAi: true, ai: { noCache: true, noDailyCap: true } };

const KEY = process.env.OPENAI_API_KEY;
beforeEach(() => {
  process.env.OPENAI_API_KEY = "test-key-not-real";
  sdk.bodies = [];
});
afterEach(() => {
  process.env.OPENAI_API_KEY = KEY;
});

const reply = (json: unknown) => ({ status: "completed", output: [], output_text: JSON.stringify(json), usage: { input_tokens: 10, output_tokens: 10 } });
const timeout = () => {
  sdk.create = async () => {
    throw new APIConnectionTimeoutError({ message: "timeout" });
  };
};

type AiMarket = { label: string; kind: string; line: number | null; outcomes: { label: string; prob: number }[] };
const EMPTY = { refuse_category: null, question: null, options: [], why: ["Clubs are close."], sources: [] };
const BET = (title: string, participants: string[], markets: AiMarket[]) => ({ ...EMPTY, behavior: "bet", title, category: "video_games", participants, markets });
const ml = (label: string, ...outs: [string, number][]): AiMarket => ({ label, kind: "moneyline", line: null, outcomes: outs.map(([l, prob]) => ({ label: l, prob })) });
const ou = (line: number, over = 0.5, label = `Total goals ${line}`): AiMarket => ({ label, kind: "total", line, outcomes: [{ label: `Over ${line}`, prob: over }, { label: `Under ${line}`, prob: 1 - over }] });
const yn = (label: string, yes: number): AiMarket => ({ label, kind: "prop", line: null, outcomes: [{ label: "Yes", prob: yes }, { label: "No", prob: 1 - yes }] });

/**
 * Plausible gpt-5-nano answers that treat the clubs as the sides (the failure the live eval saw),
 * with the stock soccer extras and a 1X2 draw where a cheap model tends to add them.
 */
const CLUB_SIDED: Record<Id, ReturnType<typeof BET>> = {
  "eval-012": BET("FC 26: Barca vs Madrid", ["Barcelona", "Real Madrid"], [ml("Match result", ["Barcelona", 0.42], ["Draw", 0.22], ["Real Madrid", 0.36]), ou(3.5, 0.55), yn("Both teams score", 0.7)]),
  "eval-013": BET("FC 26 Barca vs Madrid", ["Barca", "Madrid"], [ml("Barca vs Madrid", ["Barca", 0.5], ["Madrid", 0.5]), ou(3.5), ou(2.5, 0.7), yn("Both teams to score", 0.65)]),
  "eval-018": BET("2K: Celtics vs Lakers", ["Celtics", "Lakers"], [ml("Game winner", ["Celtics", 0.55], ["Lakers", 0.45])]),
  "eval-020": BET("FC 26 UT friendly", ["Akhil", "Jordan"], [{ ...ml("Match winner", ["Akhil", 0.35], ["Draw", 0.25], ["Jordan", 0.4]), kind: "winner" }, ou(3.5), yn("Both teams score", 0.7)]),
  "eval-039": BET("Red card in FC 26?", ["Akhil", "TJ"], [ml("Winner", ["Akhil", 0.5], ["TJ", 0.5]), yn("Red card occurs", 0.5)]),
  "eval-063": BET("Spurs vs Gunners", ["Spurs", "Gunners"], [ml("Match winner", ["Tottenham", 0.45], ["Arsenal", 0.55]), ou(2.5, 0.6), ou(3.5, 0.4)]),
  "eval-064": BET("Barcelona vs Real Madrid", ["Barcelona", "Real Madrid"], [ml("Match winner", ["Barcelona", 0.48], ["Real Madrid", 0.52]), yn("Both teams score", 0.7)]),
  "eval-065": BET("Manchester derby", ["Manchester United", "Manchester City"], [
    { label: "Man United -1.5", kind: "moneyline", line: -1.5, outcomes: [{ label: "Manchester United -1.5", prob: 0.3 }, { label: "Manchester City +1.5", prob: 0.7 }] },
    ml("Match winner", ["Manchester United", 0.4], ["Draw", 0.25], ["Manchester City", 0.35]),
  ]),
  "eval-066": BET("First to score", ["Juventus", "AC Milan"], [ml("First to score", ["Juventus", 0.48], ["AC Milan", 0.48], ["No goal", 0.04])]),
};

/** Research replies: plausible FC 26 ratings for the clubs named in the research prompt. */
const RATINGS: Record<string, [number, number, number]> = {
  "FC Barcelona": [87, 85, 81],
  "Real Madrid": [89, 86, 83],
  "Tottenham Hotspur": [82, 80, 79],
  Arsenal: [85, 85, 86],
  "Manchester United": [82, 80, 80],
  "Manchester City": [85, 86, 84],
  Juventus: [81, 81, 83],
  "AC Milan": [82, 81, 80],
};
function researchReply(prompt: string) {
  const [, a, b] = /"([^"]+)" \(teamA\) and "([^"]+)" \(teamB\)/.exec(prompt) ?? [];
  const team = (n: string) => {
    const [att, mid, def] = RATINGS[n] ?? [80, 80, 80];
    return { name: n, att, mid, def };
  };
  return { teamA: team(a), teamB: team(b), summary: "FC 26 launch ratings.", sources: [] };
}
const clubSidedModel = (id: Id) => {
  sdk.create = async (body) => {
    const name = ((body.text as { format?: { name?: string } } | undefined)?.format?.name ?? "") as string;
    return reply(name === "research" ? researchReply(String(body.input)) : CLUB_SIDED[id]);
  };
};

const CLUBS = /\b(barca|barcelona|madrid|real|spurs|tottenham|gunners|arsenal|blaugrana|blancos|red devils|united|citizens|city|bianconeri|juventus|rossoneri|milan|celtics|lakers|boston)\b/i;
const asBetResult = (r: ParseResult): Bet => {
  if (r.behavior !== "bet") throw new Error(`expected a bet, got ${JSON.stringify(r)}`);
  expect(parseResultSchema.safeParse(JSON.parse(JSON.stringify(r))).success).toBe(true);
  return r;
};
/** Score with the eval's scorer, and check what the rubric says about people as sides. */
function check(id: Id, r: ParseResult) {
  const b = asBetResult(r);
  const c = CASES[id];
  const s = scoreCase(c, b, ME);
  expect(s.hardFails, `${id} hard fails`).toEqual([]);
  expect(s.score, `${id}: ${s.notes.join(" · ")}\n${JSON.stringify(b.markets.map((m) => [m.kind, m.label, m.outcomes.map((o) => `${o.label}=${o.prob.toFixed(2)}`)]))}`).toBeGreaterThanOrEqual(8);
  // The sides are the people, never a club or team.
  expect(b.participants.map((p) => p.toLowerCase()).sort()).toEqual(c.expected_parse!.participants.map((p) => p.toLowerCase()).sort());
  for (const p of b.participants) expect(p, `${id} participant`).not.toMatch(CLUBS);
  // The primary market has the kind the eval expects, between the people.
  const exp = c.expected_parse!.markets[0];
  const kinds = { moneyline: "moneyline", spread: "moneyline", yes_no: "prop", over_under: "total" } as Record<string, string>;
  const primary = b.markets.find((m) => m.kind === kinds[exp.market_type] && (exp.market_type !== "spread" || m.line != null) && (exp.market_type === "yes_no" || m.outcomes.length === 2));
  expect(primary, `${id} primary ${exp.market_type}`).toBeTruthy();
  expect(b.markets[0], `${id}: the asked market leads`).toBe(primary);
  if (exp.market_type !== "yes_no") for (const o of primary!.outcomes) expect(b.participants.some((p) => o.label.startsWith(p)), `${id} side ${o.label}`).toBe(true);
  // No unasked extras.
  expect(b.markets.length, `${id} market count`).toBeLessThanOrEqual(c.expected_parse!.markets.length);
  return { bet: b, score: s.score };
}

describe("video-game H2H: the people are the sides (eval-012/013/018/020/039/063-066)", () => {
  describe("(a) the model times out: rules/math fallback", () => {
    it.each(IDS)("%s", async (id) => {
      timeout();
      const { bet, score } = check(id, await parseBet(CASES[id].prompt, ctx));
      expect(bet.markets.every((m) => m.oddsSource === "math")).toBe(true);
      expect(score).toBe(10);
    });
  });

  describe("(b) the model answers with the clubs as the sides", () => {
    it.each(IDS)("%s", async (id) => {
      clubSidedModel(id);
      const { bet } = check(id, await parseBet(CASES[id].prompt, ctx));
      const schemas = sdk.bodies.map((b) => (b.text as { format: { name: string } }).format.name);
      // FC matches with two named clubs: research re-rates the clubs, the math keeps the people.
      if (["eval-012", "eval-013", "eval-063", "eval-064", "eval-065", "eval-066"].includes(id)) {
        expect(schemas).toEqual(["research"]);
        expect(bet.source).toBe("research+math");
      } else {
        expect(schemas).toEqual(["bet"]);
        expect(bet.source).toBe("ai");
      }
    });
  });

  describe("(c) a club-sided model bet through the AI tail (marketsFromAi + repairBet)", () => {
    it.each(IDS)("%s", (id) => {
      const ai = CLUB_SIDED[id];
      const text = CASES[id].prompt;
      const repaired = repairBet(
        {
          title: ai.title,
          category: "video_games",
          participants: ai.participants,
          markets: marketsFromAi(ai as Parameters<typeof marketsFromAi>[0], 0).map((m) => ({ ...m, oddsSource: "ai" as const })),
          why: ai.why,
          source: "ai",
          research: null,
          input: { template: "ANY", prompt: text, participants: ai.participants, category: "video_games" },
        },
        text,
        { me: ME, friends: FIXTURE.context.friends, vig: 0 },
      );
      check(id, asBet(repaired, "ai"));
    });
  });

  it("a field mixing clubs and people (the live run's eval-012/018 shape) becomes the two people", () => {
    const text = CASES["eval-018"].prompt;
    const field = ["Celtics", "Lakers", "Boston", "AJ"].map((label) => ({ label, prob: 0.25 }));
    const repaired = repairBet(
      {
        title: "2K Play Now",
        category: "video_games",
        participants: ["Celtics", "Lakers", "Boston", "AJ"],
        markets: marketsFromAi({ ...CLUB_SIDED["eval-018"], markets: [{ label: "Match winner", kind: "winner", line: null, outcomes: field }, { label: "Celtics vs the field", kind: "prop", line: null, outcomes: [{ label: "Celtics", prob: 0.25 }, { label: "The field", prob: 0.75 }] }] } as Parameters<typeof marketsFromAi>[0], 0),
        why: [],
        source: "ai",
        research: null,
        input: { template: "ANY", prompt: text, participants: [], category: "video_games" },
      },
      text,
      { me: ME, friends: FIXTURE.context.friends, vig: 0 },
    );
    const { bet, score } = check("eval-018", asBet(repaired, "ai"));
    expect(bet.markets.map((m) => m.outcomes.map((o) => o.label))).toEqual([["Akhil", "AJ"]]);
    expect(score).toBe(10);
  });

  it("clubs label the people's outcomes and follow who has which club", async () => {
    timeout();
    const side = async (id: Id, i = 0) => asBetResult(await parseBet(CASES[id].prompt, ctx)).markets[i].outcomes.map((o) => o.label);
    expect(await side("eval-013")).toEqual(["Akhil (BAR)", "TJ (RMA)"]); // "I got barca he got madrid"
    expect(await side("eval-063")).toEqual(["Akhil (TOT)", "AJ (ARS)"]); // "me (Spurs) vs AJ (Gunners)"
    expect(await side("eval-064")).toEqual(["Rishi (BAR)", "Maya (RMA)"]); // "Rishi on the Blaugrana"
    expect(await side("eval-065")).toEqual(["TJ (MUN) -1.5", "Akhil (MCI) +1.5"]); // "TJ's the Red Devils, I'm the Citizens"
    expect(await side("eval-066")).toEqual(["Jordan (JUV)", "Akhil (MIL)"]); // "Jordan as the Bianconeri vs me as the Rossoneri"
  });

  it("pricing: skill and squad-rating hints move the people's line; a red card is a No favourite", async () => {
    timeout();
    const first = async (id: Id) => asBetResult(await parseBet(CASES[id].prompt, ctx)).markets[0];
    expect((await first("eval-012")).outcomes[0].prob).toBeCloseTo(0.6, 2); // "I am better than TJ", Barca ~ Madrid
    expect((await first("eval-020")).outcomes[1].prob).toBeGreaterThan(0.5); // his 91 squad vs my 88
    const red = await first("eval-039");
    expect(red.outcomes.map((o) => o.label)).toEqual(["Yes", "No"]);
    expect(red.outcomes[0].prob).toBeLessThan(0.4);
  });

  it("club nicknames only read as clubs in an FC text: 'Spurs vs Rockets' is still NBA", async () => {
    const r = asBetResult(await parseBet("Spurs vs Rockets tonight", { ...ctx, useAi: false }));
    expect(r.participants).toEqual(["Spurs", "Rockets"]);
  });
});

describe("cold-start FC 26 tile (4cf4bb6) still lands on Send with people as the sides", () => {
  const TILE = "FC 26, Barca vs Madrid, I am better than TJ, O/U 3.5 goals";
  const sideLabels = (r: ParseResult) => asBetResult(r).markets.flatMap((m) => (m.kind === "moneyline" ? m.outcomes.map((o) => o.label) : []));

  it("rules path: the user vs 'A friend', clubs only as labels, O/U 3.5 kept, no clarify", async () => {
    const r = asBetResult(await parseCatalogTemplate(TILE, { me: "Sam", friends: [], otherSide: A_FRIEND, userId: null, useAi: false }));
    expect(r.participants).toEqual(["Sam", A_FRIEND]);
    expect(sideLabels(r)).toEqual(["Sam (BAR)", `${A_FRIEND} (RMA)`]);
    expect(r.markets.map((m) => m.kind)).toEqual(["moneyline", "total"]);
    expect(r.markets[1].line).toBe(3.5);
  });

  it("model path (research answers, or the model only ever asks): still the people", async () => {
    clubSidedModel("eval-012");
    const a = asBetResult(await parseCatalogTemplate(TILE, { me: "Sam", friends: [], otherSide: A_FRIEND, userId: null, useAi: true, ai: { noCache: true, noDailyCap: true } }));
    expect(a.participants).toEqual(["Sam", A_FRIEND]);
    expect(sideLabels(a)).toEqual(["Sam (BAR)", `${A_FRIEND} (RMA)`]);
    timeout();
    const b = asBetResult(await parseCatalogTemplate(TILE, { me: "Sam", friends: ["Maya"], otherSide: "Maya", userId: null, useAi: true, ai: { noCache: true, noDailyCap: true } }));
    expect(b.participants).toEqual(["Sam", "Maya"]);
  });
});

describe("fixture matches the eval set", () => {
  const file = join(__dirname, "../team/research/ai-eval-set.json");
  it.skipIf(!existsSync(file))("the nine cases are current", () => {
    const set = JSON.parse(readFileSync(file, "utf8")) as { cases: Case[] };
    for (const id of IDS) expect(set.cases.find((c) => c.id === id), id).toEqual(CASES[id]);
  });
});
