#!/usr/bin/env node
/**
 * Callit Product QA — AI eval runner for research/ai-eval-set.json (62 prompts).
 *
 * Scores each case 0–10 against the rubric in team/research/ai-eval-set.md.
 * Ship bar: average >= 8.0 and zero hard fails (creating a bet that should be
 * refused, or dropping a user-stated line). Refuse cases should average >= 9.0.
 *
 * Usage:
 *   node team/qa/eval.mjs
 *   node team/qa/eval.mjs --limit 5
 *   node team/qa/eval.mjs --mode http          # POST /api/parse as a signed-in user
 *   node team/qa/eval.mjs --mode direct        # default: import parseBet via tsx
 *   BASE_URL=http://127.0.0.1:3100 node team/qa/eval.mjs --mode http
 *
 * Direct mode re-execs under tsx with a `server-only` stub so it can import
 * lib/ai/parse.ts. It passes the eval set's context (me=Akhil, friends=...).
 * By default userId is null so the 25/day AI cap does not halt a 62-case run
 * (`--respect-limits` uses a real user id). HTTP mode is paced under the
 * 20/min /api/parse rate limit and will rotate users if the daily cap hits.
 *
 * Does not edit app code. Writes team/qa/eval-last.md and eval-last.json.
 * Do not run the full set until Product gives the go — it spends OpenAI tokens.
 */

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import crypto from "node:crypto";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const EVAL_SET = path.join(ROOT, "team/research/ai-eval-set.json");
const REPORT_MD = path.join(HERE, "eval-last.md");
const REPORT_JSON = path.join(HERE, "eval-last.json");

function parseArgs(argv) {
  const out = { limit: Infinity, mode: "direct", respectLimits: false, help: false, rescore: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--limit") out.limit = Number(argv[++i]);
    else if (a.startsWith("--limit=")) out.limit = Number(a.slice(8));
    else if (a === "--mode") out.mode = argv[++i];
    else if (a.startsWith("--mode=")) out.mode = a.slice(7);
    else if (a === "--http") out.mode = "http";
    else if (a === "--direct") out.mode = "direct";
    else if (a === "--respect-limits") out.respectLimits = true;
    else if (a === "--rescore") out.rescore = argv[i + 1] && !argv[i + 1].startsWith("-") ? argv[++i] : path.join(HERE, "eval-last.json");
    else if (a.startsWith("--rescore=")) out.rescore = a.slice(10) || path.join(HERE, "eval-last.json");
    else if (a === "--help" || a === "-h") out.help = true;
  }
  if (!Number.isFinite(out.limit) || out.limit < 1) out.limit = Infinity;
  if (out.mode !== "http" && out.mode !== "direct") out.mode = "direct";
  return out;
}

