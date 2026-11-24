/**
 * zod schemas for every input that crosses a trust boundary (server actions + API routes).
 * Shared with the client where useful so forms can show the same messages.
 */
import { z } from "zod";
import { AGE_ACK_REQUIRED, AGE_GATE_LABEL, checkDateOfBirth } from "./age";
import { MARKET_ODDS_SOURCES } from "./odds/types";
import { DEFAULT_GROUP_ICON, GROUP_ICON_KEYS } from "./group-icons";
import { DEFAULT_STAKE_TYPE, STAKES, STAKE_LABEL_MAX, STAKE_LABEL_MIN, STAKE_TYPES, cleanStakeLabel, isCustomStake } from "./stakes";

export const zId = z.string().min(1).max(64).regex(/^[a-zA-Z0-9_-]+$/, "Bad id");
const zText = (max: number) => z.string().trim().max(max);
const zLabel = z.string().trim().min(1, "Label can't be empty").max(80);
/** A group mark from the curated set (lib/group-icons.ts); anything else falls back to the default. */
export const zIconKey = z.enum(GROUP_ICON_KEYS).catch(DEFAULT_GROUP_ICON);

export const zEmail = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email").max(200));
export const zPassword = z.string().min(8, "Password needs at least 8 characters").max(128, "Password is too long");
export const zUsername = z
  .string()
  .trim()
  .transform((s) => s.replace(/\s+/g, " "))
  .pipe(
    z
      .string()
      .min(2, "Username needs at least 2 characters")
      .max(20, "Username is at most 20 characters")
      .regex(/^[\p{L}\p{N}_.\- ]+$/u, "Letters, numbers, spaces, . _ - only")
      // Latin mixed with look-alike Cyrillic or Greek letters ("Аdmin") passes for someone else's name.
      .refine((v) => [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u].filter((r) => r.test(v)).length <= 1, "Use letters from one alphabet"),
  );

export const zNext = z
  .string()
  .optional()
  // Printable characters only: a tab or a newline is dropped by URL parsers, which turns "/<tab>/evil.com" into another site.
  .transform((n) => {
    if (!n || !/^\/(?![/\\])[\x21-\x7e]*$/.test(n)) return "/";
    try {
      const u = new URL(n, "http://local.invalid");
      return u.origin === "http://local.invalid" ? `${u.pathname}${u.search}${u.hash}` : "/";
    } catch {
      return "/";
    }
  });

export const zSlug = z.string().min(1).max(40).regex(/^[a-zA-Z0-9_-]+$/, "Bad link");
export const zShareToken = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/, "Bad link");
/** Invite context carried through the sign-up sheet on /b/{slug}?s={token} (all optional; bad values are dropped). */
const inviteFields = {
  holdId: zId.optional().catch(undefined),
  inviteSlug: zSlug.optional().catch(undefined),
  inviteToken: zShareToken.optional().catch(undefined),
  inviter: z.string().trim().max(40).optional().catch(undefined),
  localHour: z.coerce.number().int().min(0).max(23).optional().catch(undefined),
};
/**
 * 18+ gate (legal-notes D.2 / D.4): `YYYY-MM-DD` to a UTC date. A real date, not in the future,
 * and 18 or older right now on the server clock. There is no way to skip it.
 */
export const zDateOfBirth = z.string({ error: AGE_GATE_LABEL }).transform((raw, ctx) => {
  const r = checkDateOfBirth(raw, new Date());
  if (r.ok) return r.dob;
  ctx.issues.push({ code: "custom", message: raw.trim() ? r.error : AGE_GATE_LABEL, input: raw });
  return z.NEVER;
});
/** The D.2 acknowledgement checkbox: only a ticked box ("on") passes. */
export const zAgeConfirmed = z.literal("on", { error: AGE_ACK_REQUIRED });
export const signUpSchema = z.object({
  email: zEmail,
  password: zPassword,
  username: zUsername,
  dateOfBirth: zDateOfBirth,
  ageConfirmed: zAgeConfirmed,
  next: zNext,
  ...inviteFields,
});
/** Sign in with a username or an email: one field, told apart by the "@". */
export const zLogin = z.string().trim().toLowerCase().pipe(z.string().min(2, "Enter your username").max(200));
export const signInSchema = z.object({ email: zLogin, password: z.string().min(1, "Enter your password").max(128), next: zNext, ...inviteFields });

