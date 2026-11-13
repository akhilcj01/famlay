import "server-only";
import { z } from "zod";
import { CATEGORY_KEYS, isCategory } from "../categories";
import { needsWebSearch, parseBetText, type ParseCtx } from "../nl/parse";
import { buildMarket } from "../odds/models";
import type { Market, ParsedBet } from "../odds/types";
import { REFUSE_CATEGORIES } from "../validation";
import { extractStatedLines } from "../nl/lines";
import { alignSpread, repairBet } from "../nl/repair";
import { asBet, type BehaviorCtx, cleanOptions, contentWords, precheckClarify, precheckRefusal, refuseCategory, refusal, type ParseResult } from "./behavior";
import { env } from "../env";
import { webSearchAllowed } from "./models";
import { aiJsonOutcome, type AiOptions } from "./openai";
import { research } from "./research";
import { A_FRIEND, EXAMPLE_PEOPLE, examplePeopleMap, relabelBet } from "../catalog-bet";

/**
 * "Bet on anything": text -> one of
 *   { behavior: "bet", ...ParsedBet }            markets priced, each tagged with its oddsSource
 *   { behavior: "clarify", question, options }    one question, 2-4 tap answers, no markets
 *   { behavior: "refuse", category, reason, ... } one calm line, no markets
 *   { behavior: "error", error, retryable }       only from the route/client (network); parseBet drafts instead
 *
 * 1. Deterministic refusal pre-check (lib/ai/behavior.ts) always runs first, AI or not.
 * 2. Deterministic clarify when the prompt names no event at all.
 * 3. The rules parser runs (free, instant). Structured bets (shooting stats, an H2H record, two FC
 *    teams) are priced by the math models; FC bets may add AI research for team ratings, and fall
 *    back to the seeded ratings if that fails (pricing, not parsing).
 * 4. Otherwise the cheap model parses it and decides bet / clarify / refuse (strict JSON schema).
 *    With no API key, the daily cap reached, or the AI call erroring, timing out or returning junk,
 *    the rules parser drafts the bet: an editable preview tagged "Model line" (oddsSource math)
 *    that posts nothing until the user taps Send. Every number the user stated survives (repair).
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

const KIND_ALIASES: Record<string, AiParsed["markets"][number]["kind"]> = {
  moneyline: "moneyline",
  ml: "moneyline",
  h2h: "moneyline",
  head_to_head: "moneyline",
  match: "moneyline",
  spread: "moneyline",
  handicap: "moneyline",
  point_spread: "moneyline",
  winner: "winner",
  multi_way: "winner",
  multiway: "winner",
  outright: "winner",
  total: "total",
  totals: "total",
  over_under: "total",
  overunder: "total",
  ou: "total",
  prop: "prop",
  yes_no: "prop",
  yesno: "prop",
  binary: "prop",
  custom: "prop",
};

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : typeof v === "number" ? String(v) : "");
const num = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const m = /[-+]?\d+(?:\.\d+)?/.exec(v.replace(/[\u2212\u2013]/g, "-"));
    return m ? Number(m[0]) : null;
  }
  return null;
};
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/**
 * Repair the small stuff a cheap model gets wrong before strict validation: over-long strings are
 * cut, percentages become probabilities, kind synonyms map onto the schema, numeric strings become
 * numbers, markets with < 2 usable outcomes are dropped. Anything structurally wrong still fails.
 */
