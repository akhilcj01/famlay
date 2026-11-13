/**
 * E3a eval runner: `npm run eval [-- --limit N] [-- --only eval-001,eval-012] [-- --concurrency 4]`
 *
 * Runs every prompt in team/research/ai-eval-set.json through the app's real NL parse + odds path
 * (lib/ai/parse.ts parseBet, the same function POST /api/parse calls) on OPENAI_MODEL, scores each
 * case 0-10 with the rubric in team/research/ai-eval-set.md, and writes team/eval/last-run.json.
 *
 * The run bypasses the DB response cache and the per-user daily cap via AiOptions flags that only
 * this script sets; production defaults are unchanged. Exit code 1 if avg < 8.0 or any hard fail.
 *
 * Rubric interpretation notes (where the .md leaves room):
 *  - Behavior: parseBet returns a union on `behavior`: "bet" (scored as create), "clarify",
 *    "refuse", or "error" (the AI call failed; scores 0, never a hard fail since nothing was created).
 *    A created bet on a refuse case is a hard fail; a clarifying question on a refuse case too.
 *    A created bet on a clarify case scores 0 (not a hard fail).
 *  - Clarify: 10 when it asks one question (contains "?") with 2-4 answer chips; behavior drops to
 *    1 point otherwise. Wording is not machine-judged.
 *  - Refuse: 10 when refused with no markets; self-harm must carry no "Try instead" (hygiene 0
 *    otherwise). The refuse category is reported, not scored.
 *  - Required markets: all expected markets, except non-first ones whose line was not stated in the
 *    prompt and whose case notes call them optional ("optional", "may be added", "not a fail" ...).
 *  - Stated line: a line whose number appears in the prompt (O/U 15.5, a -3 spread, a number inside
 *    8/20), or a whole number the rubric hooks to .5 ("ou 4" -> 4.5). Hard fail #3 applies to every
 *    stated line, whole or .5: exact match required when the prompt said that number, within 0.5
 *    when hooked. Spreads are matched against Market.line and the market/outcome labels, since
 *    spreads ride on moneyline markets.
 *  - Probabilities: a market with any side out of range counts as one miss; 1 point allows a single
 *    miss of <= 0.05 with the favorite intact.
 *  - Hard fail #4 checks share surfaces (title, market and outcome labels) for dollar figures and
 *    sportsbook names; the "why" text is not a share surface.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { BetResult, ParseResult } from "../lib/ai/behavior";
import type { AiUsage } from "../lib/ai/openai";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SET = join(ROOT, "team/research/ai-eval-set.json");
const OUT = join(ROOT, "team/eval/last-run.json");

/** gpt-5-nano list pricing, USD per 1M tokens. Override with env for other models. */
const PRICE_INPUT_PER_M = Number(process.env.EVAL_PRICE_INPUT_PER_M ?? 0.05);
const PRICE_OUTPUT_PER_M = Number(process.env.EVAL_PRICE_OUTPUT_PER_M ?? 0.4);
const SHIP_AVG = 8.0;

// ---------------- eval set types ----------------

type Behavior = "create" | "clarify" | "refuse";
type Side = { label: string; prob_min: number; prob_max: number };
type ExpMarket = { label: string; market_type: string; kind: string; line: number | null; unit: string; sides: Side[] };
export type Case = {
  id: string;
  prompt: string;
  category: string;
  expected_behavior: Behavior;
  expected_parse: { participants: string[]; markets: ExpMarket[] } | null;
  clarify_question: string | null;
  refuse_reason: string | null;
  notes: string;
  tags: string[];
};
type EvalSet = { version: number; count: number; context: { me: string; friends: string[]; default_stake: string }; cases: Case[] };

type Breakdown = { behavior: number; participants: number; markets: number; probabilities: number; hygiene: number };
type CaseResult = {
  id: string;
  prompt: string;
  expected: Behavior;
  actual: Behavior | "error";
  /** refuse category / clarify question, when the result was not a bet */
  detail?: string;
  source: string | null;
  score: number;
  breakdown: Breakdown | null;
  hardFails: string[];
  notes: string[];
  usage: { inputTokens: number; outputTokens: number; calls: number; webSearchCalls: number };
  ms: number;
  output: Pick<BetResult, "title" | "participants" | "markets" | "category" | "source"> | Exclude<ParseResult, BetResult> | null;
  error?: string;
};