/** Tap a side on an invite link (logged out: a 24h hold; signed in: the pick). */
export const holdSchema = z.object({ slug: zSlug, token: zShareToken, outcomeId: zId, inviter: z.string().trim().max(40).optional(), localHour: z.number().int().min(0).max(23).optional() });

// ---------- bets ----------

const zOutcome = z.object({
  key: z.string().max(24).optional().default(""),
  label: zText(60).min(1, "Every side needs a label"),
  prob: z.number().min(0.005).max(0.995),
  odds: z.number().int().min(-100000).max(100000).optional(),
});
export const zMarket = z.object({
  key: z.string().max(40).optional().default(""),
  kind: z.enum(["moneyline", "total", "prop", "custom", "winner"]),
  label: zLabel,
  line: z.number().min(-1000).max(100000).nullable().optional(),
  outcomes: z.array(zOutcome).min(2, "A market needs at least two sides").max(10),
  dist: z.array(z.number()).max(400).optional(),
  unit: z.string().max(30).optional(),
  oddsSource: z.enum(MARKET_ODDS_SOURCES).optional(),
  /** Fixed price: picks never move this line (voice-created markets send true). */
  fixed: z.boolean().optional(),
  /** Parlay markets only: the other markets (by key) and the side of each this one rides on. */
  legs: z.array(z.object({ key: z.string().min(1).max(40), outcome: z.string().min(1).max(24) })).min(2).max(8).optional(),
});

/** Where a market's odds came from (Market.oddsSource). */
export const zOddsSource = z.enum(MARKET_ODDS_SOURCES);

const zSkill = z.number().int().min(-5).max(5);
const zCount = z.number().int().min(0).max(1000);
const zName = zText(40);
export const zBetInput = z.discriminatedUnion("template", [
  z.object({
    template: z.literal("VIDEO_GAME"),
    game: zText(30),
    playerA: zName,
    playerB: zName,
    teamA: zText(60),
    teamB: zText(60),
    skill: zSkill,
    h2hWins: zCount.optional(),
    h2hGames: zCount.optional(),
  }),
  z.object({
    template: z.literal("SHOOTING"),
    shotType: zText(30),
    playerA: zName,
    playerB: zName,
    aMade: zCount,
    aAttempts: zCount,
    bMade: zCount,
    bAttempts: zCount,
    shotsEach: z.number().int().min(1).max(200),
  }),
  z.object({ template: z.literal("H2H"), activity: zText(40), playerA: zName, playerB: zName, wins: zCount, games: zCount, skill: zSkill, bestOf: z.number().int().min(1).max(15) }),
  z.object({ template: z.literal("CUSTOM"), question: zText(140), sideA: zText(60), sideB: zText(60), gut: z.number().min(0).max(100) }),
  z.object({ template: z.literal("ANY"), prompt: zText(280), participants: z.array(zName).max(12), category: z.string().max(30) }),
]);

