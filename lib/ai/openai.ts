import "server-only";
import { createHash } from "node:crypto";
import OpenAI from "openai";
import { prisma } from "../db";
import { aiEnabled, env } from "../env";
import { rateLimit } from "../ratelimit";
import { webSearchAllowed } from "./models";

/**
 * The one place the app talks to OpenAI. Every call:
 *  - uses the Responses API with a strict JSON schema, low reasoning effort and a small output cap
 *  - only attaches the web_search tool when the caller says real-world reference data helps, and
 *    never for a model without it (gpt-5-nano, the default: see lib/ai/models.ts)
 *  - is cached in the DB by a hash of the normalized prompt for 24h (repeat lookups are free)
 *  - counts against a per-user daily cap (cache hits don't count)
 *  - never throws: aiJsonOutcome reports why it failed; aiJson collapses that to null
 */

export const AI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

let client: OpenAI | null = null;
function openai() {
  client ??= new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 1, timeout: 45_000 });
  return client;
}

export const aiModel = () => env().OPENAI_MODEL;

export function normalizePrompt(s: string): string {
  return s.toLowerCase().normalize("NFKC").replace(/\s+/g, " ").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim();
}

export function cacheKey(parts: (string | undefined | null | boolean)[]): string {
  return createHash("sha256").update(parts.map((p) => String(p ?? "")).join("␟")).digest("hex");
}

export type Source = { title: string; url: string };

/** Token usage of one OpenAI response (reasoning tokens are included in outputTokens). */
export type AiUsage = { inputTokens: number; outputTokens: number; webSearch: boolean };

/**
 * Per-call knobs for offline tooling (scripts/eval.ts). Production callers leave these unset,
 * which keeps the default behavior: DB cache on, per-user daily cap on.
 */
export type AiOptions = {
  /** Skip the DB response cache (no read, no write). */
  noCache?: boolean;
  /** Skip the per-user daily cap. */
  noDailyCap?: boolean;
  /** Called once per OpenAI response with its token usage. */
  onUsage?: (u: AiUsage) => void;
};

export type AiCall<T> = AiOptions & {
  kind: string;
  instructions: string;
  input: string;
  schemaName: string;
  schema: Record<string, unknown>;
  /** Validate/normalize the model's JSON (zod). Return null to reject. */
  parse: (raw: unknown) => T | null;
  webSearch?: boolean;
  /** Use this model for this call instead of OPENAI_MODEL. */
  model?: string;
  maxOutputTokens?: number;
  userId?: string | null;
  /** Extra cache-key material (e.g. the day, for daily-rotating content). */
  cacheExtra?: string;
  /**
   * Wall-clock deadline (epoch ms) for the whole call, retries included. Each request's timeout is
   * cut to what is left and the SDK's own retries are off, so the caller's latency stays bounded.
   */
  deadline?: number;
  /** On a failed/invalid answer, retry once without web search (with this hint appended) if time is left. */
  retryHint?: string;
  /**
   * With webSearch: also run the same request without the tool in parallel, and use the web answer
   * only if it is valid and arrives before the deadline. Bounds latency at the cost of one cheap call.
   */
  raceWithoutWeb?: boolean;
};

export type AiResult<T> = { value: T; cached: boolean; webSearch: boolean; sources: Source[] };

type Cached<T> = { value: T; webSearch: boolean; sources: Source[] };

/** Why an AI call produced no value. Only "error" / "invalid" mean the call genuinely failed. */
/** Whether this user is on AI_UNLIMITED_USERS (by username): no daily cap of their own, the monthly budget still counts. */
const unlimitedSeen = new Map<string, boolean>();
async function unlimited(userId: string): Promise<boolean> {
  const names = env().AI_UNLIMITED_USERS.split(",").map((n) => n.trim().toLowerCase()).filter(Boolean);
  if (!names.length) return false;
  if (!unlimitedSeen.has(userId)) {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { usernameKey: true } }).catch(() => null);
    unlimitedSeen.set(userId, !!u && names.includes(u.usernameKey));
  }
  return unlimitedSeen.get(userId)!;
}

export type AiFailure = "disabled" | "rate_limited" | "error" | "invalid" | "timeout";
export type AiOutcome<T> = ({ ok: true } & AiResult<T>) | { ok: false; reason: AiFailure };

/** Like aiJsonOutcome, but collapses every failure to null (callers that always fall back to math). */
export async function aiJson<T>(c: AiCall<T>): Promise<AiResult<T> | null> {
  const r = await aiJsonOutcome(c);
  return r.ok ? r : null;
}

class IncompleteError extends Error {
  constructor(reason: string) {
    super(`incomplete: ${reason}`);
  }
}