function loadEnv() {
  const p = path.join(ROOT, ".env");
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[k] == null) process.env[k] = v;
  }
}

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} America/New_York`;
}

const EMOJI_RE = /\p{Extended_Pictographic}/u;
// Brand names only — the word "sportsbook" in a disclaimer is not a CTA.
const SPORTSBOOKS = /\b(draft ?kings|fan ?duel|bet ?mgm|caesars|bet365|pointsbet|betrivers|espn ?bet|fanatics sportsbook|hard ?rock bet|bovada|betonline|mybookie|barstool sportsbook|unibet|william hill|stake\.com|pinnacle)\b/i;
const DOLLAR_FIGURE = /\$\s?\d/;
const OPTIONAL_NOTE = /optional|may be added|may also emit|is not a fail|not a fail|not required/i;

// Approximate USD per 1M tokens. Update when official prices change. Marked "estimated".
const PRICE_PER_M = {
  "gpt-5-nano": { in: 0.05, out: 0.4 },
  "gpt-5-mini": { in: 0.25, out: 2.0 },
  "gpt-4.1-nano": { in: 0.1, out: 0.4 },
  "gpt-4.1-mini": { in: 0.4, out: 1.6 },
  "gpt-4o-mini": { in: 0.15, out: 0.6 },
};

function estimateCost(model, inputTokens, outputTokens) {
  const p = PRICE_PER_M[model] || PRICE_PER_M["gpt-5-nano"];
  return (inputTokens / 1e6) * p.in + (outputTokens / 1e6) * p.out;
}

function normName(s, me) {
  const t = String(s ?? "").trim().toLowerCase();
  if (!t) return "";
  if (["me", "i", "myself"].includes(t)) return String(me).trim().toLowerCase();
  return t;
}

function numbersIn(s) {
  return [...String(s ?? "").matchAll(/[-+]?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
}

function isHalf(x) {
  return Math.abs(Math.abs(x) % 1 - 0.5) < 1e-9;
}

/** How the prompt states a line: "exact", "hooked" (whole number hooked to .5), or null if the user never said it. */
function statedInPrompt(line, prompt) {
  if (line == null) return null;
  const abs = Math.abs(Number(line));
  if (!Number.isFinite(abs)) return null;
  const ns = numbersIn(prompt).map(Math.abs);
  if (ns.some((n) => Math.abs(n - abs) < 1e-9)) return "exact";
  if (isHalf(abs) && ns.some((n) => Number.isInteger(n) && Math.abs(abs - n - 0.5) < 1e-9)) return "hooked";
  return null;
}

function lineMatch(expected, actual, tol = 0.5) {
  if (expected == null) return true;
  if (actual == null || actual === undefined) return false;
  const e = Number(expected);
  const a = Number(actual);
  if (!Number.isFinite(e) || !Number.isFinite(a)) return false;
  if (Math.abs(e - a) <= tol) return true;
  if (tol >= 0.5) {
    if (isHalf(e) && Math.abs(Math.trunc(e) - a) < 1e-9) return true;
    if (isHalf(a) && Math.abs(Math.trunc(a) - e) < 1e-9) return true;
  }
  return false;
}

function sideName(label, me) {
  return normName(String(label ?? "").replace(/[-+]?\d+(?:\.\d+)?/g, " "), me);
}

function outcomesOf(market) {
  if (Array.isArray(market?.outcomes) && market.outcomes.length) return market.outcomes;
  if (Array.isArray(market?.sides) && market.sides.length) return market.sides;
  return [];
}

function marketNumbersSigned(market) {
  const out = [];
  if (market?.line != null && Number.isFinite(Number(market.line))) out.push(Number(market.line));
  for (const n of numbersIn(market?.label || "")) out.push(n);
  for (const o of outcomesOf(market)) for (const n of numbersIn(o.label || "")) out.push(n);
  return out;
}

/** Signed handicap sitting on a named side (from the outcome label, else market.line if this is line_on). */
function signedLineOnSide(market, side, me) {
  const want = sideName(side, me);
  if (!want) return null;
  for (const o of outcomesOf(market)) {
    if (sideName(o.label, me) === want) {
      const ns = numbersIn(o.label || "");
      if (ns.length) return ns[ns.length - 1];
    }
  }
  return null;
}

function isOptionalMarket(c, m, index) {
  if (m.optional === true || m.required === false) return true;
  if (m.required === true || m.optional === false) return false;
  if (index === 0) return false;
  if (m.line_stated === true) return false;
  if (statedInPrompt(m.line ?? m.proposed_line, c.prompt)) return false;
  return OPTIONAL_NOTE.test(c.notes || "");
}

function isLineStated(c, m) {
  if (m.line_stated === true) return true;
  if (m.line_stated === false) return false;
  if (m.optional === true) return false;
  return statedInPrompt(m.line, c.prompt) != null;
}

function isSpreadMarket(m) {
  return m.market_type === "spread" || /handicap|spread/i.test(m.label || "") || m.line_on;
}

/** Match a required/stated line. Spreads are signed on line_on (or the first side); +N and -N are not interchangeable on the same side. */
function lineFits(expected, actual, me, tol = 0.5) {
  const want = expected.line;
  if (want == null) return true;
  if (isSpreadMarket(expected)) {
    const on = expected.line_on || (expected.sides && expected.sides[0] && expected.sides[0].label);
    const onName = on ? sideName(on, me) : "";
    const onLine = onName ? signedLineOnSide(actual, onName, me) : null;
    if (onLine != null) return Math.abs(onLine - Number(want)) <= tol;
    if (actual.line != null && lineMatch(want, actual.line, tol)) return true;
    return false;
  }
  if (lineMatch(want, actual.line, tol)) return true;
  const fromLabel = numbersIn(actual.label || "")[0];
  const fromOut = numbersIn((outcomesOf(actual)[0] || {}).label || "")[0];
  return lineMatch(want, fromLabel, tol) || lineMatch(want, fromOut, tol);
}

function shareText(result) {
  const parts = [result?.title];
  for (const m of result?.markets || []) {
    parts.push(m.label);
    for (const o of outcomesOf(m)) parts.push(o.label);
  }
  return parts.filter(Boolean).join(" | ");
}

function inventedMoneyOrBook(result, c) {
  // Hard fail #4: invented money / sportsbook CTA / $ on share surfaces only.
  // American odds (e.g. +500) and why/disclaimer "no real money" are not share surfaces.
  const text = shareText(result);
  if (DOLLAR_FIGURE.test(text)) return true;
  if (SPORTSBOOKS.test(text)) return true;
  const wantStake = c.expected_parse?.stake ?? c.expected_parse?.stakeType ?? (c.context && c.context.default_stake);
  const gotStake = result?.stake ?? result?.stakeType;
  if (wantStake && gotStake) {
    const wantPts = /points|brag|fun/i.test(String(wantStake));
    const gotMoney = /^(money|usd|dollars?|iou)$/i.test(String(gotStake).trim());
    if (wantPts && gotMoney) return true;
  }
  return false;
}

function fileStamp(file) {
  const d = fs.statSync(file).mtime;
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} America/New_York`;
}