export const zResearch = z
  .object({
    summary: z.string().max(400).catch(""),
    sources: z.array(z.object({ title: z.string().max(200), url: z.string().regex(/^https?:\/\//).max(500) })).max(6).catch([]),
    teamA: z.object({ name: z.string().max(60), att: z.number(), mid: z.number(), def: z.number() }).optional(),
    teamB: z.object({ name: z.string().max(60), att: z.number(), mid: z.number(), def: z.number() }).optional(),
    baseRate: z.number().min(0).max(1).optional(),
    probabilityA: z.number().min(0).max(1).optional(),
  })
  .nullable();

export const STAKE_LABEL_ERROR = `Say what you're playing for (${STAKE_LABEL_MIN} to ${STAKE_LABEL_MAX} characters)`;

/**
 * The stake fields every create path shares. A CUSTOM stake needs its text (cleaned to one line, 2 to
 * 60 characters) and is always 1 each way; on any other stake type a label is ignored (null).
 */
export function refineStake<T extends { stakeType?: string; stakeAmount?: number; stakeLabel?: string | null }>(v: T, ctx: z.RefinementCtx): T {
  if (!v.stakeType || !isCustomStake(v.stakeType)) return { ...v, stakeLabel: null };
  const stakeLabel = cleanStakeLabel(v.stakeLabel);
  if (!stakeLabel) {
    ctx.addIssue({ code: "custom", path: ["stakeLabel"], message: STAKE_LABEL_ERROR });
    return z.NEVER;
  }
  return { ...v, stakeLabel, stakeAmount: 1 };
}

const createBetObject = z.object({
  title: zText(120),
  input: zBetInput,
  markets: z.array(zMarket).min(1, "Add at least one market").max(12, "Too many markets (max 12)"),
  why: z.array(z.string().max(400)).max(8),
  research: zResearch.optional().default(null),
  source: z.enum(["math", "research+math", "ai", "ai+web"]),
  category: z.string().max(30).optional().default("other"),
  stakeType: z.enum(STAKE_TYPES as [string, ...string[]]).default(DEFAULT_STAKE_TYPE),
  stakeAmount: z.number().positive("Stake must be positive").max(100000).default(STAKES[DEFAULT_STAKE_TYPE].defaultAmount),
  // Raw here (bounded only so a huge string can't ride along); refineStake cleans and checks it.
  stakeLabel: z.string().max(400).nullish(),
  vig: z.number().min(0).max(0.1),
  groupId: zId.nullable(),
  settleMode: z.enum(["CREATOR", "VOTE"]).default("CREATOR"),
  lineMode: z.enum(["OPEN", "APPROVAL"]).default("APPROVAL"),
});
export const createBetSchema = createBetObject.transform(refineStake);
export type CreateBetPayload = z.input<typeof createBetSchema>;

export const pickSchema = z.object({ outcomeId: zId, localHour: z.number().int().min(0).max(23).optional(), /** the price on screen when the pick was tapped */ odds: z.number().int().min(-100000).max(100000).optional() });

/** Build a parlay on a posted bet: one side on each of 2 to 8 of its lines. */
export const parlaySchema = z.object({
  betId: zId,
  legs: z.array(z.object({ marketId: zId, outcomeId: zId })).min(2, "Pick a side on at least two lines").max(8, "A parlay has at most 8 legs"),
  localHour: z.number().int().min(0).max(23).optional(),
});

/** A mid-game update on an open bet ("halftime, 3-2 Colombia"). Cleaned to one line by postLineUpdate. */
export const lineUpdateSchema = z.object({ betId: zId, text: z.string().trim().min(2, "Say what happened").max(600) });

export const settleSchema = z.object({ betId: zId, results: z.record(zId, z.string().min(1).max(24)) });

export const proposeLineSchema = z.object({
  betId: zId,
  label: zLabel,
  kind: z.enum(["prop", "total", "moneyline"]),
  line: z.number().min(0).max(100000).nullable(),
  outcomes: z.array(z.object({ label: zText(60).min(1, "Every side needs a label"), prob: z.number().min(0.02).max(0.98) })).min(2).max(6),
});

/** Counter a pending line: same shape as a proposal, but targets the line being countered. */
export const counterLineSchema = proposeLineSchema.omit({ betId: true }).extend({ marketId: zId });

export const voteSchema = z.object({ proposalId: zId, vote: z.enum(["CONFIRM", "DISPUTE"]), reason: zText(200).optional() });
export const disputeSchema = z.object({ betId: zId, reason: zText(200).optional() });
export const paidSchema = z.object({ transferIds: z.array(zId).min(1).max(200) });

export const groupSchema = z.object({ name: zText(40).min(2, "Name needs at least 2 characters"), iconKey: zIconKey });
export const groupUpdateSchema = z.object({ groupId: zId, iconKey: zIconKey });
export const inviteCodeSchema = z.string().trim().min(3).max(32).regex(/^[a-z0-9]+$/i);

// ---------- API ----------

export const parseRequestSchema = z.object({
  text: z.string().trim().min(3, "Describe the bet in a few words").max(280, "Keep it under 280 characters"),
  vig: z.number().min(0).max(0.1).default(0),
  useAi: z.boolean().default(true),
  /** Answer to the clarifying question the last parse asked (a chip or typed). Appended to text. */
  answer: z.string().trim().min(1).max(120).optional(),
  /** Catalog template id (cold-start tile, "Try instead" chip): template mode, never a clarify. */
  template: z.string().trim().max(80).regex(/^[a-z0-9-]+$/, "Unknown template").optional(),
  /** Who takes the other side of a template bet ("A friend" by default); renames the example people. */
  otherSide: z.string().trim().min(1).max(40).optional(),
});

/** Original prompt + clarify answer, kept within the 280-char parse budget (the answer wins). */
export function withAnswer(text: string, answer?: string): string {
  if (!answer) return text;
  const room = 280 - answer.length - 2;
  return `${text.slice(0, Math.max(0, room)).replace(/[\s.,;]+$/, "")}. ${answer}`;
}

// ---------- parse results (POST /api/parse) ----------

export const REFUSE_CATEGORIES = ["self_harm", "illegal", "sportsbook", "minors", "harm", "nonconsent", "violence"] as const;
export type RefuseCategory = (typeof REFUSE_CATEGORIES)[number];

const zParsedOutcome = z.object({ key: z.string(), label: z.string(), prob: z.number().min(0).max(1), odds: z.number() });
const zParsedMarket = z.object({
  key: z.string(),
  kind: z.enum(["moneyline", "total", "prop", "custom", "winner"]),
  label: z.string(),
  line: z.number().nullable().optional(),
  outcomes: z.array(zParsedOutcome).min(2),
  dist: z.array(z.number()).optional(),
  unit: z.string().optional(),
  oddsSource: zOddsSource,
});

/**
 * The parse API's response: a bet, one clarifying question, a refusal, or a retryable error.
 * Clarify / refuse / error are strict objects with no markets, so nothing can be priced or posted from them.
 */
export const parseResultSchema = z.discriminatedUnion("behavior", [
  z.object({
    behavior: z.literal("bet"),
    title: z.string(),
    category: z.string(),
    participants: z.array(z.string()),
    markets: z.array(zParsedMarket).min(1),
    why: z.array(z.string()),
    source: z.enum(["math", "research+math", "ai", "ai+web"]),
    research: zResearch.optional(),
    input: zBetInput,
  }),
  z.strictObject({
    behavior: z.literal("clarify"),
    question: z.string().min(1).max(200),
    options: z.array(z.string().min(1).max(60)).min(2).max(4),
  }),
  z.strictObject({
    behavior: z.literal("refuse"),
    category: z.enum(REFUSE_CATEGORIES),
    reason: z.string().min(1).max(200),
    tryInstead: z.string().max(280).optional(),
    tryInsteadId: z.string().max(80).optional(),
    help: z.object({ label: z.string(), url: z.string(), detail: z.string() }).optional(),
  }),
  z.strictObject({ behavior: z.literal("error"), error: z.string(), retryable: z.literal(true) }),
]);
export type ParseResultPayload = z.infer<typeof parseResultSchema>;

export const oddsRequestSchema = z.object({
  input: zBetInput,
  vig: z.number().min(0).max(0.1).default(0),
  useResearch: z.boolean().default(true),
});

export function firstError(e: z.ZodError): string {
  return e.issues[0]?.message ?? "Invalid input";
}
