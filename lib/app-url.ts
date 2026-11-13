// Pure, dependency-free: imported by next.config.ts (build/start check), lib/env.ts and tests.
/**
 * Public base URL for share links, OG metadata, robots and sitemap.
 *
 * Development / test: NEXT_PUBLIC_APP_URL (http://localhost is fine) -> the request's forwarded
 * host / host header -> a last-resort localhost, only reachable when there is no Host header.
 *
 * Production (see `appUrlStrict`): NEXT_PUBLIC_APP_URL is REQUIRED and must be a public https
 * origin. Loopback hosts and http are rejected with an error; request headers are never used,
 * because a crawler that caches a 127.0.0.1 or http og:image keeps a dead card for days.
 *
 * Always returned without a trailing slash.
 */
const HOST_RE = /^(?:[a-z0-9-]+\.)*[a-z0-9-]+(?::\d{1,5})?$|^\[[0-9a-f:]+\](?::\d{1,5})?$/i;
const FALLBACK = "http://localhost:3000";
const LOOPBACK_RE = /^(localhost|.*\.localhost|127(?:\.\d{1,3}){3}|\[::1?\]|::1?|0\.0\.0\.0)$/i;

const first = (v: string | null | undefined) => v?.split(",")[0]?.trim() || null;

function fromEnv(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** Dev server (port 3100) reached as either loopback name, e.g. by the QA harness on 127.0.0.1. Development only. */
export const DEV_LOOPBACK_HOSTS = ["localhost:3100", "127.0.0.1:3100"] as const;

export const isLoopbackHost = (hostname: string) => LOOPBACK_RE.test(hostname);

/**
 * Validate NEXT_PUBLIC_APP_URL as a public production origin. Returns the normalized URL or a
 * readable error. Used by the runtime resolver, next.config.ts (build/start) and lib/env.ts.
 */
export function checkPublicAppUrl(raw: string | undefined): { ok: true; url: string } | { ok: false; error: string } {
  if (!raw) return { ok: false, error: "NEXT_PUBLIC_APP_URL is not set. Set it to the public https origin, e.g. https://callit.example.com" };
  const url = fromEnv(raw);
  if (!url) return { ok: false, error: `NEXT_PUBLIC_APP_URL is not a valid http(s) URL: "${raw}"` };
  const u = new URL(url);
  if (u.protocol !== "https:") return { ok: false, error: `NEXT_PUBLIC_APP_URL must use https in production (got ${u.origin})` };
  if (isLoopbackHost(u.hostname)) return { ok: false, error: `NEXT_PUBLIC_APP_URL must be a public host in production, not loopback (got ${u.origin})` };
  return { ok: true, url };
}

type EnvLike = Record<string, string | undefined>;

/** A real deploy is intended: CALLIT_DEPLOY=1, or a CI / Vercel build. */
export function deployIntended(e: EnvLike = process.env): boolean {
  return e.CALLIT_DEPLOY === "1" || !!e.VERCEL || (!!e.CI && e.CI !== "false" && e.CI !== "0");
}

/**
 * Whether the strict production rules apply. True when NODE_ENV=production, except
 * - during `next build` without a deploy flag (local team builds use http://localhost), and
 * - local production smoke runs with CALLIT_LOCAL_PROD=1 (ignored when a deploy is intended).
 */
export function appUrlStrict(e: EnvLike = process.env): boolean {
  if (e.NODE_ENV !== "production") return false;
  if (deployIntended(e)) return true;
  if (e.CALLIT_LOCAL_PROD === "1") return false;
  if (e.NEXT_PHASE === "phase-production-build") return false;
  return true;
}

/**
 * Pure resolver (unit-tested). Strict (production): the validated env URL or a thrown error.
 * Otherwise: env wins, else request headers, else the localhost fallback.
 */
export function resolveAppUrl(
  h: Pick<Headers, "get"> | null,
  envUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL,
  strict: boolean = appUrlStrict(),
): string {
  if (strict) {
    const r = checkPublicAppUrl(envUrl);
    if (!r.ok) throw new Error(`[callit] ${r.error}`);
    return r.url;
  }
  const env = fromEnv(envUrl);
  if (env) return env;
  const host = first(h?.get("x-forwarded-host")) ?? first(h?.get("host"));
  if (host && HOST_RE.test(host)) {
    const fwd = first(h?.get("x-forwarded-proto"))?.toLowerCase();
    const local = /^(localhost|127\.|\[::1\]|0\.0\.0\.0)/i.test(host);
    const proto = fwd === "http" || fwd === "https" ? fwd : local ? "http" : "https";
    return `${proto}://${host.toLowerCase()}`;
  }
  return FALLBACK;
}
