import "server-only";
import { z } from "zod";
import { aiJsonOutcome, type AiOptions } from "./ai/openai";
import { LIVE_MAX_P, LIVE_MIN_P, clampNormalize, describeMoves, leadIn, mainSides, mathReprice, movedKeys, movesOf, withParlays, type LiveInput, type LiveMarket, type LiveProbs, type LiveReprice } from "./live-math";

/**
 * Live updates, the model half (server only: it goes through lib/ai/openai.ts, the one place that
 * holds the key). Given an open bet and a new update ("halftime, 3-2 Colombia"), ask the model to
 * re-price the open lines like an in-play trader, validate what comes back, and fall back to the
 * pure math in lib/live-math.ts when there is no key, a cap was hit, it timed out or the output was
 * unusable. Parlays are never asked of the model: they are the product of their legs' new prices.
 *
 * Bet.context goes to the model and nowhere else. What is shown under the update is, whenever a
 * score or a clock could be read, a sentence built here from the moves alone (labels and percents:
 * always true to what was stored, and nothing private can ride along). The model's own sentence is
 * used only for updates with no score in them ("Rishi is tilted"), and only after cleanSummary.
 */
export const LIVE_BUDGET_MS = 20_000;

const obj = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required: Object.keys(properties), properties });
const list = (items: Record<string, unknown>) => ({ type: "array", items });

/** Strict schema: one entry per line the model wants to move, a probability for every side of it. */
export const LIVE_AI_SCHEMA = obj({
  summary: { type: "string" },
  markets: list(obj({ key: { type: "string" }, outcomes: list(obj({ key: { type: "string" }, prob: { type: "number" } })) })),
});

export const LIVE_AI_INSTRUCTIONS = `You re-price a friendly bet between friends (no real money) while the game is being played. You are an in-play trader: read the update, work out the state of the game, and give the new fair probability of every side of every open line. Output JSON only.
How to reason:
- Time: work out how much of the game is left (halftime, quarter, minute, "5 minutes left", "first to 11 and it is 8-6"). If nothing is said about time, assume it is around the middle.
- Score: read the score and who is ahead. Team or club names in the update belong to the sides named in the background (people often play as a club or a country). "we" and "they" are relative to the person posting.
- Strength: the pre-game probabilities and the background say who is better. A favorite who is behind still has that edge over the time left; an underdog who is ahead still has that deficit.
- Winner lines: a lead matters more the less time is left. One goal up at halftime in a soccer-like game is roughly 70 to 75 percent for an even match; two up late is above 95.
- Totals and props: compare what has already happened with the line. If the total is already over the line, the over is decided: give it 0.995. If it cannot be reached in the time left, give the under 0.995. Otherwise add what is still expected at the pace of this game and the time left. A prop that has already happened is 0.995; one that can no longer happen is 0.005.
- Lines the update says nothing about and that the score does not change: leave them out. A line you leave out keeps its price.
Rules:
- markets: only lines from the list you were given, by their key, each with every one of its outcome keys and a probability between 0.005 and 0.995. The probabilities of one line add up to 1.
- Never invent a line or an outcome. Never change a line you cannot reason about.
- summary: one plain sentence, at most 140 characters, saying what the update means for the game. Names and the score only: no probabilities, no decimals, no list of lines. Never mention stakes, money, what anyone owes, or anything from the background that is not about the state of the game. No emoji, no semicolons, no dashes used as punctuation.`;

const zOut = z.object({
  summary: z.string().max(600).catch(""),
  markets: z
    .array(z.object({ key: z.string().max(80), outcomes: z.array(z.object({ key: z.string().max(60), prob: z.number() })).max(12) }))
    .max(40)
    .catch([]),
});
export type LiveAiOutput = z.infer<typeof zOut>;

/**
 * Turn the model's JSON into probabilities we will store. Unknown market keys and parlays are
 * ignored; a line needs a finite number for every one of its sides (a two-way line may give one and
 * the other is implied); each probability is clamped to [0.005, 0.995] and the line renormalized.
 * Anything else about that line is dropped, which leaves it unchanged.
 */
export function applyModelOutput(markets: LiveMarket[], raw: unknown): { probs: LiveProbs; summary: string } | null {
  const parsed = zOut.safeParse(raw);
  if (!parsed.success) return null;
  const probs: LiveProbs = {};
  for (const row of parsed.data.markets) {
    const m = markets.find((x) => x.key === row.key);
    if (!m || m.legs?.length || probs[m.key]) continue;
    const given = new Map<string, number>();
    let bad = false;
    for (const o of row.outcomes) {
      if (!m.outcomes.some((x) => x.key === o.key)) continue; // a side this line does not have
      if (!Number.isFinite(o.prob) || o.prob < 0 || o.prob > 1) bad = true; // not a probability: distrust the whole line
      else given.set(o.key, o.prob);
    }
    if (bad) continue;
    if (m.outcomes.length === 2 && given.size === 1) {
      const [k, p] = [...given.entries()][0];
      const other = m.outcomes.find((x) => x.key !== k)!;
      given.set(other.key, 1 - p);
    }
    if (given.size !== m.outcomes.length) continue;
    const next = clampNormalize(m.outcomes.map((o) => Math.min(LIVE_MAX_P, Math.max(LIVE_MIN_P, given.get(o.key)!))));
    probs[m.key] = Object.fromEntries(m.outcomes.map((o, i) => [o.key, next[i]]));
  }
  return { probs, summary: parsed.data.summary };
}

