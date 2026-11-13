import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { findTeam } from "./teams";
import type { BetInput, Research } from "./types";

export const RESEARCH_MODEL = "claude-opus-5-5";

export function researchEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function promptFor(input: BetInput): string | null {
  switch (input.template) {
    case "VIDEO_GAME": {
      const a = findTeam(input.teamA)?.name ?? input.teamA;
      const b = findTeam(input.teamB)?.name ?? input.teamB;
      return `Look up the current EA SPORTS ${input.game} team ratings (attack, midfield, defense, 1-99 scale) for "${a}" and "${b}".
Return ONLY a JSON object, no prose, shaped exactly like:
{"teamA":{"name":"${a}","att":0,"mid":0,"def":0},"teamB":{"name":"${b}","att":0,"mid":0,"def":0},"summary":"one sentence on what you found","sources":[{"title":"","url":""}]}`;
    }
    case "SHOOTING":
      return `What is a realistic make percentage for recreational / pickup basketball players shooting ${input.shotType}? Search for reference data (e.g. amateur or high-school averages).
Return ONLY a JSON object, no prose: {"baseRate":0.0,"summary":"one sentence","sources":[{"title":"","url":""}]} where baseRate is between 0 and 1.`;
    case "CUSTOM":
      return `Two friends are betting on this question: "${input.question}". Side A: "${input.sideA}". Side B: "${input.sideB}".
Search the web for any reference data that helps estimate the probability that side A is right, then estimate it.
Return ONLY a JSON object, no prose: {"probabilityA":0.0,"summary":"one sentence explaining the estimate","sources":[{"title":"","url":""}]} with probabilityA between 0.02 and 0.98.`;
    case "H2H":
      return null; // personal record — nothing on the web beats the users' own data
  }
}

function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined;

function team(v: unknown): Research["teamA"] {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const att = num(o.att, 30, 99);
  const mid = num(o.mid, 30, 99);
  const def = num(o.def, 30, 99);
  if (att == null || mid == null || def == null) return undefined;
  return { name: String(o.name ?? ""), att, mid, def };
}

/** Validate the model's JSON into a Research object (drops anything malformed). */
export function parseResearch(raw: unknown): Research | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const sources = Array.isArray(o.sources)
    ? o.sources
        .filter((s): s is Record<string, unknown> => !!s && typeof s === "object")
        .map((s) => ({ title: String(s.title ?? s.url ?? ""), url: String(s.url ?? "") }))
        .filter((s) => /^https?:\/\//.test(s.url))
        .slice(0, 4)
    : [];
  const r: Research = {
    summary: typeof o.summary === "string" ? o.summary.slice(0, 280) : "",
    sources,
    teamA: team(o.teamA),
    teamB: team(o.teamB),
    baseRate: num(o.baseRate, 0.01, 0.99),
    probabilityA: num(o.probabilityA, 0.01, 0.99),
  };
  if (!r.teamA && !r.teamB && r.baseRate == null && r.probabilityA == null) return null;
  return r;
}

/**
 * Optional research step: Claude + server-side web search returns structured reference data
 * that the pure math then consumes. Returns null (never throws) when disabled or on any failure.
 */
export async function research(input: BetInput): Promise<Research | null> {
  if (!researchEnabled()) return null;
  const prompt = promptFor(input);
  if (!prompt) return null;

  const client = new Anthropic({ timeout: 90_000, maxRetries: 1 });
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: prompt }];
  try {
    for (let turn = 0; turn < 3; turn++) {
      const response = await client.messages.create({
        model: RESEARCH_MODEL,
        max_tokens: 16000,
        output_config: { effort: "low" },
        system:
          "You are the odds research assistant for a friendly betting app. Use web search to find reference numbers, then answer with a single JSON object exactly matching the requested shape.",
        tools: [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }],
        messages,
      });
      if (response.stop_reason === "pause_turn") {
        messages.push({ role: "assistant", content: response.content });
        continue;
      }
      if (response.stop_reason === "refusal") return null;
      const text = response.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("\n");
      return parseResearch(extractJson(text));
    }
  } catch (err) {
    console.warn("[odds research] falling back to math:", err instanceof Error ? err.message : err);
  }
  return null;
}