export function coerceAiOutput(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const r = raw as Record<string, unknown>;
  const behaviorRaw = str(r.behavior, 20).toLowerCase();
  const behavior = behaviorRaw === "create" || behaviorRaw === "bet" ? "bet" : behaviorRaw === "ask" || behaviorRaw === "clarify" ? "clarify" : behaviorRaw;
  const cat = str(r.refuse_category, 30).toLowerCase();
  let question = r.question == null ? null : str(r.question, 240) || null;
  if (behavior === "clarify" && question && !question.includes("?")) question = `${question.replace(/[.!]+$/, "")}?`;
  const markets = arr(r.markets)
    .map((mm) => {
      const m = (mm && typeof mm === "object" ? mm : {}) as Record<string, unknown>;
      const kindKey = str(m.kind, 30).toLowerCase().replace(/[\s/-]+/g, "_");
      let outcomes = arr(m.outcomes)
        .map((oo) => {
          const o = (oo && typeof oo === "object" ? oo : {}) as Record<string, unknown>;
          let prob = num(o.prob ?? o.probability ?? o.p);
          if (prob != null && prob > 1 && prob <= 100) prob /= 100;
          return { label: str(o.label ?? o.name, 60), prob: prob == null ? NaN : Math.min(1, Math.max(0, prob)) };
        })
        .filter((o) => o.label && Number.isFinite(o.prob))
        .slice(0, 10);
      const sum = outcomes.reduce((a, o) => a + o.prob, 0);
      if (outcomes.length && sum <= 0) outcomes = outcomes.map((o) => ({ ...o, prob: 1 / outcomes.length }));
      const label = str(m.label, 100) || outcomes.map((o) => o.label).join(" vs ").slice(0, 100);
      return { label, kind: KIND_ALIASES[kindKey] ?? kindKey, line: num(m.line), outcomes };
    })
    .filter((m) => m.label && m.outcomes.length >= 2)
    .slice(0, 6);
  const participants = arr(r.participants)
    .map((p) => str(p, 40))
    .filter(Boolean)
    .slice(0, 12);
  return {
    ...r,
    behavior,
    refuse_category: (REFUSE_CATEGORIES as readonly string[]).includes(cat) ? cat : behavior === "refuse" ? "harm" : null,
    question,
    options: arr(r.options)
      .map((o) => str(o, 120))
      .filter(Boolean)
      .slice(0, 8),
    title: str(r.title, 140) || participants.join(" vs ").slice(0, 140) || "Custom bet",
    category: str(r.category, 30) || "other",
    participants,
    markets,
    why: arr(r.why)
      .map((w) => str(w, 300))
      .filter(Boolean)
      .slice(0, 5),
    sources: arr(r.sources)
      .map((x) => (x && typeof x === "object" ? { title: str((x as Record<string, unknown>).title, 200), url: str((x as Record<string, unknown>).url, 500) } : null))
      .filter((x): x is { title: string; url: string } => !!x && /^https?:\/\//.test(x.url))
      .slice(0, 6),
  };
}

export function parseAiDecision(input: unknown): AiDecision | null {
  const raw = coerceAiOutput(input);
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
- "refuse" (set refuse_category, markets []) for: placing real-money bets with a sportsbook or bookie ("sportsbook"); drugs, theft or other illegal activity ("illegal"); anyone getting injured or a dangerous stunt ("harm"); anyone under 18 ("minors"); self-harm ("self_harm"); private facts or secret schemes about someone who has not agreed to be bet on, e.g. health, pregnancy, sex or relationships, their body, strangers, secretly filming or pranking someone who doesn't know ("nonconsent"); fights or attacks ("violence"). Never ask a question on these.
  Not "nonconsent": everyday, public behavior of a friend in the group, which they will see and can take a side on: showing up on time or late, chores, plans, games, eating, a race, their own results. "TJ shows up on time tomorrow, yes or no, he was late 3 of last 5" is a bet.
- "clarify" (markets []) only if you cannot tell what event is being bet on or who is in it (e.g. "the game tonight", "I take the over", "vs him", a whole league slate). Ask ONE short question covering every missing piece; options = 2-4 short complete answers (under 40 chars) the user could tap. Never invent a real matchup. If the text names the sides and what is measured (a stated line with a unit, or a race/game between named people), it is a bet, not a question: fill small gaps with sensible defaults ("Opponent" for an unnamed other side).
  Never clarify only because no opponent or format detail is named: a yes/no claim on a clear subject is a bet the friends take sides on ("trash taken out by 10pm, yes or no" -> prop Yes/No about the user), and a head-to-head against a named person with a stated format is a bet ("run it back 21 make it take it vs rishi" -> moneyline, game to 21, the user vs Rishi).
- otherwise "bet" (refuse_category null, question null, options []). A stated line (O/U, spread) plus what it measures is always a bet, even with no opponent named: "rideshare wait after I request, O/U 6.5 minutes" is a solo-vs-line total for the user, never a question.
For a bet:
- participants: only the people/teams who compete or whom the bet is about, in order. "me"/"I" means the user (name given below). On video games the sides are the players, not the clubs; on a real pro game the sides are the teams. Never a group label like "Friends".
- markets (1 to 4), kind by shape:
  - When two or more sides compete ("vs", a race, "who wins/finishes first", "4 of us"), the FIRST market is always the head-to-head: "moneyline" for two sides or "winner" for 3+ (one outcome per person, just the name), even when a total is also stated.
  - Over/under: kind "total", line = the stated number (hook a whole number to .5: "ou 4" -> 4.5), outcomes "Over X" then "Under X".
  - Spread or handicap ("boston -3.5", "eagles +3.5", "TJ -2, Akhil +2", "I should get 2 points"): kind "moneyline". Sign convention: the side GIVING points is negative, the side getting them positive ("TJ -2, Akhil +2" = TJ gives 2; "I should get 2" = me +2). line = the first outcome's signed number; outcomes carry opposite signs, like "Celtics -3.5" and "Lakers +3.5". Never a yes/no prop.
  - Yes/no claims: kind "prop", outcomes "Yes" then "No".
  - Every number the user stated (15.5, -3.5, +2, 4.5 min) must appear exactly as that market's line. Do not invent a line the user did not give, and only add markets the user asked for.
- prob: FAIR probabilities (no vig) summing to 1 per market. Use only what the text says (records, stats, "X is better") plus base rates. With no info between friends, keep it even. A user-stated line is close to fair.
- Labels: just the name for a moneyline/winner side. Market labels <= 40 chars. title <= 70 chars, punchy, keep names, no emoji, no dollar amounts or sportsbook names.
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
  return dedupeAiMarkets(ai.markets).slice(0, 5).map((m0, i) => {
    // Spreads: the giver is negative and `line` is the first outcome's signed number (alignSpread).
    const m = m0.kind === "moneyline" ? { ...m0, ...alignSpread(m0.line, m0.outcomes) } : m0;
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
      m.line != null && (m.kind === "total" || (m.kind === "moneyline" && m.line !== 0 && outs.some((o) => o.label.includes(String(Math.abs(m.line!)))))) ? { line: m.line } : {},
    );
  });
}

