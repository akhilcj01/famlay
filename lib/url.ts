import { headers } from "next/headers";
import { resolveAppUrl } from "./app-url";

export { appUrlStrict, checkPublicAppUrl, deployIntended, isLoopbackHost, resolveAppUrl } from "./app-url";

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
