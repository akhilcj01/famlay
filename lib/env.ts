import { z } from "zod";
import { appUrlStrict, checkPublicAppUrl } from "./app-url";

/**
 * Environment validation. Parsed lazily (first call) so `next build` and tests don't need every
 * production variable, but the server fails fast at boot via instrumentation.ts.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  DATABASE_URL: z
    .string()
    .min(1, "DATABASE_URL is required")
    .refine((u) => u.startsWith("file:") || /^postgres(ql)?:\/\//.test(u), "DATABASE_URL must be file:… (SQLite) or postgres://…"),
  NEXT_PUBLIC_APP_URL: z.url().optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().min(1).default("gpt-5-nano"),
  /** The model that writes the advisor's answers. Unset: the same as OPENAI_MODEL. A stronger model here only costs more on advisor questions. */
  ADVISOR_MODEL: z.string().min(1).optional(),
  /** Max uncached AI calls per user per day. */
  AI_DAILY_LIMIT: z.coerce.number().int().min(0).max(1000).default(25),
  /** Usernames (comma-separated) with no per-user daily AI limit, such as the owner's. The monthly budget still applies to them. */
  AI_UNLIMITED_USERS: z.string().default(""),
  /** Set to "0" to skip AI phrasing of suggested bets. */
  AI_PHRASE_SUGGESTIONS: z.enum(["0", "1"]).default("1"),
  /** Web Push (VAPID). Optional: without both keys there is no push, only the in-app inbox. */
  VAPID_PUBLIC_KEY: z.string().min(20).optional(),
  VAPID_PRIVATE_KEY: z.string().min(20).optional(),
  VAPID_SUBJECT: z
    .string()
    .refine((s) => s.startsWith("mailto:") || s.startsWith("https://"), "VAPID_SUBJECT must be mailto:… or https://…")
    .optional(),
  /** Bearer secret for /api/cron/notifications. Unset: the route always answers 401. */
  CRON_SECRET: z.string().min(16, "CRON_SECRET must be at least 16 characters").optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment:\n${msg}`);
  }
  if (appUrlStrict()) {
    const r = checkPublicAppUrl(parsed.data.NEXT_PUBLIC_APP_URL);
    if (!r.ok) throw new Error(`Invalid environment:\n  NEXT_PUBLIC_APP_URL: ${r.error}`);
  }
  cached = parsed.data;
  return cached;
}

export const isProd = () => process.env.NODE_ENV === "production";

/** Dev-only demo login ("continue as Akhil"). Never available in production builds. */
export const demoLoginEnabled = () => process.env.NODE_ENV !== "production";

export function aiEnabled(): boolean {
  return Boolean(process.env.OPENAI_API_KEY);
}