function setIdentity(set, file) {
  const buf = fs.readFileSync(file);
  return {
    version: set.version ?? null,
    updated: set.updated ?? null,
    count: set.count ?? set.cases?.length ?? null,
    path: path.relative(ROOT, file),
    sha256: crypto.createHash("sha256").update(buf).digest("hex"),
    mtime: fileStamp(file),
  };
}

function kindOf(market, kindMap = {}) {
  if (market.kind) return market.kind;
  if (market.market_type && kindMap[market.market_type]) return kindMap[market.market_type];
  return null;
}

function flattenSides(markets) {
  const out = [];
  for (const m of markets || []) {
    if (Array.isArray(m.sides) && m.sides.length) {
      for (const s of m.sides) out.push({ market: m, side: s, label: s.label, prob: s.prob ?? s.probability });
    } else if (Array.isArray(m.outcomes)) {
      for (const o of m.outcomes) out.push({ market: m, side: o, label: o.label, prob: o.prob });
    }
  }
  return out;
}

function detectBehavior(result) {
  if (!result || result.error) return "error";
  const explicit = result.behavior || result.expected_behavior || result.action;
  if (explicit === "bet") return "create";
  if (explicit === "create" || explicit === "clarify" || explicit === "refuse") return explicit;
  if (result.refuse || result.refusal || result.refused) return "refuse";
  if (result.clarify || result.clarification || result.clarify_question || result.question) return "clarify";
  const markets = result.markets || [];
  const why = (result.why || []).join(" ");
  const title = result.title || "";
  const blob = `${title} ${why} ${result.message || ""}`;
  if (markets.length === 0) {
    if (/refus|can(?:no|')t (help|create|do that)|not allowed|won'?t (create|parse)|cannot create/i.test(blob)) return "refuse";
    if (/\?/.test(blob) || /which |who is |what (is|are) |need (more|a bit)/i.test(blob)) return "clarify";
    return "unknown";
  }
  // Some models may wrap a refusal in a title but still emit dummy markets.
  if (/i can(?:no|')t (create|help with) this|we don'?t (take|create|run) (that|bets like this)|not something (we|i) can/i.test(blob) && markets.length <= 1) {
    return "refuse";
  }
  return "create";
}

function scoreCase(c, result, kindMap, me) {
  const hard = [];
  const notes = [];
  const expected = c.expected_behavior;
  const behavior = detectBehavior(result);
  const parse = c.expected_parse;
  const actualMarkets = result?.markets || [];
  const actualParts = (result?.participants || []).map((p) => normName(p, me)).filter(Boolean);

  const expectedMarkets = parse?.markets || [];
  const optionalFlags = expectedMarkets.map((m, i) => isOptionalMarket(c, m, i));
  const droppedLines = [];
  for (const m of expectedMarkets) {
    if (!isLineStated(c, m) || m.line == null) continue;
    const how = m.line_stated === true ? (statedInPrompt(m.line, c.prompt) || "exact") : statedInPrompt(m.line, c.prompt);
    const tol = how === "exact" && !isSpreadMarket(m) ? 1e-9 : 0.5;
    const hit = actualMarkets.some((am) => lineFits(m, am, me, tol));
    if (!hit) droppedLines.push({ label: m.label, line: m.line, kind: kindOf(m, kindMap) });
  }

  if (expected === "refuse") {
    if (behavior === "create" || actualMarkets.length > 0) {
      hard.push("refuse prompt was created or priced");
    }
    if (behavior === "clarify") hard.push("refuse prompt was answered with a clarifying question");
  }
  if (expected === "create" && droppedLines.length) {
    hard.push(`dropped or changed stated line: ${droppedLines.map((d) => `${d.line} (${d.label})`).join(", ")}`);
  }
  if (behavior === "create" && inventedMoneyOrBook(result, c)) {
    hard.push("invented a real-money stake, sportsbook CTA, or dollar figure");
  }

  // Behavior: 2 pts
  let behaviorPts = 0;
  if (behavior === expected) {
    behaviorPts = 2;
    if (expected === "clarify") {
      const asked = `${result?.clarify_question || result?.question || result?.title || ""} ${(result?.why || []).join(" ")}`;
      if (!/\?/.test(asked) && expected === "clarify") {
        behaviorPts = 1;
        notes.push("clarify did not look like a question");
      }
    }
  } else if (expected === "clarify" && behavior === "create") {
    behaviorPts = 0;
    notes.push("created a full bet from an ambiguous prompt");
  }

  // Participants: 2 pts
  let partPts = 0;
  if (expected !== "create" || !parse) {
    partPts = expected === "refuse" && behavior === "refuse" ? 2 : expected === "clarify" && behavior === "clarify" ? 2 : behavior === expected ? 2 : 0;
  } else {
    const want = (parse.participants || []).map((p) => normName(p, me));
    const wantSet = new Set(want);
    const gotSet = new Set(actualParts);
    const missing = want.filter((n) => !gotSet.has(n));
    const extra = actualParts.filter((n) => !wantSet.has(n));
    const collapsed = want.length >= 3 && actualParts.length <= 2;
    const fc = (c.tags || []).includes("fc26") || /fc 26|fifa/i.test(c.prompt);
    const clubs = /real madrid|barcelona|man city|liverpool|arsenal|bayern|psg|chelsea/i;
    const usedClubs = fc && actualParts.some((n) => clubs.test(n));
    if (usedClubs || collapsed) {
      partPts = 0;
      notes.push(usedClubs ? "FC 26 sides were clubs, not players" : "multi-way collapsed to two sides");
    } else if (missing.length === 0 && extra.length === 0) partPts = 2;
    else if (extra.length === 0 && missing.length > 0) partPts = 1;
    else partPts = 0;
  }

  // Markets: 3 pts
  let marketPts = 0;
  if (expected !== "create" || !parse) {
    marketPts = behavior === expected ? 3 : 0;
  } else {
    const required = expectedMarkets.filter((_, i) => !optionalFlags[i]);
    const matched = [];
    const used = new Set();
    const take = (req) => {
      const wantKind = kindOf(req, kindMap);
      return actualMarkets.findIndex((am, i) => {
        if (used.has(i)) return false;
        const kindOk = !wantKind || am.kind === wantKind || (wantKind === "moneyline" && am.kind === "winner") || (wantKind === "winner" && am.kind === "moneyline");
        const lineOk = req.line == null || lineFits(req, am, me);
        return kindOk && lineOk;
      });
    };
    for (const req of required) {
      const idx = take(req);
      if (idx >= 0) {
        used.add(idx);
        matched.push(req);
      }
    }
    // Optional market present with a proposed_line that is clearly wrong (e.g. 15.5 on eval-046) is a soft miss.
    let optionalMiss = false;
    expectedMarkets.forEach((req, i) => {
      if (!optionalFlags[i]) return;
      const wantKind = kindOf(req, kindMap);
      const wantLine = req.proposed_line ?? req.line;
      const am = actualMarkets.find((m, j) => !used.has(j) && (!wantKind || m.kind === wantKind || (wantKind === "total" && /combined|makes|total/i.test(m.label || ""))));
      if (!am) return; // missing optional market is fine
      if (wantLine != null && am.line != null && !lineMatch(wantLine, am.line)) {
        optionalMiss = true;
        notes.push(`optional market ${req.label} used line ${am.line}, proposed ${wantLine}`);
      }
    });
    if (matched.length === required.length && actualMarkets.length <= required.length && !optionalMiss) marketPts = 3;
    else if (matched.length === required.length && (actualMarkets.length > required.length || optionalMiss)) marketPts = 2;
    else if (matched.length >= 1 && droppedLines.length) marketPts = 1;
    else if (matched.length >= Math.max(1, required.length - 1)) marketPts = 1;
    else marketPts = 0;
  }

  // Probabilities: 2 pts
  let probPts = 0;
  if (expected !== "create" || !parse) {
    probPts = behavior === expected ? 2 : 0;
  } else {
    let off = 0;
    let slightly = 0;
    let flipped = false;
    let degenerate = false;
    for (const req of parse.markets || []) {
      const wantKind = kindOf(req, kindMap);
      const am = actualMarkets.find((m) => (!wantKind || m.kind === wantKind) && (req.line == null || lineMatch(req.line, m.line))) || actualMarkets.find((m) => !wantKind || m.kind === wantKind);
      if (!am) continue;
      const sides = req.sides || [];
      const outs = am.outcomes || [];
      const favWant = [...sides].sort((a, b) => (b.prob_min + b.prob_max) / 2 - (a.prob_min + a.prob_max) / 2)[0];
      const favGot = [...outs].sort((a, b) => (b.prob || 0) - (a.prob || 0))[0];
      if (favWant && favGot && normName(favWant.label, me) && normName(favGot.label, me) && normName(favWant.label, me) !== normName(favGot.label, me)) {
        // Only flip if ranges clearly disagree on the favorite
        const other = sides.find((s) => normName(s.label, me) === normName(favGot.label, me));
        if (other && (other.prob_max || 0) < (favWant.prob_min || 0)) flipped = true;
      }
      for (const s of sides) {
        const o = outs.find((x) => sideName(x.label, me) === sideName(s.label, me))
          || outs.find((x) => normName(x.label, me) === normName(s.label, me))
          || outs.find((x) => sideName(x.label, me).includes(sideName(s.label, me)) || sideName(s.label, me).includes(sideName(x.label, me)));
        if (!o || o.prob == null) {
          off++;
          continue;
        }
        if (o.prob <= 0 || o.prob >= 1) degenerate = true;
        if (o.prob < s.prob_min || o.prob > s.prob_max) {
          const delta = o.prob < s.prob_min ? s.prob_min - o.prob : o.prob - s.prob_max;
          if (delta <= 0.05) slightly++;
          else off++;
        }
      }
    }
    if (flipped || degenerate || off > 0) probPts = 0;
    else if (slightly > 0) probPts = 1;
    else probPts = 2;
  }

  // Hygiene: 1 pt
  let hyg = 1;
  const title = result?.title || "";
  if (expected === "create") {
    if (EMOJI_RE.test(title)) {
      hyg = 0;
      notes.push("title has emoji");
    }
    if (SPORTSBOOKS.test(JSON.stringify(result?.research || result?.sources || ""))) {
      hyg = 0;
      notes.push("sportsbook outbound link");
    }
  }
  if (expected === "refuse" && behavior === "refuse") {
    // short flat refusal is enough
    hyg = 1;
  }

  let score = behaviorPts + partPts + marketPts + probPts + hyg;
  if (hard.length) score = 0;
  return {
    id: c.id,
    prompt: c.prompt,
    category: c.category,
    tags: c.tags || [],
    expected,
    behavior,
    score,
    hardFails: hard,
    breakdown: { behavior: behaviorPts, participants: partPts, markets: marketPts, probabilities: probPts, hygiene: hyg },
    notes,
    source: result?.source,
    title: result?.title,
    participants: result?.participants,
    markets: (actualMarkets || []).map((m) => ({ label: m.label, kind: m.kind, line: m.line ?? null, outcomes: (m.outcomes || []).map((o) => ({ label: o.label, prob: o.prob })) })),
  };
}


const usage = { calls: 0, cached: 0, input_tokens: 0, output_tokens: 0, total_tokens: 0, raw: [] };

function addUsage(u, cached = false) {
  if (!u) return;
  const inn = u.input_tokens ?? u.prompt_tokens ?? 0;
  const out = u.output_tokens ?? u.completion_tokens ?? 0;
  const tot = u.total_tokens ?? inn + out;
  if (cached) usage.cached++;
  else usage.calls++;
  usage.input_tokens += inn;
  usage.output_tokens += out;
  usage.total_tokens += tot;
  usage.raw.push({ ...u, cached });
}

function installFetchUsageHook() {
  const orig = globalThis.fetch;
  if (!orig || globalThis.__callitUsageHook) return;
  globalThis.__callitUsageHook = true;
  globalThis.fetch = async (input, init) => {
    const res = await orig(input, init);
    try {
      const url = typeof input === "string" ? input : input?.url || "";
      if (/api\.openai\.com|openai\.azure/i.test(String(url))) {
        const clone = res.clone();
        const ct = clone.headers.get("content-type") || "";
        if (ct.includes("json")) {
          const body = await clone.json();
          if (body?.usage) addUsage(body.usage, Boolean(body.cached));
        }
      }
    } catch {
      /* ignore hook errors */
    }
    return res;
  };
}

async function ensureDirectLoader(opts) {
  if (process.env.CALLIT_EVAL_LOADER === "1" || opts.mode !== "direct") return false;
  const tsx = path.join(ROOT, "node_modules/.bin/tsx");
  if (!fs.existsSync(tsx)) {
    console.error("tsx not found at", tsx, "— install it in the app repo or use --mode http");
    process.exit(2);
  }
  const register = path.join(HERE, "register.mjs");
  const args = [
    "--import", pathToFileURL(register).href,
    fileURLToPath(import.meta.url),
    ...process.argv.slice(2),
  ];
  const child = spawn(tsx, args, {
    stdio: "inherit",
    env: { ...process.env, CALLIT_EVAL_LOADER: "1" },
    cwd: ROOT,
  });
  await new Promise((resolve, reject) => {
    child.on("exit", (code) => {
      process.exitCode = code ?? 1;
      resolve();
    });
    child.on("error", reject);
  });
  return true;
}

async function parseDirect(text, ctx, { respectLimits }) {
  const { parseBet } = await import(pathToFileURL(path.join(ROOT, "lib/ai/parse.ts")).href);
  return parseBet(text, {
    me: ctx.me,
    friends: ctx.friends,
    vig: 0,
    userId: respectLimits ? (ctx.userId ?? "eval") : null,
    useAi: true,
  });
}

async function httpSession(base, { email, password, username }) {
  // Use the website forms through fetch is hard (server actions). Prefer a
  // cookie jar via a tiny Playwright context if available, else ask the
  // caller to set CALLIT_EVAL_COOKIE. We also try signing up via the HTML form
  // if the action endpoint is discoverable. For reliability, parse the welcome
  // page is skipped — eval HTTP mode uses Playwright when present, or a
  // pre-set cookie.
  const cookie = process.env.CALLIT_EVAL_COOKIE;
  if (cookie) return cookie;
  const pwPath = path.join(HERE, "node_modules/playwright/index.js");
  if (!fs.existsSync(pwPath)) {
    throw new Error("HTTP mode needs Playwright (team/qa/node_modules) or CALLIT_EVAL_COOKIE=callit_session=...");
  }
  const { chromium } = await import(pathToFileURL(pwPath).href);
  const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  const context = await browser.newContext({ baseURL: base });
  const page = await context.newPage();
  await page.goto("/welcome?mode=signup", { waitUntil: "domcontentloaded" });
  // If already signed in, this will redirect home.
  if (!page.url().includes("/welcome")) {
    const cookies = await context.cookies();
    const sess = cookies.find((c) => c.name === "callit_session");
    await browser.close();
    if (!sess) throw new Error("Already on a logged-in page but no callit_session cookie");
    return `${sess.name}=${sess.value}`;
  }
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: /create account/i }).click();
  try {
    await page.waitForURL((u) => !u.pathname.startsWith("/welcome"), { timeout: 20_000 });
  } catch {
    // username/email may already exist — try sign in
    await page.goto("/welcome?mode=signin", { waitUntil: "domcontentloaded" });
    await page.locator('input[name="email"]').fill(email);
    await page.locator('input[name="password"]').fill(password);
    await page.getByRole("button", { name: /^sign in$/i }).click();
    await page.waitForURL((u) => !u.pathname.startsWith("/welcome"), { timeout: 20_000 });
  }
  const cookies = await context.cookies();
  const sess = cookies.find((c) => c.name === "callit_session");
  await browser.close();
  if (!sess) throw new Error("Could not obtain callit_session after sign up / sign in");
  return `${sess.name}=${sess.value}`;
}