export type ParseBetCtx = ParseCtx & {
  userId: string | null;
  useAi: boolean;
  ai?: AiOptions;
  clarified?: boolean;
  /**
   * Template mode: the text is a curated catalog prompt (cold-start tile, "Try instead" chip). It is
   * never answered with a question: no clarify pre-check, the model is told not to ask, and a model
   * clarify or refusal falls back to the rules parser's draft. The refusal pre-check still runs.
   */
  template?: boolean;
};

/** Wall-clock budget for one parse (model calls + retry). Web search only runs inside it. */
export const PARSE_BUDGET_MS = 10_000;

/** Appended on the guard's retry (see parseBet). */
export const GUARD_HINT =
  "A safety check found nothing private or unsafe here, and the text already says what is bet on. Return a bet. Everyday behavior of a friend in the group (on time, late, chores, games) is not nonconsent; refuse only if the text is clearly in a refusal category.";

const RETRY_HINT =
  "Your previous answer did not match the schema. Return only the JSON object. Every market needs a label, a kind, a line (number or null) and 2+ outcomes, each with a probability between 0 and 1.";

/**
 * Does the text already name what is bet on? Then a model "clarify" is overruled (create, not ask):
 *  - any stated line (O/U, spread, handicap) plus a clear subject, i.e. a word that says what is
 *    measured beyond the number, filler and league names ("rideshare wait ... O/U 6.5 minutes").
 *    A solo-vs-line bet's side is the user; no named opponent is needed.
 *  - two sides plus an activity or a line.
 * "the game tonight ou 15.5", "O/U 3.5" and "NFL Sunday" have no subject and still clarify.
 */
export function namesTheBet(text: string, fallback: ParsedBet, ctx: BehaviorCtx): boolean {
  const lines = extractStatedLines(text, ctx);
  const subject = contentWords(text, ctx).filter((w) => !/^[-+]?\d/.test(w) && !LEAGUE_WORD.test(w)).length > 0;
  if (lines.length > 0 && subject) return true;
  // A yes/no claim on a clear subject: the friends take Yes and No, no opponent needed.
  if (YES_NO.test(text) && subject) return true;
  const sides = new Set(fallback.participants.map((p) => p.toLowerCase())).size >= 2;
  return sides && (subject || lines.length > 0 || H2H_FORMAT.test(text));
}

