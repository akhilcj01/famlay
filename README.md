# Callit

Make any bet with your friends. AI sets the line and the odds, and a live ledger keeps track of who's actually winning.

Dark, numbers-first and mobile-first, styled after Kalshi and Novig. Built with Next.js (App Router), TypeScript, Tailwind v4, Framer Motion, and Prisma + SQLite.

> The app name lives in one constant: `lib/config.ts` → `APP_NAME`. Change it there to rename the app.

## Setup

```bash
npm install                 # also runs `prisma generate`
cp .env.example .env        # DATABASE_URL="file:./dev.db"
npx prisma db push          # create the SQLite schema (or, on a fresh DB: npx prisma migrate dev)
npm run seed                # demo users Akhil, AJ, Rishi, TJ + a group + settled/open bets
npm run dev                 # http://localhost:3000
```

Open the app and tap **Continue as Akhil** (or any demo user), or create your own username + emoji.
To join the demo group, open `/join/sundayrun`.

### Optional: AI research

```bash
# .env
ANTHROPIC_API_KEY=sk-ant-...
```

With a key set, the odds engine first asks Claude (`claude-opus-5-5` with the server-side `web_search` tool) for real reference data, for example FC 26 team ratings, base make-rates for a shot type, or a probability estimate for a custom question. It returns structured JSON, which feeds into the same math. Without a key everything still works on the pure-math fallback.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | `prisma generate` + production build |
| `npm test` | Vitest unit tests for the odds math + settlement |
| `npm run seed` | Wipe and reseed demo data |
| `npm run setup` | `db push` + seed in one go |

## How it works

### Odds engine: `lib/odds/`
All pure TypeScript. The same code runs on the server and in the browser (the wizard reprices live as you edit).

| File | Model |
|---|---|
| `american.ts` | prob ↔ American odds, implied %, proportional vig (`applyVig`), decimal/profit multipliers |
| `h2h.ts` | Bayesian H2H with a Jeffreys Beta(½,½) prior (7 of 10 → 68.2%), Elo-style skill slider (60 Elo per notch), best-of-N series math |
| `distributions.ts` | Poisson / binomial pmfs, convolution, P(A>B), fair x.5 line finder |
| `teams.ts` | 47 seeded FC 26 clubs and national teams with approximate ATT/MID/DEF ratings |
| `models.ts` | Templates: **video game** (team ratings + skill → expected goals → Poisson → 1X2, totals, BTTS, win-by-2), **shooting** (historical % shrunk to a base rate → binomial → who makes more, combined O/U, per-player O/U), **H2H** (record + skill → moneyline/series/"goes the distance"), **custom** (gut call, optionally blended 70/30 with the AI estimate) |
| `research.ts` | Optional Claude + web search step (server-only). It never throws and returns `null` on any failure |
| `index.ts` | `generateLines(input, { vig, research })` → `{ markets, why[], source }` |

Every result comes with a short **"why these odds"** explanation.

### Settlement: `lib/settle.ts`
Settlement is zero-sum between friends. Winners are owed `stake × profit at their locked odds`. Losers put up their stake. Whatever both sides can cover changes hands pro-rata, so a long-shot winner collects more. A push or void moves nothing. Each transfer is stored, and those transfers power the rivalry ledger and the net balances.

### App
- `/welcome`: username + emoji identity, stored in a cookie
- `/new`: 4-step wizard: template → details → AI lines (editable: labels, total lines ±, probability sliders, add/remove props, vig toggle) → stakes + group → send
- `/b/[slug]`: shareable bet with copy/share button, odds tiles, lock-in animation, creator settle panel, win confetti, who-owes-who, and an OG image card (`/b/[slug]/opengraph-image`)
- `/groups`, `/groups/[id]`, `/join/[code]`: groups, invite links, leaderboard (W-L, win %, streak flames, net per stake)
- `/rivals`, `/rivals/[id]`: one-on-one ledger (all-time record, net balance, last 10)
- `/feed`: live activity (polling)
- `/u/[username]`: profile and stats

Stakes are money (tracked, never processed), meals, cents, or points for fun.

## Deploying
SQLite is for local use. For Vercel, switch `provider` in `prisma/schema.prisma` to `postgresql`, set `DATABASE_URL`, and run `prisma db push`.
