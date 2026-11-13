import "server-only";
import { z } from "zod";
import { needsWebSearch } from "../nl/parse";
import { findTeam } from "../odds/teams";
import type { BetInput, Research } from "../odds/types";
import { env } from "../env";
import { webSearchAllowed } from "./models";
import { aiJson, type AiOptions } from "./openai";

/**
 * Template research step (FC ratings, shooting base rates, custom-question probability).
 * Returns null (never throws) when AI is off, rate-limited, or anything fails.
 */

const source = { type: "object", additionalProperties: false, required: ["title", "url"], properties: { title: { type: "string" }, url: { type: "string" } } };
const team = {
  type: "object",
  additionalProperties: false,
  required: ["name", "att", "mid", "def"],
  properties: { name: { type: "string" }, att: { type: "number" }, mid: { type: "number" }, def: { type: "number" } },
};
const obj = (props: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: [...Object.keys(props), "summary", "sources"],
  properties: { ...props, summary: { type: "string" }, sources: { type: "array", items: source } },
});

const zSource = z.object({ title: z.string().max(200), url: z.string().regex(/^https?:\/\//) });
const zTeam = z.object({ name: z.string().max(60), att: z.number().min(30).max(99), mid: z.number().min(30).max(99), def: z.number().min(30).max(99) });
const zBase = { summary: z.string().max(400).catch(""), sources: z.array(z.unknown()).catch([]) };

function cleanSources(xs: unknown[]) {
  return xs.flatMap((s) => {
    const r = zSource.safeParse(s);
    return r.success ? [r.data] : [];
  });
}

type Plan = { prompt: string; schema: Record<string, unknown>; parse: (raw: unknown) => Research | null; web: boolean };

function plan(input: BetInput): Plan | null {
  switch (input.template) {
    case "VIDEO_GAME": {
      const a = findTeam(input.teamA)?.name ?? input.teamA;
      const b = findTeam(input.teamB)?.name ?? input.teamB;
      return {
        web: true, // real clubs: current game ratings help
        prompt: `Find the current EA SPORTS ${input.game} team ratings (attack, midfield, defense on the 1-99 scale) for "${a}" (teamA) and "${b}" (teamB). One-sentence summary.`,
        schema: obj({ teamA: team, teamB: team }),
        parse: (raw) => {
          const r = z.object({ teamA: zTeam, teamB: zTeam, ...zBase }).safeParse(raw);
          return r.success ? { summary: r.data.summary, sources: cleanSources(r.data.sources), teamA: r.data.teamA, teamB: r.data.teamB } : null;
        },
      };
    }
    case "SHOOTING":
      return {
        web: false, // no real-world entity; model knowledge is enough
        prompt: `What is a realistic make rate for recreational / pickup players shooting ${input.shotType}? baseRate between 0 and 1. One-sentence summary.`,
        schema: obj({ baseRate: { type: "number" } }),
        parse: (raw) => {
          const r = z.object({ baseRate: z.number().min(0.01).max(0.99), ...zBase }).safeParse(raw);
          return r.success ? { summary: r.data.summary, sources: cleanSources(r.data.sources), baseRate: r.data.baseRate } : null;
        },
      };
    case "CUSTOM": {
      const text = `${input.question} ${input.sideA} ${input.sideB}`;
      return {
        web: needsWebSearch(text),
        prompt: `Friends are betting on: "${input.question}". Side A: "${input.sideA}". Side B: "${input.sideB}". Estimate the probability that side A wins (0.02 to 0.98). One-sentence summary explaining the estimate.`,
        schema: obj({ probabilityA: { type: "number" } }),
        parse: (raw) => {
          const r = z.object({ probabilityA: z.number().min(0.01).max(0.99), ...zBase }).safeParse(raw);
          return r.success ? { summary: r.data.summary, sources: cleanSources(r.data.sources), probabilityA: r.data.probabilityA } : null;
        },
      };
    }
    default:
      return null; // H2H: the friends' own record beats anything on the web. ANY: handled by lib/ai/parse.
  }
}

export async function research(input: BetInput, userId: string | null, opts: AiOptions = {}): Promise<Research | null> {
  const p = plan(input);
  if (!p) return null;
  const r = await aiJson({
    kind: `research:${input.template}`,
    instructions:
      "You are the odds research assistant for a just-for-fun social betting app (no real money). Answer with JSON matching the schema. Use web search only if the tool is available; cite sources you actually used, otherwise return an empty sources array.",
    input: p.prompt,
    schemaName: "research",
    schema: p.schema,
    parse: p.parse,
    // Never on gpt-5-nano (the default): see lib/ai/models.ts. aiJsonOutcome enforces it too.
    webSearch: p.web && webSearchAllowed(env().OPENAI_MODEL),
    userId,
    ...opts,
  });
  if (!r) return null;
  const sources = [...r.sources, ...r.value.sources].filter((s, i, xs) => xs.findIndex((x) => x.url === s.url) === i).slice(0, 4);
  return { ...r.value, sources };
}