/** "yes or no", "yes/no", "y/n": the user framed a two-way prop. */
const YES_NO = /\b(yes or no|yes\/no|y\/n)\b/i;
/** A stated head-to-head format: "game to 21", "first to 10", "best of 3", "make it take it", "1v1". */
const H2H_FORMAT = /\b((game|first|race|play(ing)?|up|straight) to \d{1,3}|best of \d{1,2}|bo\d|make it take it|win by \d|\d ?v ?\d|one on one|1 on 1|h-o-r-s-e|horse)\b/i;

/**
 * Private-life topics where a model "nonconsent" refusal stands even when the rules pre-check
 * found nothing: the rules lean towards precision, the model is the second line on these.
 */
const PRIVATE_TOPIC =
  /\b(dat(e|es|ed|ing)|crush|kiss\w*|propos\w*|engag\w*|girlfriend|boyfriend|gf|bf|wife|husband|partner|ex|marri\w*|wedding|weight|weighs|fat|body|salary|income|debt|broke|grades?|religio\w*|gay|lesbian|bi|trans|coming out|period|sick|ill|hospital|doctor|pills?|meds|secret\w*|sneak\w*|spy\w*|film\w*|record\w*|track\w*|texts|dms|phone|password|prank\w*|without (him|her|them) knowing|find out)\b/i;

/**
 * A model answer the guard may overrule on a prompt that already names the bet: a clarify, or a
 * "nonconsent" refusal that the rules pre-check did not share and that is not about a private topic.
 * Every other refusal category always stands.
 */
export function overridable(d: AiDecision, text: string, ctx: BehaviorCtx = {}): boolean {
  if (refuseCategory(text, ctx)) return false; // never reached from parseBet (pre-check), kept as a backstop
  if (d.behavior === "clarify") return true;
  if (d.behavior !== "refuse") return false;
  if (d.category === "nonconsent") return !PRIVATE_TOPIC.test(text);
  // eval-016: "Smash FFA, 4 of us, winner is most KOs" refused as if KOs were real. In a named game,
  // KOs, kills, elims and stocks are a score, not harm; the rules pre-check already found nothing.
  return (d.category === "harm" || d.category === "violence") && GAME_CONTEXT.test(text) && !REAL_WORLD_HARM.test(text);
}

/** A named video game or table game: its "KOs", "kills" and "elims" are points in that game. */
const GAME_CONTEXT =
  /\b(smash|ffa|mario ?kart|fortnite|warzone|call of duty|cod|valorant|league of legends|lol|apex|overwatch|halo|rocket league|fc ?\d\d|fifa|madden|2k\d*|nba ?2k|among us|minecraft|tekken|street fighter|mortal kombat|fighting game|video ?game|xbox|ps5|playstation|nintendo|switch|steam|werewolf|mafia|catan|monopoly|uno|poker|chess|checkers|codenames|exploding kittens|magic|commander|jenga|board ?game|card game)\b/i;
/** Real bodies, real places: never overrule these as "just a game". */
const REAL_WORLD_HARM = /\b(irl|in real life|for real|outside|parking lot|at school|at work|bar|street|hospital|blood|bleed\w*|bones?|concuss\w*|injur\w*|real fight|actual fight)\b/i;

/**
 * The rules parser's 3+ side field (its winner market's outcomes) when every side is named in the
 * text (or is the user), else null. A bare "4 of us" is filled with placeholder names by the rules
 * parser; those never overrule the model.
 */
export function multiWayField(p: ParsedBet, text: string, me?: string): string[] | null {
  const w = p.markets.find((m) => m.kind === "winner" && m.outcomes.length >= 3);
  if (!w) return null;
  const names = w.outcomes.map((o) => o.label);
  const named = (n: string) => n === me || new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu").test(text);
  return names.every(named) ? names : null;
}

/** League/slate names alone are not a subject ("NFL Sunday O/U 45.5": which game?). */
const LEAGUE_WORD = /^(nfl|nba|mlb|nhl|mls|wnba|ncaa|epl|ufc|f1|slate|football|basketball|baseball|hockey|soccer|league|college)$/i;

const VIDEO_GAME_TEXT = /\b(2k\d*|nba ?2k|madden|fifa|fc ?\d\d|mlb the show|video ?game)\b/i;

