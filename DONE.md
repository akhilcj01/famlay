# DONE: Callit MVP

## What was built
All of PLAN.md is implemented as a Next.js 16 (App Router) + TypeScript + Tailwind v4 + Framer Motion + Prisma 6/SQLite app in the repo root. The app name is one constant (`lib/config.ts` → `APP_NAME`).

- **Identity:** username + emoji, no password, stored in a cookie. The welcome page has one-tap "continue as" buttons for the demo users.
- **Create-bet wizard (`/new`):** four templates:
  - 🎮 Video game match: FC 26 team picker with 47 seeded clubs and national teams, a skill slider, and an optional H2H record
  - 🏀 Pickup shooting challenge, e.g. AJ 8/20 vs Rishi 12/20, N shots each
  - 🥊 Head-to-head with record, e.g. 7 of the last 10, plus best-of-N
  - ✨ Fully custom: two sides plus a gut-call slider
- **AI-generated lines:**
  - Moneylines (2-way and 1X2), totals (main line plus an alternate, e.g. O/U 3.5 goals or combined makes out of 30), and props (BTTS, win by 2+, per-player O/U, series goes the distance).
  - Everything is editable before sending: market and outcome labels, ± total lines repriced client-side from the stored distribution, probability sliders, add/remove props, and a fair/4.5% vig toggle.
  - Each bet gets a "why these odds" explanation.
- **Stakes:** money (tracked only), meals, cents, or for-fun points, with a set amount per pick.
- **Sharing:** shareable `/b/[slug]` link with copy and native share buttons, plus a generated OG image card for each bet.
- **Picking:** tap a tile to open a lock-in sheet showing risk → to-win, then a "Locked" animation. Picker avatars appear under each side, and the page live-refreshes.
- **Settling:** the creator settles each market (or pushes/voids it). Settlement is zero-sum and odds-aware. The page shows who owes whom, and you get confetti and a toast if you won.
- **Groups:** invite links (`/join/[code]`), leaderboard (W-L, win %, net per stake type, streak flames 🔥 / 🧊), group bet board, and group activity.
- **Rivalry ledger:** you vs each friend, with the all-time record on markets where you took opposite sides, net balance per stake type, and the last 10 results.
- **Activity feed:** live, polled every 4–8s.
- **Profile:** record, win %, best streak, bets called, net per stake (ticking counters), last 10 results.
- **Odds engine (`lib/odds`):**
  - Pure-TypeScript math: Bayesian H2H (Jeffreys prior), Elo skill shift, Poisson goals model, binomial shooting with base-rate shrinkage, prob ↔ American odds, and vig.
  - Optional research step: if `ANTHROPIC_API_KEY` is set, it calls Claude (`claude-opus-5-5`, `web_search_20260209` tool, low effort) through `@anthropic-ai/sdk`. The JSON it returns is validated and fed into the math.
  - On any failure it falls back to the math, so the app works fully without a key.
- **Seed:** Akhil, AJ, Rishi, TJ, the "Sunday Run Club" group (`/join/sundayrun`), 7 settled bets and 3 open ones.
- **Tests:** 31 Vitest tests covering the odds math (American odds, vig, Bayesian H2H, Elo, series, Poisson/binomial, line finding, all four templates, research override) and settlement (zero-sum, long-shot payouts, pushes).

## How to run
```bash
npm install
cp .env.example .env
npx prisma db push
npm run seed
npm run dev          # → http://localhost:3000, tap "Continue as Akhil"
npm test
```
Optional: add `ANTHROPIC_API_KEY=...` to `.env` for live AI research.

## Verification done
- `npm run build` passes with no type errors.
- `npm test`: 31/31 pass.
- Every route returned 200 against the production build.
- A headless Chrome run at iPhone size (390×844) went through the full flow with no console errors:
  - create a bet through the wizard
  - lock in a pick as Akhil and another as TJ
  - settle the bet
  - confetti fires and the ledger and transfers update

## Known gaps / next steps
- **Identity is honor-system.** No passwords, and anyone can "continue as" any user. That's fine for a friends MVP, but real auth (magic link or passkeys) is needed before going public.
- **Live updates use polling** (`router.refresh()`), not SSE or websockets.
- **Settlement is creator-only.** PLAN.md's "group vote" alternative isn't built.
- **One stake amount per pick**, set by the creator. Pickers can't choose their own size.
- **Money is tracked only.** There is no payment processing and no "mark as paid" step yet.
- **FC 26 ratings are approximate hand-seeded estimates**, not official EA data. The AI research step replaces them when a key is set.
- **The AI research step hasn't been exercised against the live API in this build** because no key was available here. It's type-checked against the SDK, and failures fall back to the math.
- **H2H skips web research**, since a personal record is the best data.
- **SQLite is local only.** For Vercel, switch Prisma to Postgres. Next.js also warns that `package.json#prisma` (the seed config) is deprecated in Prisma 7.
- **Unique usernames are matched case-insensitively in app code**, not by a DB constraint.
