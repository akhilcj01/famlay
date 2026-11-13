import "server-only";
import { headers } from "next/headers";
import { DEV_LOOPBACK_HOSTS } from "./app-url";

/**
 * CSRF defence in depth. Next.js already rejects Server Actions whose Origin doesn't match the
 * host, but lets requests with no Origin through. We additionally:
 *  - reject any request whose Origin host doesn't match the app host (also for API routes),
 *  - reject browsers that say the request is cross-site via Sec-Fetch-Site.
 * Session cookies are SameSite=Lax on top of that.
 */
export class CsrfError extends Error {
  constructor() {
    super("Request blocked: cross-site request");
  }
}

function allowedHosts(h: Headers): Set<string> {
  const hosts = new Set<string>();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (host) hosts.add(host.split(",")[0].trim().toLowerCase());
  const app = process.env.NEXT_PUBLIC_APP_URL;
  if (app) {
    try {
      hosts.add(new URL(app).host.toLowerCase());
    } catch {
      /* ignore */
    }
  }
  // Dev only: localhost:3100 and 127.0.0.1:3100 are the same dev server (QA harness uses 127.0.0.1).
  if (process.env.NODE_ENV === "development") for (const dh of DEV_LOOPBACK_HOSTS) hosts.add(dh);
  return hosts;
}

export function checkSameOrigin(h: Headers): boolean {
  const site = h.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "same-site" && site !== "none") return false;
  const origin = h.get("origin");
  // Browsers always send Origin on cross-site POSTs; a missing Origin means same-origin or a
  // non-browser client (which can't ride a victim's cookies).
  if (!origin) return true;
  if (origin === "null") return false;
  try {
    return allowedHosts(h).has(new URL(origin).host.toLowerCase());
  } catch {
    return false;
  }
}

export async function assertSameOrigin() {
  if (!checkSameOrigin(await headers())) throw new CsrfError();
}
