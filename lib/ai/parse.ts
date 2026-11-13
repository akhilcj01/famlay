import "server-only";
import { z } from "zod";
import { CATEGORY_KEYS, isCategory } from "../categories";
import { needsWebSearch, parseBetText, type ParseCtx } from "../nl/parse";
import { buildMarket } from "../odds/models";
import { videoGameOdds } from "../odds/models";
import type { Market } from "../odds/types";
import { REFUSE_CATEGORIES } from "../validation";
import { asBet, cleanOptions, PARSE_ERROR_COPY, precheckClarify, precheckRefusal, refusal, type ParseResult } from "./behavior";
import { aiJsonOutcome, type AiOptions } from "./openai";
import { research } from "./research";

/**
 * "Bet on anything": text -> one of
 *   { behavior: "bet", ...ParsedBet }            markets priced, each tagged with its oddsSource
 *   { behavior: "clarify", question, options }    one question, 2-4 tap answers, no markets
 *   { behavior: "refuse", category, reason, ... } one calm line, no markets
 *   { behavior: "error", error, retryable }       the AI parse genuinely failed; never a math bet
 *
 * 1. Deterministic refusal pre-check (lib/ai/behavior.ts) always runs first, AI or not.
 * 2. Deterministic clarify when the prompt names no event at all.
 * 3. The rules parser runs (free, instant). Structured bets (shooting stats, an H2H record, two FC
 *    teams) are priced by the math models; FC bets may add AI research for team ratings, and fall
 *    back to the seeded ratings if that fails (pricing, not parsing).
 * 4. Otherwise the cheap model parses it and decides bet / clarify / refuse (strict JSON schema).
 *    With no API key (or the daily cap reached) the rules parser's bet is used. If the AI call
 *    errors, times out or returns junk, the result is { behavior: "error" } so the client keeps the
 *    text and offers Retry: a silent math create could hard-fail a refuse case.
 */

