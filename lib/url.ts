import { headers } from "next/headers";

/**
 * Public base URL for share links, OG metadata, robots and sitemap.
 *
 * Precedence: NEXT_PUBLIC_APP_URL (set this in production) -> the request's forwarded host /
 * host header -> a last-resort localhost, only reachable when there is no Host header at all.
 * Always returned without a trailing slash.
 */
const HOST_RE = /^(?:[a-z0-9-]+\.)*[a-z0-9-]+(?::\d{1,5})?$|^\[[0-9a-f:]+\](?::\d{1,5})?$/i;
const FALLBACK = "http://localhost:3000";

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

/** Pure resolver (unit-tested): env wins, else request headers, else the build-time fallback. */
export function resolveAppUrl(h: Pick<Headers, "get"> | null, envUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL): string {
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

/**
 * Base URL for the current request. Server-only. Reads request headers, which makes the caller
 * dynamic (on purpose: robots/sitemap/metadata must reflect the real host, not a build default).
 * Not wrapped in try/catch: Next signals prerender bail-out by throwing from headers().
 */
export async function appUrl(): Promise<string> {
  return resolveAppUrl(await headers());
}

/** Absolute URL for an app path, e.g. absoluteUrl("/b/abc123"). */
export async function absoluteUrl(path: string): Promise<string> {
  return `${await appUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}
