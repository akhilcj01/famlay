import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser } from "./auth";
import { RateLimitError, enforce } from "./ratelimit";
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