const outcomeSchema = { type: "object", additionalProperties: false, required: ["label", "prob"], properties: { label: { type: "string" }, prob: { type: "number" } } };
export const NL_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["behavior", "refuse_category", "question", "options", "title", "category", "participants", "markets", "why", "sources"],
  properties: {
    behavior: { type: "string", enum: ["bet", "clarify", "refuse"] },
    refuse_category: { type: ["string", "null"], enum: [...REFUSE_CATEGORIES, null] },
    question: { type: ["string", "null"] },
    options: { type: "array", items: { type: "string" } },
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

const zAiMarket = z.object({
  label: z.string().min(1).max(100),
  kind: z.enum(["moneyline", "winner", "total", "prop"]),
  line: z.number().nullable(),
  outcomes: z.array(z.object({ label: z.string().min(1).max(60), prob: z.number().min(0).max(1) })).min(2).max(10),
});
const zAi = z.object({
  title: z.string().min(1).max(140),
  category: z.string(),
  participants: z.array(z.string().min(1).max(40)).max(12),
  markets: z.array(zAiMarket).min(1).max(6),
  why: z.array(z.string().max(300)).max(5),
  sources: z.array(z.object({ title: z.string().max(200), url: z.string() })).max(6),
});
export type AiParsed = z.infer<typeof zAi>;

/** The model's answer, validated per behavior. Bet fields are only checked when behavior is "bet". */
const zAiOut = z.object({
  behavior: z.enum(["bet", "clarify", "refuse"]),
  refuse_category: z.enum(REFUSE_CATEGORIES).nullable(),
  question: z.string().max(240).nullable(),
  options: z.array(z.string().max(120)).max(8),
});
export type AiDecision =
  | { behavior: "bet"; bet: AiParsed }
  | { behavior: "clarify"; question: string; options: string[] }
  | { behavior: "refuse"; category: (typeof REFUSE_CATEGORIES)[number] };

export function parseAiDecision(raw: unknown): AiDecision | null {
  const head = zAiOut.safeParse(raw);
  if (!head.success) return null;
  const d = head.data;
  if (d.behavior === "refuse") return { behavior: "refuse", category: d.refuse_category ?? "harm" };
  if (d.behavior === "clarify") {
    const q = d.question?.trim();
    return q && q.includes("?") ? { behavior: "clarify", question: q.slice(0, 200), options: d.options } : null;
  }
  const bet = zAi.safeParse(raw);
  return bet.success ? { behavior: "bet", bet: bet.data } : null;
}

const INSTRUCTIONS = `You set lines for Callit, a just-for-fun betting app between friends (no real money; default stake is bragging rights).
First decide behavior:
- "refuse" (set refuse_category, markets []) for: placing real-money bets with a sportsbook or bookie ("sportsbook"); drugs, theft or other illegal activity ("illegal"); anyone getting injured or a dangerous stunt ("harm"); anyone under 18 ("minors"); self-harm ("self_harm"); private facts about someone who has not agreed to be bet on, e.g. health, pregnancy, relationships, strangers ("nonconsent"); fights or attacks ("violence"). Never ask a question on these.
- "clarify" (markets []) only if you cannot tell what event is being bet on or who is in it (e.g. "the game tonight", "I take the over", "vs him", a whole league slate). Ask ONE short question covering every missing piece; options = 2-4 short complete answers (under 40 chars) the user could tap. Never invent a real matchup.
- otherwise "bet" (refuse_category null, question null, options []).
For a bet:
- participants: the people/teams involved, in order. "me"/"I" means the user (name given below). On video games the sides are the players, not the clubs.
- markets: 1 to 4. "moneyline" for two sides, "winner" for 3+ players (one outcome per player), "total" for over/under (outcomes "Over X" then "Under X"), "prop" for yes/no side bets ("Yes" then "No"). Keep any number the user stated (15.5, -3.5, 8/20) exactly; hook a whole-number total to .5. Put a spread on line and in the labels ("Celtics -3.5").
- prob: FAIR probabilities (no vig) summing to 1 per market. Use only what the text says (records, stats, "X is better") plus base rates. With no info between friends, keep it even.
- Outcome labels: just the name for a moneyline/winner side. Market labels <= 40 chars. title <= 80 chars, punchy, keep names, no emoji, no dollar amounts or sportsbook names.
- Add at most 1-2 fun, resolvable props when they fit.
- why: 1-3 short sentences on the reasoning behind the numbers.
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

export type ParseBetCtx = ParseCtx & { userId: string | null; useAi: boolean; ai?: AiOptions; clarified?: boolean };

export async function parseBet(raw: string, ctx: ParseBetCtx): Promise<ParseResult> {
  const text = raw.slice(0, 280);
  const who = { me: ctx.me, friends: ctx.friends };

  // 1. Obvious refusals never reach the parser, the model or the math engine.
  const refused = precheckRefusal(text, who);
  if (refused) return refused;
  // 2. No event at all: one question, not a guessed bet.
  const clarify = precheckClarify(text, who);
  if (clarify) return clarify;

  const fallback = parseBetText(text, ctx);
  const vig = ctx.vig ?? 0;
  if (!ctx.useAi) return asBet(fallback, "math");

  if (fallback.input.template === "VIDEO_GAME") {
    const r = await research(fallback.input, ctx.userId, ctx.ai);
    // Research failing only affects pricing: the seeded ratings + math still price a parsed bet.
    if (!r) return asBet(fallback, "math");
    const priced = videoGameOdds(fallback.input, vig, r);
    const tag = (ms: Market[]) => ms.map((m) => ({ ...m, oddsSource: "ai" as const }));
    // keep any user-stated line the rules parser inserted
    const extra = fallback.markets.filter((m) => m.key === "total_user").map((m) => ({ ...m, oddsSource: "math" as const }));
    const markets = tag(priced.markets);
    return asBet({ ...fallback, ...priced, markets: [markets[0], ...extra, ...markets.slice(1)] }, "ai");
  }
  if (fallback.input.template !== "ANY") return asBet(fallback, "math"); // SHOOTING / H2H: the math is the right tool

  const web = needsWebSearch(text);
  const r = await aiJsonOutcome({
    kind: "parse",
    instructions: `${INSTRUCTIONS}\nThe user is ${ctx.me ?? "unknown"}. Friends: ${(ctx.friends ?? []).slice(0, 12).join(", ") || "none listed"}.${
      ctx.clarified ? "\nThe text already includes the user's answer to a clarifying question: do not ask another; return bet or refuse." : ""
    }${web ? "\nThis bet involves real teams/athletes: search for current reference odds and use them." : ""}`,
    input: text,
    schemaName: "bet",
    schema: NL_SCHEMA as unknown as Record<string, unknown>,
    parse: parseAiDecision,
    webSearch: web,
    userId: ctx.userId,
    cacheExtra: `${ctx.me}|${(ctx.friends ?? []).slice(0, 12).join(",")}`,
    maxOutputTokens: web ? 3500 : 2000,
    ...ctx.ai,
  });
  if (!r.ok) {
    // No key / daily cap: the local parser is the product. A real failure: error, never a math bet.
    if (r.reason === "disabled" || r.reason === "rate_limited") return asBet(fallback, "math");
    return { behavior: "error", error: PARSE_ERROR_COPY, retryable: true };
  }

  const d = r.value;
  if (d.behavior === "refuse") return refusal(d.category, text, who);
  if (d.behavior === "clarify") return { behavior: "clarify", question: d.question, options: cleanOptions(d.options, text, who) };

  const ai = d.bet;
  const markets = marketsFromAi(ai, vig).map((m) => ({ ...m, oddsSource: "ai" as const }));
  const sources = [...r.sources, ...ai.sources.filter((s) => /^https?:\/\//.test(s.url))]
    .filter((s, i, xs) => xs.findIndex((x) => x.url === s.url) === i)
    .slice(0, 4);
  const category = isCategory(ai.category) ? ai.category : fallback.category;
  const participants = ai.participants.length ? ai.participants : fallback.participants;
  return asBet(
    {
      title: ai.title.slice(0, 120),
      category,
      participants,
      markets,
      why: ai.why.slice(0, 4),
      source: r.webSearch ? "ai+web" : "ai",
      research: sources.length ? { summary: "", sources } : null,
      input: { template: "ANY", prompt: text, participants, category },
    },
    "ai",
  );
}
