import "server-only";
import { randomBytes } from "node:crypto";
import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "./auth";
import { RateLimitError, enforce } from "./ratelimit";
import { safeDigest } from "./error-ref";
import { checkSameOrigin } from "./security";
import { firstError } from "./validation";

/** Shared guard for JSON POST routes: same-origin, signed in, rate limited, zod-validated body. */
export async function guardedJson<S extends z.ZodType>(req: Request, schema: S, limit: "lines" | "write" = "lines") {
  if (!checkSameOrigin(req.headers)) return { res: NextResponse.json({ error: "Cross-site request blocked" }, { status: 403 }) } as const;
  const user = await getCurrentUser();
  if (!user) return { res: NextResponse.json({ error: "Sign in first" }, { status: 401 }) } as const;
  try {
    await enforce(limit, user.id);
  } catch (e) {
    if (e instanceof RateLimitError) return { res: NextResponse.json({ error: e.message }, { status: 429 }) } as const;
    throw e;
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return { res: NextResponse.json({ error: "Bad JSON" }, { status: 400 }) } as const;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { res: NextResponse.json({ error: firstError(parsed.error) }, { status: 400 }) } as const;
  return { user, data: parsed.data as z.infer<S> } as const;
}

// ---------------- Safe 500s ----------------

/** The only thing a user ever sees for an unexpected server error (plus a ref to quote). */
export const GENERIC_ERROR = "Something went wrong on our side. Try again.";

/** Next's digest when it set one (so logs and the error page agree), else a short random ref. */
export function errorRef(e: unknown): string {
  return safeDigest(e) ?? randomBytes(6).toString("hex");
}

/** Mask secrets that third-party errors sometimes echo (API keys, bearer tokens, DB URLs). */
export function redactSecrets(s: string): string {
  let out = s;
  for (const name of ["OPENAI_API_KEY", "DATABASE_URL", "VAPID_PRIVATE_KEY", "CRON_SECRET"]) {
    const v = process.env[name];
    if (v && v.length >= 8) out = out.split(v).join(`[${name}]`);
  }
  return out
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "sk-[redacted]")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[redacted]")
    .replace(/(\w+:\/\/[^:/\s]+:)[^@\s]+@/g, "$1[redacted]@");
}

/** Server-side log for an unexpected error: route, ref, message, stack, digest. Never sent to the client. */
export function logServerError(e: unknown, ctx: { route: string; ref: string }) {
  const err = e instanceof Error ? e : null;
  const digest = e && typeof e === "object" && "digest" in e ? String((e as { digest?: unknown }).digest) : undefined;
  console.error(
    `[callit:error] ${ctx.route} ref=${ctx.ref}`,
    redactSecrets(
      JSON.stringify({
        route: ctx.route,
        ref: ctx.ref,
        digest,
        name: err?.name,
        message: err ? err.message : String(e),
        stack: err?.stack,
      }),
    ),
  );
}

/** Log an unexpected error and build the generic 500 body: `{ error, ref }`, nothing else. */
export function safeErrorResponse(e: unknown, route: string): NextResponse {
  const ref = errorRef(e);
  logServerError(e, { route, ref });
  return NextResponse.json({ error: GENERIC_ERROR, ref }, { status: 500, headers: { "cache-control": "no-store" } });
}

/**
 * Wrap a route handler: anything it throws is logged server-side and answered with a generic 500
 * (`{ error, ref }`), never a stack, exception message or env value. Next's own control-flow throws
 * (notFound, redirect) pass through.
 */
export function withSafeRoute<A extends unknown[]>(route: string, handler: (...args: A) => Response | Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (e) {
      unstable_rethrow(e);
      return safeErrorResponse(e, route);
    }
  };
}

/** Server actions: log and return the generic message + ref for an unexpected error. */
export function safeActionError(e: unknown, action: string): { error: string; ref: string } {
  const ref = errorRef(e);
  logServerError(e, { route: `action:${action}`, ref });
  return { error: GENERIC_ERROR, ref };
}
