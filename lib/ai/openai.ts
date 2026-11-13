import "server-only";
import { createHash } from "node:crypto";
import OpenAI from "openai";
import { prisma } from "../db";
import { aiEnabled, env } from "../env";
import { rateLimit } from "../ratelimit";

/**
 * The one place the app talks to OpenAI. Every call:
 *  - uses the Responses API with a strict JSON schema, low reasoning effort and a small output cap
 *  - only attaches the web_search tool when the caller says real-world reference data helps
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
  maxOutputTokens?: number;
  userId?: string | null;
  /** Extra cache-key material (e.g. the day, for daily-rotating content). */
  cacheExtra?: string;
};

export type AiResult<T> = { value: T; cached: boolean; webSearch: boolean; sources: Source[] };

type Cached<T> = { value: T; webSearch: boolean; sources: Source[] };

/** Why an AI call produced no value. Only "error" / "invalid" mean the call genuinely failed. */
export type AiFailure = "disabled" | "rate_limited" | "error" | "invalid";
export type AiOutcome<T> = ({ ok: true } & AiResult<T>) | { ok: false; reason: AiFailure };

/** Like aiJsonOutcome, but collapses every failure to null (callers that always fall back to math). */
export async function aiJson<T>(c: AiCall<T>): Promise<AiResult<T> | null> {
  const r = await aiJsonOutcome(c);
  return r.ok ? r : null;
}

export async function aiJsonOutcome<T>(c: AiCall<T>): Promise<AiOutcome<T>> {
  if (!aiEnabled()) return { ok: false, reason: "disabled" };
  const model = aiModel();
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

  if (c.userId && !c.noDailyCap) {
    const rl = await rateLimit(`ai:${c.userId}`, env().AI_DAILY_LIMIT, DAY_MS);
    if (!rl.ok) {
      console.info(`[ai] daily limit reached for ${c.userId}; using math fallback`);
      return { ok: false, reason: "rate_limited" };
    }
  }

  const call = async (web: boolean) => {
    const res = await openai().responses.create(
      {
        model,
        instructions: c.instructions,
        input: c.input,
        reasoning: { effort: "low" },
        max_output_tokens: c.maxOutputTokens ?? (web ? 3000 : 1600),
        text: { format: { type: "json_schema", name: c.schemaName, schema: c.schema, strict: true } },
        // When we decide search is worth it, make sure it actually happens (small models skip it).
        ...(web ? { tools: [{ type: "web_search" as const, search_context_size: "low" as const }], tool_choice: "required" as const } : {}),
        store: false,
      },
      { timeout: web ? 60_000 : 30_000 },
    );
    if (c.onUsage && res.usage) c.onUsage({ inputTokens: res.usage.input_tokens ?? 0, outputTokens: res.usage.output_tokens ?? 0, webSearch: web });
    if (res.status === "incomplete") throw new Error(`incomplete: ${res.incomplete_details?.reason ?? "unknown"}`);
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

  try {
    let out: { text: string; sources: Source[] };
    let usedWeb = Boolean(c.webSearch);
    try {
      out = await call(usedWeb);
    } catch (e) {
      if (!usedWeb) throw e;
      // Some small models don't support the web_search tool; retry once without it.
      console.warn("[ai] web search call failed, retrying without tools:", e instanceof Error ? e.message : e);
      usedWeb = false;
      out = await call(false);
    }
    const value = c.parse(JSON.parse(out.text));
    if (!value) {
      console.warn(`[ai] ${c.kind}: model output failed validation`);
      return { ok: false, reason: "invalid" };
    }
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