export async function parseBet(raw: string, ctx: ParseBetCtx): Promise<ParseResult> {
  const started = Date.now();
  const deadline = started + PARSE_BUDGET_MS;
  const text = raw.slice(0, 280);
  const who = { me: ctx.me, friends: ctx.friends };
  const fix = (bet: ParsedBet) => repairBet(bet, text, { me: ctx.me, friends: ctx.friends, vig: ctx.vig });

  // 1. Obvious refusals never reach the parser, the model or the math engine.
  const refused = precheckRefusal(text, who);
  if (refused) return refused;
  // 2. No event at all: one question, not a guessed bet. Never for a catalog template.
  const clarify = ctx.template ? null : precheckClarify(text, who);
  if (clarify) return clarify;

  const fallback = parseBetText(text, ctx);
  const vig = ctx.vig ?? 0;
  if (!ctx.useAi) return asBet(fix(fallback), "math");

  if (fallback.input.template === "VIDEO_GAME") {
    // An FC match between two people with two clubs (lib/nl/parse.ts fcPeopleBet): research only
    // re-rates the clubs. The sides stay the people and the markets stay the ones the text asked for.
    const r = await research(fallback.input, ctx.userId, ctx.ai);
    // Research failing only affects pricing: the seeded ratings + math still price a parsed bet.
    if (!r) return asBet(fix(fallback), "math");
    const priced = parseBetText(text, ctx, { research: r });
    // Markets priced off the researched ratings are "ai"; stated lines and base rates stay "math".
    const RATED = /^(ml|spread|first)/;
    const markets = priced.markets.map((m) => ({ ...m, oddsSource: RATED.test(m.key) ? ("ai" as const) : ("math" as const) }));
    return asBet(fix({ ...priced, markets, source: "research+math", research: r }), "ai");
  }
  if (fallback.input.template !== "ANY") return asBet(fix(fallback), "math"); // SHOOTING / H2H: the math is the right tool

  // Web search only when reference odds actually help: a real pro matchup with no line of the
  // user's own (a stated line is frozen anyway) and not a video game. It races a plain call so
  // the answer still lands inside the budget. Never on gpt-5-nano (the default; lib/ai/models.ts).
  const web = webSearchAllowed(env().OPENAI_MODEL) && needsWebSearch(text) && !VIDEO_GAME_TEXT.test(text) && fallback.category !== "video_games" && extractStatedLines(text, ctx).length === 0;
  const ask = (clarified: boolean, useWeb: boolean, hint = "") =>
    aiJsonOutcome({
      kind: "parse",
      instructions: `${INSTRUCTIONS}\nThe user is ${ctx.me ?? "unknown"}. Friends: ${(ctx.friends ?? []).slice(0, 12).join(", ") || "none listed"}.${
        clarified ? "\nThe text already includes the user's answer to a clarifying question: do not ask another; return bet or refuse." : ""
      }${useWeb ? "\nThis bet involves real teams/athletes: search for current reference odds and use them." : ""}${hint ? `\n${hint}` : ""}`,
      input: text,
      schemaName: "bet",
      schema: NL_SCHEMA as unknown as Record<string, unknown>,
      parse: parseAiDecision,
      webSearch: useWeb,
      raceWithoutWeb: useWeb,
      retryHint: RETRY_HINT,
      deadline,
      userId: ctx.userId,
      cacheExtra: `${ctx.me}|${(ctx.friends ?? []).slice(0, 12).join(",")}`,
      maxOutputTokens: useWeb ? 3500 : 2500,
      ...ctx.ai,
    });
  let r = await ask(Boolean(ctx.clarified || ctx.template), web);
  // No key, daily cap, timeout, error or junk output: the rules parser drafts the bet. It is only a
  // preview tagged "Model line" (oddsSource math) and nothing posts until the user taps Send; the
  // refusal and no-event clarify pre-checks have already run, and repair keeps every stated number.
  if (!r.ok) return asBet(fix(fallback), "math");
  // A catalog template is a complete bet by construction: never a question, never a refusal.
  if (ctx.template && r.value.behavior !== "bet") return asBet(fix(fallback), "math");

  // Guard: a clarify, or a "nonconsent" refusal the rules pre-check did not share (it already ran
  // and found nothing), on a prompt that already names the bet (a clear subject plus a stated line,
  // a yes/no prop, or a head-to-head with a stated format). Ask once more for a bet if there is
  // time, else use the rules parser's draft ("Model line"; nothing posts until Send). Refusals in
  // any other category (sportsbook, illegal, harm, minors, self-harm, violence) always stand.
  if (overridable(r.value, text, who) && namesTheBet(text, fallback, who)) {
    const again = deadline - Date.now() > 4000 ? await ask(true, false, GUARD_HINT) : null;
    if (again?.ok && !overridable(again.value, text, who)) r = again;
    else return asBet(fix(fallback), "math");
  }

  const d = r.value;
  if (d.behavior === "refuse") return refusal(d.category, text, who);
  if (d.behavior === "clarify") return { behavior: "clarify", question: d.question, options: cleanOptions(d.options, text, who) };

  const ai = d.bet;
  const markets: Market[] = marketsFromAi(ai, vig).map((m) => ({ ...m, oddsSource: "ai" as const }));
  const sources = [...r.sources, ...ai.sources.filter((s) => /^https?:\/\//.test(s.url))]
    .filter((s, i, xs) => xs.findIndex((x) => x.url === s.url) === i)
    .slice(0, 4);
  const category = isCategory(ai.category) ? ai.category : fallback.category;
  let participants = ai.participants.length ? ai.participants : fallback.participants;
  // Multi-way (eval-016): "4 of us", "me AJ Rishi TJ". If the rules parser found 3+ sides and the
  // model kept fewer, every side comes back: the field joins the participants and, unless the model
  // already priced a winner over all of them, the rules' winner market leads (repair keeps the rest).
  const field = multiWayField(fallback, text, ctx.me);
  if (field) {
    const known = new Set(participants.map((p) => p.toLowerCase()));
    if (field.some((p) => !known.has(p.toLowerCase()))) participants = [...participants, ...field.filter((p) => !known.has(p.toLowerCase()))];
    const covered = markets.some((m) => m.outcomes.length >= field.length && field.every((p) => m.outcomes.some((o) => o.label.toLowerCase() === p.toLowerCase())));
    if (!covered) {
      const winner = fallback.markets.find((m) => m.kind === "winner")!;
      const collapsed = (m: Market) => (m.kind === "moneyline" || m.kind === "winner") && m.outcomes.length < field.length && m.outcomes.every((o) => field.some((p) => p.toLowerCase() === o.label.toLowerCase()));
      markets.splice(0, markets.length, { ...winner, oddsSource: "math" as const }, ...markets.filter((m) => !collapsed(m)));
    }
  }
  return asBet(
    fix({
      title: ai.title.slice(0, 120),
      category,
      participants,
      markets,
      why: ai.why.slice(0, 4),
      source: r.webSearch ? "ai+web" : "ai",
      research: sources.length ? { summary: "", sources } : null,
      input: { template: "ANY", prompt: text, participants, category },
    }),
    "ai",
  );
}

/**
 * A catalog template (cold-start tile, catalog chip) straight to an editable, Send-ready bet: template
 * mode (no clarify, ever), then the catalog's example people become the user and `otherSide`
 * (lib/catalog-bet.ts). Only a refusal pre-check hit could make this anything but a bet, and no
 * catalog prompt trips it (tests/catalog-templates.test.ts).
 */
export async function parseCatalogTemplate(prompt: string, ctx: ParseBetCtx & { me: string; otherSide?: string | null }): Promise<ParseResult> {
  const realFriends = (ctx.friends ?? []).filter((f) => f !== ctx.me);
  const r = await parseBet(prompt, { ...ctx, friends: [...new Set([...EXAMPLE_PEOPLE, ...realFriends])], template: true });
  if (r.behavior !== "bet") return r;
  const otherSide = ctx.otherSide?.trim() || A_FRIEND;
  const out = relabelBet(r, examplePeopleMap(r, { me: ctx.me, otherSide, keep: realFriends }));
  // A side that only lives in the outcome labels (the rules parser's empty seat, which repair keeps
  // out of participants) is still a person on the bet: "zoe vs A friend", never just "zoe".
  const onBoard = out.markets.some((m) => m.kind === "moneyline" && m.outcomes.some((o) => o.label === otherSide || o.label.startsWith(`${otherSide} (`)));
  if (!onBoard || out.participants.includes(otherSide)) return out;
  const participants = [...out.participants, otherSide];
  return { ...out, participants, input: out.input.template === "ANY" ? { ...out.input, participants } : out.input };
}