/** Stake amounts and the like must never reach the summary ("$20", "2 meals", "loser buys"). */
const AMOUNTISH = /\$\s?\d|\b\d+(?:\.\d+)?\s?(?:pts|points? each|meals?|favors?|bucks|dollars|cents)\b|\u00a2|\b(?:loser|winner)\s+(?:buys|pays|owes|has to|gets)\b|\bstakes?\b|\bowes?\b/i;

/** One clean line: no emoji, no em or en dash punctuation, no line breaks, at most 200 characters. Empty when unusable. */
export function cleanSummary(raw: string): string {
  const s = raw
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\p{Extended_Pictographic}|\ufe0f|\u200d/gu, "")
    .replace(/\s*[\u2014\u2013]\s*/g, ", ")
    .replace(/\s+/g, " ")
    .trim();
  // A list of raw prices ("0.51; over 5.5 locked 0.995") is not a sentence anyone should read.
  if (s.length < 8 || AMOUNTISH.test(s) || /\b0\.\d{2,}/.test(s) || s.includes(";")) return "";
  return s.length > 200 ? `${s.slice(0, 199).trimEnd()}\u2026` : s;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** What the model sees. The context is in here and only here. */
function modelInput(input: LiveInput): string {
  const lines = input.markets
    .filter((m) => !m.legs?.length)
    .map((m) => ({
      key: m.key,
      kind: m.kind,
      label: m.label,
      line: m.line,
      outcomes: m.outcomes.map((o) => ({ key: o.key, label: o.label, now: round3(o.prob), pregame: round3(o.openProb ?? o.prob) })),
    }));
  return JSON.stringify({
    bet: input.title,
    background: (input.context ?? "").slice(0, 6000) || null,
    created_by: input.creator ?? null,
    lines,
    earlier_updates: input.updates.slice(-10).map((u) => u.text),
    posted_by: input.poster ?? null,
    update: input.text,
  });
}

/**
 * Arithmetic beats opinion: where the math can see a line is already decided (five goals against a
 * 4.5 line, both teams on the board, the final whistle), its price at the clamp replaces whatever the
 * model said for that line. Everything else stays the model's.
 */
export function enforceDecided(modelProbs: LiveProbs, mathProbs: LiveProbs): LiveProbs {
  const out: LiveProbs = { ...modelProbs };
  for (const [key, sides] of Object.entries(mathProbs)) if (Object.values(sides).some((p) => p >= LIVE_MAX_P - 1e-6)) out[key] = sides;
  return out;
}

/**
 * When the update carries a score the math could read (who leads, by how much, how far along), the
 * math prices every line it understands and the model only fills in the rest (player props, lines in
 * words). A small model has been seen to move the winner line toward the side that is behind.
 */
export function preferMath(modelProbs: LiveProbs, mathProbs: LiveProbs): LiveProbs {
  return { ...modelProbs, ...mathProbs };
}

export type RepriceOpts = { userId?: string | null; ai?: AiOptions; /** false: skip the model (tests, tooling) */ useAi?: boolean };

/**
 * New prices for one update: the model's when it answers usefully in time, the math otherwise.
 * Never throws. `probs` holds only lines that moved, parlays included.
 */
export async function repriceForUpdate(input: LiveInput, opts: RepriceOpts = {}): Promise<LiveReprice> {
  const math = () => {
    const { probs, summary } = mathReprice(input);
    return { probs, summary, source: "math" as const };
  };
  if (opts.useAi === false || !input.markets.some((m) => !m.legs?.length)) return math();
  const r = await aiJsonOutcome({
    kind: "live-update",
    instructions: LIVE_AI_INSTRUCTIONS,
    input: modelInput(input),
    schemaName: "live_update_prices",
    schema: LIVE_AI_SCHEMA,
    parse: (raw) => applyModelOutput(input.markets, raw),
    webSearch: false,
    deadline: Date.now() + LIVE_BUDGET_MS,
    maxOutputTokens: 3000,
    userId: opts.userId,
    ...opts.ai,
  });
  if (!r.ok) return math();
  const byMath = mathReprice(input);
  const plain = Object.fromEntries(Object.entries(byMath.probs).filter(([k]) => !input.markets.find((m) => m.key === k)?.legs?.length));
  const scoreRead = Boolean(leadIn(byMath.reading)) && Object.keys(plain).length > 0;
  const priced = scoreRead ? preferMath(r.value.probs, plain) : enforceDecided(r.value.probs, plain);
  // Keep real moves only, then derive the parlays.
  const moved = new Set(movedKeys(input.markets, priced));
  const kept: LiveProbs = Object.fromEntries(Object.entries(priced).filter(([k]) => moved.has(k)));
  const all = withParlays(input.markets, kept);
  for (const k of Object.keys(all)) if (!movedKeys(input.markets, { [k]: all[k] }).length) delete all[k];
  const moves = movesOf(input.markets, all, undefined, mainSides(input.markets)?.market.key);
  // "Halftime, 3-2" when the update had a score or a clock in it; then the sentence is ours, from the moves.
  const lead = leadIn(byMath.reading);
  const summary = lead ? describeMoves(lead, moves, "No line moved on that.") : cleanSummary(r.value.summary) || describeMoves("", moves, "No line moved on that.");
  return { probs: all, summary: summary.slice(0, 280), source: "ai" };
}
