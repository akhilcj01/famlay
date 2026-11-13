import "server-only";
import { z } from "zod";
import { CATEGORY_KEYS, isCategory } from "../categories";
import { needsWebSearch, parseBetText, type ParseCtx } from "../nl/parse";
import { buildMarket } from "../odds/models";
import { videoGameOdds } from "../odds/models";
import type { Market, ParsedBet } from "../odds/types";
import { aiJson, type AiOptions } from "./openai";
import { research } from "./research";

/**
 * "Bet on anything": text -> participants, markets and odds.
 *
 * 1. The rules parser always runs first (free, instant).
 * 2. If it recognised a structured bet (shooting stats, an H2H record, two FC teams) the math
 *    model prices it — that beats an LLM guess. FC bets may add web research for team ratings.
 * 3. Otherwise the cheap model parses it (web search only for real teams/leagues/athletes).
 * 4. Any failure -> the rules parser's result. Always returns something usable.
 */

const outcomeSchema = { type: "object", additionalProperties: false, required: ["label", "prob"], properties: { label: { type: "string" }, prob: { type: "number" } } };
export const NL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "category", "participants", "markets", "why", "sources"],
  properties: {
    title: { type: "string" },
    category: { type: "string", enum: CATEGORY_KEYS },
    participants: { type: "array", items: { type: "string" } },
    markets: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "kind", "line", "outcomes"],
        properties: {
          label: { type: "string" },
          kind: { type: "string", enum: ["moneyline", "winner", "total", "prop"] },
          line: { type: ["number", "null"] },
          outcomes: { type: "array", items: outcomeSchema },
        },
      },
    },
    why: { type: "array", items: { type: "string" } },
    sources: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["title", "url"], properties: { title: { type: "string" }, url: { type: "string" } } },
    },
  },
} as const;

const zAi = z.object({
  title: z.string().min(1).max(140),
  category: z.string(),
  participants: z.array(z.string().min(1).max(40)).max(12),
  markets: z
    .array(
      z.object({
        label: z.string().min(1).max(100),
        kind: z.enum(["moneyline", "winner", "total", "prop"]),
        line: z.number().nullable(),
        outcomes: z.array(z.object({ label: z.string().min(1).max(60), prob: z.number().min(0).max(1) })).min(2).max(10),
      }),
    )
    .min(1)
    .max(6),
  why: z.array(z.string().max(300)).max(5),
  sources: z.array(z.object({ title: z.string().max(200), url: z.string() })).max(6),
});
export type AiParsed = z.infer<typeof zAi>;

const INSTRUCTIONS = `You set lines for Callit, a just-for-fun betting app between friends (no real money; stakes are IOUs, meals or bragging rights).
Turn the user's one-line bet into JSON:
- participants: the people/teams involved, in order. "me"/"I" means the user (name given below).
- markets: 1 to 4. Use "moneyline" for two sides, "winner" for 3+ players (one outcome per player), "total" for over/under (line ends in .5, outcomes "Over X" then "Under X"), "prop" for yes/no side bets ("Yes" then "No").
- prob: FAIR probabilities (no vig) that sum to 1 within each market. Use only what the text says (records, stats, "X is better") plus general base rates. Never invent facts about the people; with no info between friends, keep it even.
- Outcome labels: just the name for each side of a moneyline/winner ("AJ", not "AJ wins"). Market labels ≤ 40 chars. title ≤ 80 chars, punchy, keep names.
- Add 1-2 fun, resolvable props when they fit the activity (e.g. "Finishes in under 5 min").
- why: 1-3 short sentences stating the reasoning behind the numbers, written to the user. No meta commentary about what you will or would do.
- sources: only URLs you actually used from web search, else [].`;

/** Small models sometimes repeat the same market under a new name; keep the first. */
export function dedupeAiMarkets(ms: AiParsed["markets"]): AiParsed["markets"] {
  const seen = new Set<string>();
  return ms.filter((m) => {
    const sig = `${m.kind === "winner" ? "moneyline" : m.kind}|${m.line ?? ""}|${m.outcomes
      .map((o) => o.label.trim().toLowerCase())
      .sort()
      .join("|")}`;
    if (seen.has(sig)) return false;
    seen.add(sig);
    return true;
  });
}