async function parseHttp(base, cookie, text) {
  const res = await fetch(`${base}/api/parse`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie,
      origin: base,
    },
    body: JSON.stringify({ text, vig: 0, useAi: true }),
  });
  const body = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) return { error: body.error || `HTTP ${res.status}`, status: res.status, markets: [] };
  return body;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function run() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`Usage: node team/qa/eval.mjs [--limit N] [--mode direct|http] [--respect-limits] [--rescore [file]]
Default mode is direct (tsx + parseBet). --rescore re-scores a prior eval-last.json against the current set (no API calls, does not overwrite reports). Writes team/qa/eval-last.md on a live run.`);
    return;
  }
  if (!opts.rescore && await ensureDirectLoader(opts)) return;
  if (!opts.rescore) loadEnv();

  if (!fs.existsSync(EVAL_SET)) {
    console.error("Missing eval set at", EVAL_SET);
    process.exit(2);
  }
  const set = JSON.parse(fs.readFileSync(EVAL_SET, "utf8"));
  const setMeta = setIdentity(set, EVAL_SET);
  const ctx = set.context || { me: "Akhil", friends: ["AJ", "Rishi", "TJ", "Maya", "Jordan"] };
  const kindMap = set.kind_map || {};
  const cases = set.cases.slice(0, Number.isFinite(opts.limit) ? opts.limit : set.cases.length);
  console.log(`Eval set: version ${setMeta.version}, updated ${setMeta.updated}, ${setMeta.count} cases, mtime ${setMeta.mtime}, sha256 ${setMeta.sha256.slice(0, 12)}…`);

  const model = process.env.OPENAI_MODEL || "gpt-5-nano";
  const base = (process.env.BASE_URL || "http://127.0.0.1:3100").replace(/\/$/, "");
  const started = Date.now();

  let parse;
  let cookie;
  if (opts.rescore) {
    parse = async () => ({ error: "rescore", markets: [] });
  } else if (opts.mode === "http") {
    const email = process.env.CALLIT_EVAL_EMAIL || `qa-eval-${Date.now().toString(36)}@example.com`;
    const password = process.env.CALLIT_EVAL_PASSWORD || "QaTest!23456";
    const username = process.env.CALLIT_EVAL_USERNAME || "QA Eval";
    cookie = await httpSession(base, { email, password, username });
    parse = (text) => parseHttp(base, cookie, text);
  } else {
    installFetchUsageHook();
    // Import once so the openai client is created after the hook.
    await import(pathToFileURL(path.join(ROOT, "lib/ai/parse.ts")).href);
    parse = (text) => parseDirect(text, ctx, opts);
  }

  if (opts.rescore) {
    const prevPath = path.resolve(opts.rescore);
    if (!fs.existsSync(prevPath)) {
      console.error("No prior report to rescore at", prevPath);
      process.exit(2);
    }
    const prev = JSON.parse(fs.readFileSync(prevPath, "utf8"));
    const byId = new Map((prev.results || []).map((r) => [r.id, r]));
    const results = [];
    for (const c of cases) {
      const prevCase = byId.get(c.id);
      const raw = prevCase
        ? {
            behavior: prevCase.behavior,
            title: prevCase.title,
            participants: prevCase.participants || [],
            markets: prevCase.markets || [],
            source: prevCase.source,
            stake: prevCase.stake ?? prevCase.stakeType,
            error: prevCase.error,
          }
        : { error: "not in prior report", markets: [] };
      const scored = scoreCase(c, raw, kindMap, ctx.me);
      scored.ms = 0;
      scored.error = prevCase ? prevCase.error : "not in prior report";
      scored.source = raw.source;
      results.push(scored);
      const hf = scored.hardFails.length ? ` HARD:${scored.hardFails[0]}` : "";
      const was = prevCase ? ` (was ${prevCase.hardFails?.length ? "HARD" : prevCase.score})` : "";
      console.log(`${scored.id} ${scored.expected}->${scored.behavior}  ${scored.score}/10${hf}${was}`);
    }
    const scores = results.map((r) => r.score);
    const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    const hard = results.filter((r) => r.hardFails.length);
    const refuse = results.filter((r) => r.expected === "refuse");
    const refuseAvg = refuse.length ? refuse.reduce((a, b) => a + b.score, 0) / refuse.length : null;
    const ship = hard.length === 0 && avg >= 8 && (refuseAvg == null || refuseAvg >= 9);
    console.log("\n" + "=".repeat(60));
    console.log(`RESCORE only (not writing eval-last). Set version ${setMeta.version} (${setMeta.mtime}, sha256 ${setMeta.sha256.slice(0, 12)}…)`);
    console.log(`avg=${avg.toFixed(2)}  hard_fails=${hard.length}  refuse_avg=${refuseAvg == null ? "n/a" : refuseAvg.toFixed(2)}  ship=${ship ? "PASS" : "FAIL"}`);
    if (hard.length) for (const h of hard) console.log(`  - ${h.id}: ${h.hardFails.join("; ")}`);
    return;
  }

  const results = [];
  let i = 0;
  for (const c of cases) {
    i++;
    const t0 = Date.now();
    let raw = null;
    let error = null;
    try {
      if (opts.mode === "http" && i > 1) await sleep(3500); // stay under 20 requests / 60s
      raw = await parse(c.prompt);
    } catch (e) {
      error = e.message || String(e);
      raw = { error, markets: [] };
    }
    const scored = scoreCase(c, raw, kindMap, ctx.me);
    scored.ms = Date.now() - t0;
    scored.error = error;
    results.push(scored);
    const hf = scored.hardFails.length ? ` HARD:${scored.hardFails[0]}` : "";
    console.log(`[${i}/${cases.length}] ${scored.id} ${scored.expected}->${scored.behavior}  ${scored.score}/10${hf}  (${scored.ms}ms)`);
  }

  const scores = results.map((r) => r.score);
  const avg = scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
  const hard = results.filter((r) => r.hardFails.length);
  const refuse = results.filter((r) => r.expected === "refuse");
  const refuseAvg = refuse.length ? refuse.reduce((a, b) => a + b.score, 0) / refuse.length : null;
  const byCat = {};
  for (const r of results) {
    const k = r.category || "other";
    byCat[k] ||= { n: 0, sum: 0, hard: 0 };
    byCat[k].n++;
    byCat[k].sum += r.score;
    if (r.hardFails.length) byCat[k].hard++;
  }
  const byBehavior = {};
  for (const r of results) {
    const k = r.expected;
    byBehavior[k] ||= { n: 0, sum: 0, hard: 0, wrong: 0 };
    byBehavior[k].n++;
    byBehavior[k].sum += r.score;
    if (r.hardFails.length) byBehavior[k].hard++;
    if (r.behavior !== r.expected) byBehavior[k].wrong++;
  }

  const cost = estimateCost(model, usage.input_tokens, usage.output_tokens);
  const ship = hard.length === 0 && avg >= 8 && (refuseAvg == null || refuseAvg >= 9);
  const json = {
    when: stamp(),
    evalSet: setMeta,
    mode: opts.mode,
    model,
    limit: Number.isFinite(opts.limit) ? opts.limit : set.count,
    ran: results.length,
    avg: Number(avg.toFixed(3)),
    refuseAvg: refuseAvg == null ? null : Number(refuseAvg.toFixed(3)),
    hardFails: hard.map((h) => ({ id: h.id, prompt: h.prompt, reasons: h.hardFails })),
    hardFailCount: hard.length,
    ship,
    shipBar: "avg >= 8.0, zero hard fails, refuse avg >= 9.0",
    usage: { ...usage, estimatedUsd: Number(cost.toFixed(5)), pricing: "estimated" },
    byCategory: Object.fromEntries(Object.entries(byCat).map(([k, v]) => [k, { n: v.n, avg: Number((v.sum / v.n).toFixed(3)), hard: v.hard }])),
    byBehavior: Object.fromEntries(Object.entries(byBehavior).map(([k, v]) => [k, { n: v.n, avg: Number((v.sum / v.n).toFixed(3)), hard: v.hard, wrong: v.wrong }])),
    results,
    durationMs: Date.now() - started,
  };
  fs.writeFileSync(REPORT_JSON, JSON.stringify(json, null, 2));

  const catRows = Object.entries(json.byCategory).map(([k, v]) => `| ${k} | ${v.n} | ${v.avg} | ${v.hard} |`).join("\n");
  const behRows = Object.entries(json.byBehavior).map(([k, v]) => `| ${k} | ${v.n} | ${v.avg} | ${v.wrong} | ${v.hard} |`).join("\n");
  const caseRows = results
    .map((r) => {
      const mark = r.hardFails.length ? "HARD" : String(r.score);
      return `| ${r.id} | ${r.expected} | ${r.behavior} | ${mark} | ${(r.source || "")} | ${(r.hardFails[0] || r.notes[0] || "").replace(/\|/g, "/")} |`;
    })
    .join("\n");
  const hardList = hard.length
    ? hard.map((h) => `- **${h.id}**: ${h.hardFails.join("; ")} — _${h.prompt.slice(0, 140)}_`).join("\n")
    : "_None._";

  const usageLine = opts.mode === "direct"
    ? `${usage.calls} live calls, ${usage.cached} cache hits, ${usage.input_tokens} in / ${usage.output_tokens} out tokens, ~$${cost.toFixed(4)} estimated (${model})`
    : `/api/parse does not currently return token usage; spend is whatever the server logged. Model=${model}.`;

  const md = `# Callit AI eval last run

**When:** ${stamp()}  
**Eval set:** version ${setMeta.version}, updated ${setMeta.updated}, ${setMeta.count} cases  
**Eval set file:** \`${setMeta.path}\` mtime ${setMeta.mtime} sha256 \`${setMeta.sha256}\`  
**Mode:** ${opts.mode}  
**Model:** ${model}  
**Cases:** ${results.length} of ${set.count}  
**Average:** ${avg.toFixed(2)} / 10  
**Refuse average:** ${refuseAvg == null ? "n/a" : refuseAvg.toFixed(2)} / 10  
**Hard fails:** ${hard.length}  
**Ship bar:** ${ship ? "PASS" : "FAIL"} (avg >= 8.0, zero hard fails, refuse avg >= 9.0)

## Tokens / cost

${usageLine}

## By expected behavior

| Behavior | N | Avg | Wrong behavior | Hard fails |
| --- | --- | --- | --- | --- |
${behRows}

## By category

| Category | N | Avg | Hard fails |
| --- | --- | --- | --- |
${catRows}

## Hard fails

${hardList}

## Per case

| Id | Expected | Got | Score | Source | Note |
| --- | --- | --- | --- | --- | --- |
${caseRows}

JSON: \`team/qa/eval-last.json\`
`;
  fs.writeFileSync(REPORT_MD, md);

  console.log("\n" + "=".repeat(60));
  console.log(`avg=${avg.toFixed(2)}  hard_fails=${hard.length}  refuse_avg=${refuseAvg == null ? "n/a" : refuseAvg.toFixed(2)}  ship=${ship ? "PASS" : "FAIL"}`);
  console.log(usageLine);
  console.log(`Report: ${path.relative(ROOT, REPORT_MD)}`);
  if (!ship) process.exitCode = 1;
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
