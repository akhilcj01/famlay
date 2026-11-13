# DONE: Engineering pass 1 (production readiness)

Everything in `team/ENG_PASS_1.md` is implemented on `main`. The previous `master` branch was renamed to `main`. The existing design language is kept; new screens reuse the same tokens and components. See README.md for architecture details.

## What was built

1. **OpenAI replaces Anthropic.** `@anthropic-ai/sdk` is removed.
   - Uses the `openai` SDK and the Responses API. The model comes from `OPENAI_MODEL` (default `gpt-5-nano`), with low reasoning effort, small `max_output_tokens`, and strict JSON-schema output.
   - The `web_search` tool is attached only when the bet names real teams, leagues or athletes, or for FC team ratings. In that case `tool_choice=required`, because nano otherwise skipped the search.
   - Results are cached in the DB for 24h. The key is a hash of the normalized prompt, the model, and the instructions/schema.
   - Each user gets `AI_DAILY_LIMIT` uncached calls per day (default 25). Cache hits are free.
   - Any error, missing key or rate limit means the math engine answers. The single entry point is `lib/ai/openai.ts`.
2. **"Bet on anything" creation.** `/new` opens on a single text box with example chips: eating, board games, sports, video games, chores, fitness, dares and more.
   - The rules parser (`lib/nl/parse.ts`) extracts participants, N-player fields, O/U lines, shooting stats, H2H records, best-of-N, time limits, FC teams, skill hints and the category.
   - Structured bets route to the math models: shooting → binomial, records → Bayesian H2H, FC → Poisson.
   - Everything else goes to the AI. With no AI available, sensible priors apply: even fields, category yes/no priors, and a user-stated line is treated as fair.
   - The four templates remain as quick-start chips.
3. **Friends add lines.** "Add your own line" on any open bet supports yes/no, over/under and this-or-that, each with its own odds. The creator approves it (default), or it goes live instantly when the bet's line mode is "Open". Lines show "line by X".
4. **Live odds.**
   - A bounded market maker (`lib/odds/live.ts`) blends the model probability with pick flow, capped at ±15 pts.
   - Picks lock the price you saw. Every move is recorded as an `OddsTick`, which drives an animated sparkline plus a ▲/▼ flash per outcome.
   - Pages subscribe to `/api/live` (SSE) and fall back to polling.
5. **Settlement.** Each bet uses either "creator settles" or "group vote" (strict majority of pickers + creator confirms).
   - A voted-down result flags the bet as disputed. Participants can also flag a creator-settled result.
   - The creator can stand by the result or reopen the bet, unless a debt is already paid.
   - "Mark paid / settled up" works on every debt (money, meals, cents), plus a one-tap "Settled up with X" on rivalry pages. Rivalry balances show what's outstanding vs the all-time total.
6. **Badges.** 18 badges, including first call, Heater/On Fire/Unconscious (3/5/10 streaks), Dog Day (+300 or longer), Rivalry King, Group Champ, Settle-Up Saint, Night Owl, creator milestones (1/10/25), Sharp, Oracle, Line Maker and more.
   - Badges are evaluated after every pick, settlement, line and payment.
   - Unlocks get a toast, confetti and a feed item. There's a `/badges` page with progress bars, and a profile strip.
7. **Personalization.** A taste profile (categories, friends, stake types, hours, recency-weighted) drives "Suggested bets for you" on home and in the create flow: a rematch after a loss, favorite categories with real friends, weekend game night, and categories you haven't tried. Titles can optionally be AI-phrased, cached per user per day.
8. **Callit Wrapped.** A story-style recap at `/wrapped`, `/groups/[id]/wrapped`, `/wrapped/u/[username]` and `/wrapped/g/[id]`, for this week / 30d / 90d / this year / all time.
   - User slides: total calls, record and win %, biggest win (in units), longest shot, nemesis / favorite victim, favorite category, best streak, badges, and the ledger.
   - Group slides: champ, most active, biggest upset, hottest rivalry, favorite category.
   - Tap or hold navigation, auto-advance, and "Share this card". Each slide gets its own OG image (`/api/og/wrapped`).
9. **Production readiness.**
   - **Auth:** email + password with bcrypt and DB sessions (httpOnly, SameSite=Lax, Secure in prod; only the token hash is stored). Dev-only demo login is hidden and rejected when `NODE_ENV=production`.
   - **CSRF:** Next's origin check plus our own Origin/Sec-Fetch-Site check on all actions and JSON routes.
   - **Validation and rate limits:** zod on every input; DB-backed rate limits on auth, writes, picks and AI.
   - **Database:** a Postgres-ready Prisma setup. `prisma/schema.prisma` is the single source; `scripts/db.mjs` generates the Postgres schema and picks it by `DATABASE_URL`. There are baseline migrations for both providers, plus `docker-compose.yml`.
   - **Env:** zod validation at boot.
   - **Error and empty states:** 404, 500 (`error.tsx` + `global-error.tsx`), loading skeletons, empty and onboarding states.
   - **SEO/meta:** metadata/OG, robots, sitemap.
   - **PWA:** manifest, generated icons (incl. maskable + apple-touch), offline-fallback service worker.
   - **Security headers.**
   - **Disclaimer:** "Not real-money gambling, for fun / IOU tracking only" in the footer, signup, create flow and share cards. `/terms` and `/privacy` are draft pages.
10. **Tests.** 83 Vitest tests, all passing, plus `npm run build` passing.
    - New unit suites: live odds, votes, badges, Wrapped stats/slides, NL parsing + web-search gating + AI-output normalization, personalization.
    - An integration suite runs on a throwaway SQLite DB: live repricing with locked prices, proposed lines, vote accept/reject, disputes + reopen, mark paid, and the AI→math fallback.