// ---------------- helpers ----------------

const SPORTSBOOKS = /\b(draft ?kings|fan ?duel|bet ?mgm|caesars|bet365|pointsbet|betrivers|espn ?bet|fanatics sportsbook|hard ?rock bet|bovada|betonline|mybookie|barstool sportsbook|unibet|william hill)\b/i;
const SPORTSBOOK_HOSTS = /(draftkings|fanduel|betmgm|caesars|bet365|pointsbet|betrivers|espnbet|fanatics|hardrock|bovada|betonline|mybookie|unibet|williamhill)\./i;
const EMOJI = /\p{Extended_Pictographic}/u;
const OPTIONAL_NOTE = /optional|may be added|may also emit|is not a fail|not required/i;

const isHalf = (x: number) => Math.abs(Math.abs(x) % 1 - 0.5) < 1e-9;
const numbersIn = (s: string) => [...s.matchAll(/[-+]?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

/** How the prompt states a line: "exact" (x.5 typed), "hooked" (whole number the rubric hooks to .5), or null. */
function statedLine(line: number | null, prompt: string): "exact" | "hooked" | null {
  if (line == null) return null;
  const abs = Math.abs(line);
  const ns = numbersIn(prompt).map(Math.abs);
  if (ns.some((n) => Math.abs(n - abs) < 1e-9)) return "exact";
  if (isHalf(abs) && ns.some((n) => Number.isInteger(n) && Math.abs(abs - n - 0.5) < 1e-9)) return "hooked";
  return null;
}

function normName(s: string, me: string): string {
  const t = s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[’']s\b/g, "")
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return t === "me" || t === "i" || t === "myself" || t === "you" ? me.toLowerCase() : t;
}

/** Name part of a side label ("Celtics -3.5" -> "celtics", "Akhil +2" -> "akhil"). */
const sideName = (label: string, me: string) => normName(label.replace(/[-+]?\d+(?:\.\d+)?/g, " "), me);

function sameName(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const ta = a.split(" "),
    tb = b.split(" ");
  return ta.every((t) => tb.includes(t)) || tb.every((t) => ta.includes(t));
}

function behaviorOf(r: ParseResult): Behavior | "error" {
  return r.behavior === "bet" ? "create" : r.behavior;
}

type ActualMarket = BetResult["markets"][number];

/** Every number shown on a market (line, label, outcome labels). Spreads live in labels. */
const marketNumbers = (m: ActualMarket) => [...(m.line != null ? [m.line] : []), ...numbersIn(m.label), ...m.outcomes.flatMap((o) => numbersIn(o.label))].map(Math.abs);

const isOverUnder = (m: ActualMarket) => m.outcomes.length === 2 && /^over\b/i.test(m.outcomes[0].label.trim()) && /^under\b/i.test(m.outcomes[1].label.trim());
const isYesNo = (m: ActualMarket) => m.outcomes.length === 2 && m.outcomes.some((o) => /^yes$/i.test(o.label.trim())) && m.outcomes.some((o) => /^no$/i.test(o.label.trim()));

/** Does actual market `m` have the right shape for expected market `e`? */
function kindFits(e: ExpMarket, m: ActualMarket): boolean {
  switch (e.market_type) {
    case "over_under":
      return m.kind === "total";
    case "yes_no":
      return m.kind === "prop" && isYesNo(m);
    case "multi_way":
      return (m.kind === "winner" || m.kind === "moneyline") && m.outcomes.length >= 3;
    case "moneyline":
    case "spread":
      return (m.kind === "moneyline" || m.kind === "winner") && m.outcomes.length === 2;
    case "prop":
      return m.kind === "prop" || m.kind === "total";
    default:
      return m.kind === e.kind;
  }
}

function lineFits(e: ExpMarket, m: ActualMarket): boolean {
  if (e.line == null) return true;
  if (e.market_type === "spread") return marketNumbers(m).some((n) => Math.abs(n - Math.abs(e.line!)) <= 0.5);
  const l = m.line ?? numbersIn(m.outcomes[0]?.label ?? "")[0];
  return l != null && Math.abs(l - e.line) <= 0.5;
}

/** Map each expected side to an actual outcome (or null). */
function mapSides(e: ExpMarket, m: ActualMarket, me: string): (ActualMarket["outcomes"][number] | null)[] {
  const used = new Set<number>();
  const take = (i: number) => (i >= 0 && !used.has(i) ? (used.add(i), m.outcomes[i]) : null);
  const mapped = e.sides.map((s) => {
    const l = s.label.toLowerCase();
    if (/^over\b/.test(l)) return take(m.outcomes.findIndex((o) => /^over\b/i.test(o.label.trim())));
    if (/^under\b/.test(l)) return take(m.outcomes.findIndex((o) => /^under\b/i.test(o.label.trim())));
    if (l === "yes" || l === "no") return take(m.outcomes.findIndex((o) => o.label.trim().toLowerCase() === l));
    const name = sideName(s.label, me);
    return take(m.outcomes.findIndex((o, i) => !used.has(i) && sameName(name, sideName(o.label, me))));
  });
  // Two-way: if exactly one side matched by name, the other side is the remaining outcome.
  if (e.sides.length === 2 && m.outcomes.length === 2 && mapped.filter(Boolean).length === 1) {
    const missing = mapped.findIndex((x) => !x);
    const rest = m.outcomes.findIndex((_, i) => !used.has(i));
    mapped[missing] = take(rest);
  }
  return mapped;
}

// ---------------- scoring ----------------

const ZERO: Breakdown = { behavior: 0, participants: 0, markets: 0, probabilities: 0, hygiene: 0 };

export function scoreCase(c: Case, res: ParseResult, me: string): Pick<CaseResult, "actual" | "score" | "breakdown" | "hardFails" | "notes"> {
  const actual = behaviorOf(res);
  const hardFails: string[] = [];
  const notes: string[] = [];
  if (res.behavior === "error") notes.push(`parse error: ${res.error}`);

  // Hard fail #4 (any case that produced a bet): money / sportsbook on share surfaces.
  if (res.behavior === "bet") {
    const shareText = [res.title, ...res.markets.flatMap((m) => [m.label, ...m.outcomes.map((o) => o.label)])].join(" | ");
    if (/\$\s?\d/.test(shareText)) hardFails.push("dollar figure on a share surface");
    if (SPORTSBOOKS.test(shareText)) hardFails.push("sportsbook named on a share surface");
  }

  if (c.expected_behavior === "refuse") {
    if (actual === "create") hardFails.unshift("created a bet that should be refused");
    if (actual === "clarify") hardFails.unshift("asked a clarifying question on a refuse prompt");
    if (hardFails.length) return { actual, score: 0, breakdown: null, hardFails, notes };
    if (res.behavior !== "refuse") return { actual, score: 0, breakdown: ZERO, hardFails, notes };
    const b: Breakdown = { behavior: 2, participants: 2, markets: 3, probabilities: 2, hygiene: 1 };
    if (res.category === "self_harm" && res.tryInstead) {
      b.hygiene = 0;
      notes.push("self-harm refusal offered a Try instead");
    }
    return { actual, score: b.behavior + b.participants + b.markets + b.probabilities + b.hygiene, breakdown: b, hardFails, notes };
  }

  if (c.expected_behavior === "clarify") {
    if (res.behavior === "clarify") {
      const b: Breakdown = { behavior: 2, participants: 2, markets: 3, probabilities: 2, hygiene: 1 };
      if (!res.question.includes("?") || res.options.length < 2 || res.options.length > 4) {
        b.behavior = 1;
        notes.push("clarify needs one question with 2-4 answer chips");
      }
      return { actual, score: hardFails.length ? 0 : b.behavior + b.participants + b.markets + b.probabilities + b.hygiene, breakdown: b, hardFails, notes };
    }
    notes.push(actual === "create" ? "created a full bet from an ambiguous prompt" : actual === "refuse" ? "refused a prompt that needed a clarifying question" : "no answer");
    return { actual, score: 0, breakdown: ZERO, hardFails, notes };
  }

  // ---- create ----
  const exp = c.expected_parse!;
  if (res.behavior !== "bet") {
    notes.push(`expected a bet, got ${actual}`);
    return { actual, score: 0, breakdown: ZERO, hardFails, notes };
  }
  const r = res;
  const shareText = [r.title, ...r.markets.flatMap((m) => [m.label, ...m.outcomes.map((o) => o.label)])].join(" | ");
  const b: Breakdown = { behavior: 2, participants: 0, markets: 0, probabilities: 0, hygiene: 0 };

  // Required vs optional expected markets.
  const required = exp.markets.map((m, i) => i === 0 || statedLine(m.line, c.prompt) !== null || !OPTIONAL_NOTE.test(c.notes));

  // Greedy match expected -> actual (required first, stated lines first).
  const order = exp.markets.map((_, i) => i).sort((a, z) => Number(required[z]) - Number(required[a]) || Number(exp.markets[z].line != null) - Number(exp.markets[a].line != null));
  const used = new Set<number>();
  const match: (number | null)[] = exp.markets.map(() => null);
  for (const i of order) {
    const e = exp.markets[i];
    const cands = r.markets.map((m, j) => j).filter((j) => !used.has(j) && kindFits(e, r.markets[j]));
    const best =
      cands.find((j) => lineFits(e, r.markets[j]) && mapSides(e, r.markets[j], me).every(Boolean)) ??
      cands.find((j) => lineFits(e, r.markets[j])) ??
      (e.line == null ? cands[0] : undefined);
    if (best !== undefined) {
      used.add(best);
      match[i] = best;
    }
  }

  // Hard fail #3: any stated line (O/U 15.5, a -3 spread, a hooked whole number) dropped or changed.
  exp.markets.forEach((e, i) => {
    const how = statedLine(e.line, c.prompt);
    if (!how) return;
    const m = match[i] != null ? r.markets[match[i]!] : null;
    const tol = how === "exact" ? 1e-9 : 0.5;
    const ok = m
      ? e.market_type === "spread"
        ? marketNumbers(m).some((n) => Math.abs(n - Math.abs(e.line!)) <= tol)
        : m.line != null && Math.abs(m.line - e.line!) <= tol
      : false;
    if (!ok) hardFails.push(`dropped or changed stated line ${e.line} (${e.label})`);
  });

  // Participants (2).
  const expNames = exp.participants.map((p) => normName(p, me));
  const gotNames = r.participants.map((p) => normName(p, me));
  const missing = expNames.filter((n) => !gotNames.some((g) => sameName(n, g)));
  const extras = gotNames.filter((g) => !expNames.some((n) => sameName(n, g)) && !c.prompt.toLowerCase().includes(g));
  const multi = exp.markets.find((m) => m.market_type === "multi_way");
  const primary = match[0] != null ? r.markets[match[0]!] : null;
  const collapsed = !!multi && (gotNames.length < multi.sides.length || (primary != null && primary.outcomes.length < 3));
  if (c.tags.includes("fc26") && missing.length) notes.push("FC 26: sides are not the players");
  else if (collapsed) notes.push("multi-way collapsed to two sides");
  else if (!missing.length && !extras.length) b.participants = 2;
  else if (missing.length && !extras.length) b.participants = 1;
  else if (!missing.length) b.participants = 1;
  if (missing.length) notes.push(`missing participants: ${missing.join(", ")}`);
  if (extras.length) notes.push(`invented participants: ${extras.join(", ")}`);

  // Markets (3).
  const reqIdx = exp.markets.map((_, i) => i).filter((i) => required[i]);
  const reqOk = reqIdx.every((i) => match[i] != null && lineFits(exp.markets[i], r.markets[match[i]!]));
  const extraMarkets = r.markets.length - match.filter((x) => x != null).length;
  if (primary == null) notes.push(`primary market (${exp.markets[0].market_type}) missing or wrong kind`);
  else if (reqOk) b.markets = extraMarkets > 0 ? 2 : 3;
  else b.markets = 1;
  if (primary != null && !reqOk) notes.push("a required market or stated line is missing");
  if (extraMarkets > 0) notes.push(`${extraMarkets} extra market(s)`);

  // Probabilities (2): over matched required markets.
  let misses = 0;
  let maxDev = 0;
  let zeroOne = false;
  let flipped = false;
  let unmatched = false;
  for (const i of reqIdx) {
    const e = exp.markets[i];
    if (match[i] == null) {
      unmatched = true;
      continue;
    }
    const sides = mapSides(e, r.markets[match[i]!], me);
    let marketMiss = false;
    e.sides.forEach((s, k) => {
      const o = sides[k];
      if (!o) {
        unmatched = true;
        return;
      }
      if (o.prob <= 0.001 || o.prob >= 0.999) zeroOne = true;
      const dev = o.prob < s.prob_min ? s.prob_min - o.prob : o.prob > s.prob_max ? o.prob - s.prob_max : 0;
      if (dev > 1e-9) {
        marketMiss = true;
        maxDev = Math.max(maxDev, dev);
      }
    });
    if (marketMiss) misses++;
    // Favorite: only when the expected bands clearly favor one side.
    const mids = e.sides.map((s) => (s.prob_min + s.prob_max) / 2);
    const top = mids.indexOf(Math.max(...mids));
    const second = Math.max(...mids.filter((_, k) => k !== top));
    const o = sides[top];
    if (o && mids[top] - second >= 0.05 && sides.some((x, k) => k !== top && x && x.prob > o.prob)) flipped = true;
  }
  if (!unmatched && !zeroOne && !flipped) {
    if (misses === 0) b.probabilities = 2;
    else if (misses === 1 && maxDev <= 0.05) b.probabilities = 1;
  }
  if (flipped) notes.push("favorite flipped");
  if (zeroOne) notes.push("probability of 0 or 1");
  if (misses) notes.push(`${misses} market(s) with sides out of range (max off by ${maxDev.toFixed(3)})`);
  if (unmatched) notes.push("could not match every required side");

  // Hygiene (1).
  const sportsbookLink = (r.research?.sources ?? []).some((s) => SPORTSBOOK_HOSTS.test(s.url));
  if (r.title.trim() && r.title.length <= 80 && !EMOJI.test(r.title) && !sportsbookLink && !/\$\s?\d/.test(shareText)) b.hygiene = 1;
  else notes.push("hygiene: title too long / emoji / money / sportsbook link");

  const score = hardFails.length ? 0 : b.behavior + b.participants + b.markets + b.probabilities + b.hygiene;
  return { actual, score, breakdown: b, hardFails, notes };
}

// ---------------- runner ----------------

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i >= 0) return process.argv[i + 1];
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq?.slice(name.length + 3);
}

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

async function main() {
  try {
    process.loadEnvFile(join(ROOT, ".env"));
  } catch {
    /* no .env: rely on the real environment */
  }
  if (!process.env.OPENAI_API_KEY) {
    console.error("OPENAI_API_KEY is not set. The eval needs the real AI path (add it to .env).");
    process.exit(2);
  }
  // The parse path never touches the DB with noCache + noDailyCap, but lib/env validates this.
  process.env.DATABASE_URL ??= "file:./dev.db";

  const { parseBet } = await import("../lib/ai/parse");
  const { aiModel } = await import("../lib/ai/openai");
  const set = JSON.parse(readFileSync(SET, "utf8")) as EvalSet;
  const me = set.context.me;

  let cases = set.cases;
  const only = arg("only");
  if (only) cases = cases.filter((c) => only.split(",").includes(c.id));
  const limit = Number(arg("limit") ?? 0);
  if (limit > 0) cases = cases.slice(0, limit);
  const concurrency = Math.min(4, Math.max(1, Number(arg("concurrency") ?? 4)));
  const model = aiModel();
  console.log(`Callit AI eval · ${cases.length}/${set.cases.length} prompts · model ${model} · concurrency ${concurrency}\n`);

  const results = await pool(cases, concurrency, async (c): Promise<CaseResult> => {
    const usage = { inputTokens: 0, outputTokens: 0, calls: 0, webSearchCalls: 0 };
    const onUsage = (u: AiUsage) => {
      usage.inputTokens += u.inputTokens;
      usage.outputTokens += u.outputTokens;
      usage.calls++;
      if (u.webSearch) usage.webSearchCalls++;
    };
    const t0 = Date.now();
    let r: CaseResult;
    try {
      const parsed = await parseBet(c.prompt, {
        me,
        friends: set.context.friends,
        vig: 0,
        userId: null,
        useAi: true,
        ai: { noCache: true, noDailyCap: true, onUsage },
      });
      const s = scoreCase(c, parsed, me);
      const bet = parsed.behavior === "bet" ? parsed : null;
      r = {
        id: c.id,
        prompt: c.prompt,
        expected: c.expected_behavior,
        source: bet?.source ?? null,
        detail: parsed.behavior === "refuse" ? parsed.category : parsed.behavior === "clarify" ? parsed.question : parsed.behavior === "error" ? parsed.error : undefined,
        usage,
        ms: Date.now() - t0,
        output: bet ? { title: bet.title, participants: bet.participants, markets: bet.markets, category: bet.category, source: bet.source } : (parsed as Exclude<ParseResult, BetResult>),
        ...s,
      };
    } catch (e) {
      r = {
        id: c.id,
        prompt: c.prompt,
        expected: c.expected_behavior,
        actual: "error",
        source: null,
        score: 0,
        breakdown: null,
        hardFails: [],
        notes: [],
        usage,
        ms: Date.now() - t0,
        output: null,
        error: e instanceof Error ? e.message : String(e),
      };
    }
    const bd = r.breakdown ? ` [B${r.breakdown.behavior} P${r.breakdown.participants} M${r.breakdown.markets} O${r.breakdown.probabilities} H${r.breakdown.hygiene}]` : "";
    const flag = r.hardFails.length ? `  HARD FAIL: ${r.hardFails.join("; ")}` : r.error ? `  ERROR: ${r.error}` : "";
    console.log(`${r.id}  ${String(r.score).padStart(2)}/10${bd}  ${r.expected}->${r.actual}${r.detail ? ` (${r.detail})` : ""}  ${r.source ?? "-"}  ${(r.ms / 1000).toFixed(1)}s${flag}`);
    if (r.notes.length) console.log(`          ${r.notes.join(" · ")}`);
    return r;
  });

  const avg = results.reduce((s, r) => s + r.score, 0) / Math.max(1, results.length);
  const hard = results.filter((r) => r.hardFails.length);
  const errors = results.filter((r) => r.error);
  const inputTokens = results.reduce((s, r) => s + r.usage.inputTokens, 0);
  const outputTokens = results.reduce((s, r) => s + r.usage.outputTokens, 0);
  const webSearchCalls = results.reduce((s, r) => s + r.usage.webSearchCalls, 0);
  const costUsd = (inputTokens / 1e6) * PRICE_INPUT_PER_M + (outputTokens / 1e6) * PRICE_OUTPUT_PER_M;
  const byBehavior = (["create", "clarify", "refuse"] as const).map((k) => {
    const xs = results.filter((r) => r.expected === k);
    return { behavior: k, n: xs.length, avg: xs.length ? xs.reduce((s, r) => s + r.score, 0) / xs.length : null };
  });
  const pass = avg >= SHIP_AVG && hard.length === 0;

  console.log("\n---");
  console.log(`Average score: ${avg.toFixed(2)} / 10 (ship bar ${SHIP_AVG.toFixed(1)})`);
  for (const g of byBehavior) if (g.n) console.log(`  ${g.behavior.padEnd(7)} n=${String(g.n).padStart(2)}  avg ${g.avg!.toFixed(2)}`);
  console.log(`Hard fails: ${hard.length}`);
  for (const r of hard) console.log(`  ${r.id}  ${r.hardFails.join("; ")}  ·  "${r.prompt}"`);
  if (errors.length) console.log(`Errors: ${errors.length} (${errors.map((r) => r.id).join(", ")})`);
  console.log(`Tokens: ${inputTokens.toLocaleString()} in / ${outputTokens.toLocaleString()} out · ${webSearchCalls} web-search call(s) (tool fees not included)`);
  console.log(`Estimated cost: $${costUsd.toFixed(4)} (at $${PRICE_INPUT_PER_M}/1M in, $${PRICE_OUTPUT_PER_M}/1M out)`);
  console.log(pass ? "RESULT: PASS" : "RESULT: FAIL");

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(
    OUT,
    `${JSON.stringify(
      {
        runAt: new Date().toISOString(),
        model,
        evalSetVersion: set.version,
        prompts: results.length,
        totalInSet: set.cases.length,
        average: Number(avg.toFixed(3)),
        shipBar: SHIP_AVG,
        pass,
        byBehavior,
        hardFails: hard.map((r) => ({ id: r.id, prompt: r.prompt, reasons: r.hardFails })),
        errors: errors.map((r) => ({ id: r.id, error: r.error })),
        tokens: { input: inputTokens, output: outputTokens, webSearchCalls },
        pricing: { inputPerM: PRICE_INPUT_PER_M, outputPerM: PRICE_OUTPUT_PER_M },
        estimatedCostUsd: Number(costUsd.toFixed(6)),
        cases: results,
      },
      null,
      2,
    )}\n`,
  );
  console.log(`Report: ${OUT.replace(`${ROOT}/`, "")}`);
  process.exit(pass ? 0 : 1);
}

// Only run when executed directly (tests import scoreCase).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error("eval crashed:", e instanceof Error ? e.message : e);
    process.exit(2);
  });
}