export async function aiJsonOutcome<T>(call0: AiCall<T>): Promise<AiOutcome<T>> {
  if (!aiEnabled()) return { ok: false, reason: "disabled" };
  // A caller may name its own model (the advisor does); everything else uses OPENAI_MODEL.
  const model = call0.model?.trim() || aiModel();
  // The one gate for the web_search tool: whatever the caller asked, a model without it never gets it.
  const allowWeb = Boolean(call0.webSearch) && webSearchAllowed(model);
  const c: AiCall<T> = { ...call0, webSearch: allowWeb, raceWithoutWeb: allowWeb && call0.raceWithoutWeb };
  // Instructions + schema are part of the key so prompt changes never serve stale answers.
  const key = cacheKey([c.kind, model, c.webSearch, c.schemaName, cacheKey([c.instructions, JSON.stringify(c.schema)]), normalizePrompt(c.input), c.cacheExtra]);

  if (!c.noCache) {
    try {
      const hit = await prisma.aiCache.findUnique({ where: { key } });
      if (hit && hit.expiresAt > new Date()) {
        const data = JSON.parse(hit.value) as Cached<unknown>;
        const value = c.parse(data.value);
        if (value) return { ok: true, value, cached: true, webSearch: data.webSearch, sources: data.sources ?? [] };
      }
    } catch (e) {
      console.warn("[ai] cache read failed:", e instanceof Error ? e.message : e);
    }
  }

  // Every public route is signed in, so user-attributed calls are the ones a stranger can trigger.
  // The user's own cap is checked first: someone over it must not be able to spend the budget everyone shares.
  if (c.userId && !c.noDailyCap && !(await unlimited(c.userId))) {
    const rl = await rateLimit(`ai:${c.userId}`, env().AI_DAILY_LIMIT, DAY_MS);
    if (!rl.ok) {
      console.info(`[ai] daily limit reached for ${c.userId}; using math fallback`);
      return { ok: false, reason: "rate_limited" };
    }
  }
  if (c.userId && !c.noDailyCap && !(await withinMonthlyBudget())) return { ok: false, reason: "rate_limited" };

  const left = () => (c.deadline ? c.deadline - Date.now() : Infinity);
  const call = async (web: boolean, instructions: string, signal?: AbortSignal) => {
    const timeout = Math.max(500, Math.min(web ? 60_000 : 30_000, left()));
    const res = await openai().responses.create(
      {
        model,
        instructions,
        input: c.input,
        reasoning: { effort: "low" },
        max_output_tokens: c.maxOutputTokens ?? (web ? 3000 : 1600),
        text: { format: { type: "json_schema", name: c.schemaName, schema: c.schema, strict: true } },
        // When we decide search is worth it, make sure it actually happens (small models skip it).
        ...(web ? { tools: [{ type: "web_search" as const, search_context_size: "low" as const }], tool_choice: "required" as const } : {}),
        store: false,
      },
      { timeout, ...(signal ? { signal } : {}), ...(c.deadline ? { maxRetries: 0 } : {}) },
    );
    if (c.onUsage && res.usage) c.onUsage({ inputTokens: res.usage.input_tokens ?? 0, outputTokens: res.usage.output_tokens ?? 0, webSearch: web });
    if (res.status === "incomplete") throw new IncompleteError(res.incomplete_details?.reason ?? "unknown");
    const sources: Source[] = [];
    for (const item of res.output) {
      if (item.type !== "message") continue;
      for (const part of item.content) {
        if (part.type !== "output_text") continue;
        for (const a of part.annotations ?? []) {
          if (a.type === "url_citation" && /^https?:\/\//.test(a.url) && !sources.some((s) => s.url === a.url))
            sources.push({ title: a.title || new URL(a.url).hostname, url: a.url });
        }
      }
    }
    return { text: res.output_text, sources };
  };

  type Attempt = { ok: true; value: T; sources: Source[]; web: boolean } | { ok: false; reason: "error" | "invalid"; toolError?: boolean };
  const attempt = async (web: boolean, instructions = c.instructions, signal?: AbortSignal): Promise<Attempt> => {
    let out: { text: string; sources: Source[] };
    try {
      out = await call(web, instructions, signal);
    } catch (e) {
      if (!signal?.aborted) console.warn(`[ai] ${c.kind}${web ? " (web)" : ""} failed:`, e instanceof Error ? e.message : e);
      // An answer cut off by the token cap is a malformed answer: worth one retry.
      return { ok: false, reason: e instanceof IncompleteError ? "invalid" : "error", toolError: web && !(e instanceof IncompleteError) };
    }
    let json: unknown;
    try {
      json = JSON.parse(out.text);
    } catch {
      console.warn(`[ai] ${c.kind}: model output was not JSON`);
      return { ok: false, reason: "invalid" };
    }
    const value = c.parse(json);
    if (!value) {
      console.warn(`[ai] ${c.kind}: model output failed validation`);
      return { ok: false, reason: "invalid" };
    }
    return { ok: true, value, sources: out.sources, web };
  };

  try {
    let res: Attempt;
    if (c.webSearch && c.raceWithoutWeb) {
      const ac = new AbortController();
      const webP = attempt(true, c.instructions, ac.signal);
      const plain = await attempt(false);
      const wait = Math.max(0, Number.isFinite(left()) ? left() : 60_000);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const web = await Promise.race([webP, new Promise<null>((r) => (timer = setTimeout(() => r(null), wait)))]);
      clearTimeout(timer);
      if (web?.ok) res = web;
      else {
        ac.abort();
        res = plain;
      }
    } else if (c.webSearch) {
      res = await attempt(true);
      // Some small models don't support the web_search tool; retry once without it.
      if (!res.ok && res.toolError && left() > 2500) res = await attempt(false);
    } else {
      res = await attempt(false);
    }
    // One cheap retry without web search when the answer was malformed (or the call failed) and time is left.
    if (!res.ok && c.retryHint != null && left() > 2500) res = await attempt(false, `${c.instructions}\n${c.retryHint}`);
    // Out of time (the caller's budget ran out mid-call) is reported apart from a real failure.
    if (!res.ok) return { ok: false, reason: res.reason === "error" && c.deadline && left() <= 250 ? "timeout" : res.reason };
    const usedWeb = res.web;
    const value = res.value;
    const out = { sources: res.sources };
    const sources = out.sources.slice(0, 4);
    const payload: Cached<unknown> = { value, webSearch: usedWeb, sources };
    if (c.noCache) return { ok: true, value, cached: false, webSearch: usedWeb, sources };
    await prisma.aiCache
      .upsert({
        where: { key },
        create: { key, kind: c.kind, value: JSON.stringify(payload), expiresAt: new Date(Date.now() + AI_CACHE_TTL_MS) },
        update: { value: JSON.stringify(payload), createdAt: new Date(), expiresAt: new Date(Date.now() + AI_CACHE_TTL_MS) },
      })
      .catch((e) => console.warn("[ai] cache write failed:", e instanceof Error ? e.message : e));
    if (Math.random() < 0.02) prisma.aiCache.deleteMany({ where: { expiresAt: { lt: new Date() } } }).catch(() => {});
    return { ok: true, value, cached: false, webSearch: usedWeb, sources };
  } catch (e) {
    console.warn(`[ai] ${c.kind} failed:`, e instanceof Error ? e.message : e);
    return { ok: false, reason: e instanceof SyntaxError ? "invalid" : "error" };
  }
}

/** Speech-to-text model for the voice-to-bet upload fallback (browsers without SpeechRecognition). */
export const TRANSCRIBE_MODEL = "gpt-4o-mini-transcribe";

/**
 * Spend guard for a public link: every real model call (text or transcription, any user) counts
 * against one app-wide budget per rolling 30 days. AI_MONTHLY_CALL_CAP defaults to 3000 calls, which
 * at gpt-5-nano and short-clip transcription prices is roughly 1 to 3 US dollars. Over the cap every
 * caller gets the rules and math fallback until the window rolls. 0 turns the model off. This is a
 * call count, not a bill: set a hard budget on the OpenAI project as well.
 */
const MONTH_MS = 30 * DAY_MS;
export function aiMonthlyCallCap(): number {
  const n = Number(process.env.AI_MONTHLY_CALL_CAP ?? "");
  return process.env.AI_MONTHLY_CALL_CAP && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 3000;
}
async function withinMonthlyBudget(): Promise<boolean> {
  try {
    const rl = await rateLimit("ai:global:month", aiMonthlyCallCap(), MONTH_MS);
    if (!rl.ok) console.info("[ai] monthly call cap reached; using math fallback");
    return rl.ok;
  } catch (e) {
    console.warn("[ai] budget check failed:", e instanceof Error ? e.message : e);
    return true;
  }
}

export type TranscribeOutcome = { ok: true; text: string } | { ok: false; reason: "disabled" | "rate_limited" | "error" };

/**
 * Transcribe one short clip (the /api/transcribe route caps it at ~60s / 5MB). Counts against the
 * same per-user daily AI cap as aiJsonOutcome. Never throws; never logs the audio or the key.
 */
export async function transcribeAudio(file: File, opts: { userId?: string | null; timeoutMs?: number } = {}): Promise<TranscribeOutcome> {
  if (!aiEnabled()) return { ok: false, reason: "disabled" };
  if (opts.userId) {
    const rl = await rateLimit(`ai:${opts.userId}`, env().AI_DAILY_LIMIT, DAY_MS);
    if (!rl.ok) return { ok: false, reason: "rate_limited" };
  }
  if (opts.userId && !(await withinMonthlyBudget())) return { ok: false, reason: "rate_limited" };
  try {
    const res = await openai().audio.transcriptions.create(
      { file, model: TRANSCRIBE_MODEL, response_format: "json", language: "en" },
      { timeout: opts.timeoutMs ?? 30_000, maxRetries: 0 },
    );
    return { ok: true, text: (res.text ?? "").trim() };
  } catch (e) {
    console.warn("[ai] transcribe failed:", e instanceof Error ? e.message : e);
    return { ok: false, reason: "error" };
  }
}