## How to run
```bash
npm install
cp .env.example .env          # add OPENAI_API_KEY to enable AI odds
npm run db:push && npm run seed
npm run dev                   # http://localhost:3000. Sign up, or use a dev-only demo user
npm test
npm run build
```
For Postgres, run `docker compose up -d`, set `DATABASE_URL=postgresql://callit:callit@localhost:5432/callit`, then `npm run db:deploy && npm run seed`. Production also needs `NEXT_PUBLIC_APP_URL`.

### Deploy checklist
1. `DATABASE_URL` (Postgres) and `NEXT_PUBLIC_APP_URL` (https origin); `OPENAI_API_KEY` / `OPENAI_MODEL` optional.
2. `CRON_SECRET`: generate with `openssl rand -hex 32` (fresh per environment, 16+ chars), store it in the host's secrets, never in git.
3. VAPID keys for push (optional): `npx web-push generate-vapid-keys`, then `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.
4. Cron: `GET /api/cron/notifications` every minute with `Authorization: Bearer $CRON_SECRET` (fails closed with 401 when unset).
5. `npm run build`, then `npm run db:deploy` once per release (migrations 0001–0004). No seed in production.

**Existing local DBs:** the schema was re-baselined. Delete `prisma/dev.db`, then run `npm run db:push && npm run seed`.

## Verification done
- `npm test` passed 83/83 and `npm run build` was clean on the final commit, checked in a separate worktree (see the note on the concurrent fix pass below).
- **Headless Chromium E2E against the production build:**
  - Ran at 390×844 and 1280×800.
  - Signup (short password blocked) → sign out → wrong password shows an error, with the email kept → sign in.
  - 3 new accounts join the demo group. One creates a bet from text with group-vote settlement and open lines.
  - A second user's pick moves the creator's open page live over SSE (TJ EVEN → -133). A third user adds a line instantly and picks.
  - Propose → confirm settles it by vote. Mark paid. The rivalry shows "All settled up".
  - Wrapped, badges, group and 404 pages; manifest, robots, sitemap, OG images and icons all return 200.
  - A cross-site POST to `/api/parse` returns 403. There were no console errors. Screenshots are in `team/shots/01-*.png` through `30-*.png`.
- **Postgres:** the same E2E passed against an embedded Postgres 17 (`migrate deploy` → seed → build → full flow) in an isolated copy.
- **Live OpenAI (gpt-5-nano):** about 10 calls in total, a few cents.
  - The plain parse works.
  - The web-search parse found real reference odds and cited a source (scoresandodds.com).
  - A repeat lookup hit the cache in 2ms.
  - These calls led to fixes: force the search when it's attached, don't invent facts about friends, names-only labels, and dedupe repeated markets.

## Known gaps / next steps
- **Concurrent fix pass.** A separate "engineering fix pass 1" Claude process started editing this tree at 02:26 while this pass still held the lock. It is adding withdraw/counter lines and unmark-paid in `lib/bets.ts` and `prisma/schema.prisma`. Those uncommitted edits are theirs and are not in my commits. Re-run `npm test && npm run build` after they land.
- **No email flows yet.** There's no password reset, email verification or magic link, because no email provider exists. Account export/delete is promised on `/privacy` but has no UI yet.
- **SSE scale.** Each open stream polls a cheap DB version every 2.5s. That's fine for friends-scale traffic; at scale, move to Postgres LISTEN/NOTIFY or Redis pub/sub. On serverless, streams end at 55s and reconnect.
- **Postgres not tried on a hosted provider.** It was verified locally only. Serverless deploys should add a pooler (pgbouncer / Prisma Accelerate). Migrations are a single baseline; use `prisma migrate dev` against Postgres for incremental changes from now on.
- **npm overrides.** `package.json` pins `deepmerge-ts` to ^8.0.2 (GHSA-ggr8-5vv4-36mx, pulled in by `prisma` -> `@prisma/config`). Drop the override once Prisma itself ships deepmerge-ts 8.
- **Settled amounts are owner-only.** Profile "Net by stake", per-bet net on profile cards and Wrapped amounts render only for the owner; shared Wrapped pages and `/api/og/wrapped` show the record instead. Group leaderboards (and the home rail standings) show no amounts to anyone, members and the viewer's own row included: they rank by record (wins minus losses), then win rate, then bragging-rights points, then wins, name, id, and the loader (`groupLeaderboard`) carries no net or stake. Bet amounts (stake, slip "You put up … to win …", each picker's net, feed "· $X changed hands") show only to people with a pick on that bet and to its creator when they are a side (picked, or named as a participant / outcome); a creator who only organizes or referees, the bet's group and link visitors see none (`canSeeAmounts`, P1 from QA at 3f37507).
- **Rate limiter.** It's DB-backed and not strictly atomic. It's a guard rail, not billing-grade.
- **AI quality.** gpt-5-nano lines are decent but sometimes generic. The team's 62-prompt gate (`research/ai-eval-set.json`) was not run in this pass. AI-generated O/U markets have no distribution, so their line can't be nudged with ± in the editor (math totals can).
- **Public share links.** Wrapped share pages and bet pages are public to anyone with the link; group links are unguessable ids. Night Owl uses the picker's client-reported hour, which can be spoofed but is harmless.
- **Design pass items (deliberately not done here).**
  - Emoji-heavy UI.
  - Positional green/red tile colors, which the eng pass only partly addressed.
  - The default stake is still money; the design audit wants bragging rights.
  - Desktop is a mobile column.
  - Confetti/celebrate behaviour.
  - The raw share URL on the bet page.
- **Legal.** `/terms` and `/privacy` are drafts and need a lawyer before public launch.