export function marketsFromAi(ai: AiParsed, vig: number): Market[] {
  return dedupeAiMarkets(ai.markets).slice(0, 5).map((m, i) => {
    const outs = m.outcomes.slice(0, 8);
    const key = i === 0 ? (m.kind === "total" ? "total" : m.kind === "winner" ? "winner" : "ml") : `m${i}`;
    const okey = (label: string, j: number) => {
      const l = label.toLowerCase();
      if (m.kind === "total") return l.startsWith("over") ? "over" : l.startsWith("under") ? "under" : `o${j}`;
      if (m.kind === "prop") return l === "yes" ? "yes" : l === "no" ? "no" : `o${j}`;
      if (m.kind === "moneyline" && outs.length === 2) return j === 0 ? "a" : "b";
      return `p${j}`;
    };
    const keys = outs.map((o, j) => okey(o.label, j));
    const unique = new Set(keys).size === keys.length;
    return buildMarket(
      key,
      m.kind === "total" ? "total" : m.kind === "winner" ? "winner" : m.kind === "prop" ? "prop" : "moneyline",
      m.label,
      outs.map((o, j) => ({ key: unique ? keys[j] : `o${j}`, label: o.label, prob: Math.max(0.01, o.prob) })),
      vig,
      m.kind === "total" && m.line != null ? { line: m.line } : {},
    );
  });
}

export async function parseBet(text: string, ctx: ParseCtx & { userId: string | null; useAi: boolean; ai?: AiOptions }): Promise<ParsedBet> {
  const fallback = parseBetText(text, ctx);
  const vig = ctx.vig ?? 0;
  if (!ctx.useAi) return fallback;

  if (fallback.input.template === "VIDEO_GAME") {
    const r = await research(fallback.input, ctx.userId, ctx.ai);
    if (!r) return fallback;
    const priced = videoGameOdds(fallback.input, vig, r);
    // keep any user-stated line the rules parser inserted
    const extra = fallback.markets.filter((m) => m.key === "total_user");
    return { ...fallback, ...priced, markets: [priced.markets[0], ...extra, ...priced.markets.slice(1)] };
  }
  if (fallback.input.template !== "ANY") return fallback; // SHOOTING / H2H: the math is the right tool

  const web = needsWebSearch(text);
  const r = await aiJson({
    kind: "parse",
    instructions: `${INSTRUCTIONS}\nThe user is ${ctx.me ?? "unknown"}. Friends: ${(ctx.friends ?? []).slice(0, 12).join(", ") || "none listed"}.${web ? "\nThis bet involves real teams/athletes: search for current reference odds and use them." : ""}`,
    input: text.slice(0, 280),
    schemaName: "bet",
    schema: NL_SCHEMA as unknown as Record<string, unknown>,
    parse: (raw) => {
      const p = zAi.safeParse(raw);
      return p.success ? p.data : null;
    },
    webSearch: web,
    userId: ctx.userId,
    cacheExtra: `${ctx.me}|${(ctx.friends ?? []).slice(0, 12).join(",")}`,
    maxOutputTokens: web ? 3500 : 2000,
    ...ctx.ai,
  });
  if (!r) return fallback;

  const markets = marketsFromAi(r.value, vig);
  const sources = [...r.sources, ...r.value.sources.filter((s) => /^https?:\/\//.test(s.url))]
    .filter((s, i, xs) => xs.findIndex((x) => x.url === s.url) === i)
    .slice(0, 4);
  const category = isCategory(r.value.category) ? r.value.category : fallback.category;
  const participants = r.value.participants.length ? r.value.participants : fallback.participants;
  return {
    title: r.value.title.slice(0, 120),
    category,
    participants,
    markets,
    why: r.value.why.slice(0, 4),
    source: r.webSearch ? "ai+web" : "ai",
    research: sources.length ? { summary: "", sources } : null,
    input: { template: "ANY", prompt: text.slice(0, 280), participants, category },
  };
}
