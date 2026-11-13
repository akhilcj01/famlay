# Callit

Make any bet with your friends. Describe it in one line, AI sets the lines and live odds, and a ledger keeps score.

Dark, numbers-first and mobile-first, styled after Kalshi and Novig. Next.js 16 (App Router), TypeScript, Tailwind v4, Framer Motion, Prisma (SQLite locally, Postgres in production), OpenAI (optional).

> **Not real-money gambling.** Callit never holds, moves or processes money. Stakes are IOUs between friends, tracked for fun.
>
> The app name lives in one constant: `lib/config.ts` → `APP_NAME`.

## Quick start (SQLite, zero setup)

```bash
npm install                 # also generates the Prisma client
cp .env.example .env        # DATABASE_URL="file:./dev.db"
npm run db:push             # create the schema
npm run seed                # demo users Akhil, AJ, Rishi, TJ + a group + bets
npm run dev                 # http://localhost:3000
```

Create an account with email + password. In development only, the welcome page also shows one-tap **demo users** (hidden and rejected server-side when `NODE_ENV=production`). Join the demo group at `/join/sundayrun`.

### AI odds (optional)

```bash
# .env
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-5-nano     # default: the cheapest model
AI_DAILY_LIMIT=25           # uncached AI calls per user per day
```

Without a key everything runs on the math engine.

### Postgres (production parity)

`prisma/schema.prisma` is the single source of truth (SQLite provider). `scripts/db.mjs` generates `prisma/postgres/schema.prisma` from it and picks the right schema based on `DATABASE_URL`, so every `npm run db:*` command works for both.

```bash
docker compose up -d                                     # local Postgres 17
export DATABASE_URL="postgresql://callit:callit@localhost:5432/callit"
npm run db:deploy                                        # apply prisma/postgres/migrations
npm run seed
npm run build && npm start
```

## Deploying (e.g. Vercel)

1. Set `DATABASE_URL` (Postgres), `NEXT_PUBLIC_APP_URL` (public origin), and optionally `OPENAI_API_KEY` / `OPENAI_MODEL`.
2. Generate a cron secret and store it as `CRON_SECRET` in the host's secret store (never in git):
   `openssl rand -hex 32`. Use a different value per environment.
3. Push (optional): generate VAPID keys once with `npx web-push generate-vapid-keys` and set
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Without them the inbox still works, no pushes.
4. Schedule `GET /api/cron/notifications` every minute with `Authorization: Bearer $CRON_SECRET`
   (e.g. a Vercel cron). Without `CRON_SECRET` the route fails closed (401) and no pushes go out.
5. Build command: `npm run build` (generates the Postgres client automatically from `DATABASE_URL`).
6. Run `npm run db:deploy` once per release to apply migrations.
7. Don't run the seed in production. Demo login is disabled there anyway.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Generate the Prisma client for `DATABASE_URL`, then build |
| `npm test` | Vitest: unit tests + an integration suite on a throwaway SQLite DB |
| `npm run lint` | `tsc --noEmit` |
| `npm run seed` | Wipe and reseed demo data |
| `npm run db:push` / `db:deploy` | Push schema (dev) / apply migrations (prod) |
| `npm run db:migrations` | Regenerate the baseline migrations for both providers |
| `npm run icons` | Re-render PWA icons into `public/icons` |

## How it works

### Creating a bet: `lib/nl`, `lib/ai`, `lib/odds`
One text box ("AJ vs Rishi, who eats a burrito faster", "Catan game night tonight, 4 players", "O/U 15.5 threes out of 30"). Templates remain as quick-start chips.

1. **Rules parser** (`lib/nl/parse.ts`, always runs, free): participants (vs / lists / known friends / "me"), N players, O/U lines, shooting stats (`8/20`), H2H records ("won 7 of the last 10"), best-of-N, time limits, FC teams, skill hints, category.
2. Structured bets go to the **math models**: shooting → binomial, records → Bayesian H2H, FC teams → Poisson (optionally with AI-researched ratings).
3. Anything else goes to **OpenAI** (`lib/ai/parse.ts`): Responses API, strict JSON schema, low reasoning effort, small output cap. The `web_search` tool is attached only when the text names real teams, leagues or athletes (`needsWebSearch`).
4. Every AI call (`lib/ai/openai.ts`) is cached in the DB for 24h (keyed by normalized prompt + instructions), counts against a per-user daily cap (cache hits are free), and returns `null` on any failure. Callers then fall back to the rules parser and math, so a bet always gets lines.

### Live odds: `lib/odds/live.ts`
A tiny market maker. Each outcome's price blends the model probability with pick flow (`(6·model + picks) / (6 + N)`), capped at ±15 points from the model and renormalized. Picks lock the price you saw. Every move writes an `OddsTick`, which drives the animated sparkline on each outcome. Pages subscribe to `/api/live` (Server-Sent Events). The server polls a cheap DB version every 2.5s, and streams end after 55s so they work on serverless. If SSE keeps failing, the client falls back to polling.

### Lines from friends
Anyone can propose a line on an open bet (yes/no, over/under, this-or-that, with their own odds). It goes live instantly in "open" mode. In "approval" mode (the default), the creator approves or rejects it.

### Settlement: `lib/bets.ts`, `lib/settle.ts`, `lib/votes.ts`
- **Creator mode:** the creator settles. Participants can flag a dispute; the creator can stand by the result or reopen it (blocked once anyone has marked a debt paid).
- **Group vote:** anyone with a pick proposes the result. It settles when a strict majority of participants (pickers + creator) confirm. Once a majority is out of reach, the proposal is rejected and the bet is flagged as disputed.
- Payouts are zero-sum and odds-aware. Each debt is a `Transfer`, and either side can **mark it paid / settled up**. Rivalry pages show the outstanding balance next to the all-time one, with a one-tap "settled up".

### Badges, suggestions, Wrapped
- `lib/badges.ts`: 18 badges (first call, streaks 3/5/10, underdog at +300 or longer, rivalry king, group champ, settle-up saint, night owl, creator milestones…). They're re-evaluated after every pick, settlement, line and payment, and show an unlock toast and a feed item.
- `lib/personalize.ts`: builds a taste profile (categories, friends, stake types, hours) that drives "Suggested bets for you" on home and in the create flow. Titles can optionally be punched up by the cheap model (cached per user per day).
- `lib/wrapped.ts`: story-style recap per user or group for any period. Each slide has a public share page with its own OG image (`/api/og/wrapped`).

### Security
- Auth: bcrypt (cost 12) passwords. Sessions live in the DB; the cookie holds only a 256-bit token, and the DB stores just its sha256. The cookie is httpOnly, SameSite=Lax, and Secure in production.
- CSRF: Next's Server Action origin check, plus our own Origin/Sec-Fetch-Site check on every action and JSON route.
- Every input is validated with zod (`lib/validation.ts`). Rate limits are DB-backed sliding windows (`lib/ratelimit.ts`). The environment is validated at boot (`lib/env.ts`, `instrumentation.ts`). Security headers are set in `next.config.ts`.

### App map
`/welcome` (sign up / in) · `/` home (ledger, suggestions, badges, open bets, activity) · `/new` · `/b/[slug]` · `/groups`, `/groups/[id]`, `/groups/[id]/wrapped`, `/join/[code]` · `/rivals`, `/rivals/[id]` · `/feed` · `/u/[username]` · `/badges` · `/wrapped`, `/wrapped/u/[username]`, `/wrapped/g/[id]` · `/terms` · `/privacy` · PWA manifest, icons, offline page, `robots.txt`, `sitemap.xml`.
