# Callit (working name) — custom betting with friends

One-liner: make any bet with your friends, let AI set the line and the odds, and keep a live ledger of who's actually winning.

Tone: Kalshi / Novig. Dark, sharp, numbers-first, market-style odds tiles, satisfying animations. It should feel like a game you want to open again.

## Core loop
1. Create a bet: pick a type (video game, pickup sport, head-to-head, anything custom), describe it in plain words.
2. AI odds engine proposes lines and odds (moneyline, over/under totals, player props) from the context given.
3. Tweak lines, pick stakes (money, meals, cents, bragging rights), send via share link or to a group.
4. Friends open the link, tap the side they believe, lock in.
5. Settle: creator (or group vote) marks the result; ledger updates with animation.

## Odds engine (pluggable)
- Research step: if ANTHROPIC_API_KEY is set, a Claude agent with web search looks up real reference data (e.g. FC 26 team ratings / sportsbook-style odds for the two clubs) and returns structured JSON.
- Fallback math, always available, so the app works with zero keys:
  - Head-to-head record -> win probability (Bayesian smoothing on W/L, e.g. 7/10 -> ~68-70%).
  - Skill adjustment slider ("how much better is player A") -> Elo-style shift.
  - Video game soccer: seeded team rating table (attack/defense/overall) + skill gap -> expected goals per side -> Poisson -> win/draw/loss and total-goals lines (2.5, 3.5, 4.5).
  - Shooting props (e.g. AJ 8/20 threes, Rishi 12/20): binomial from stated or historical %; over/under lines on totals (e.g. 15.5 makes out of 30).
- Output: probability -> American odds and implied %, with a short "why" explanation.

## Social + ledger
- Users (lightweight: pick a username + avatar emoji, no passwords for MVP).
- Groups with invite links; group leaderboard (bets won, win %, net units/meals/cents, streaks).
- One-on-one rivalry ledger: me vs. each friend, all-time record, net balance, last 10 results.
- Activity feed with live updates.
- Shareable bet cards (OG image) so every bet is marketing.

## Stakes
Money (tracked, not processed), meals, cents, points/just for fun. No real-money processing in MVP; real-money is a later legal/licensing question.

## MVP stack
Next.js (App Router) + TypeScript + Tailwind + Framer Motion, SQLite via Prisma, server actions/API routes, polling or SSE for live feel. Runs locally with `npm run dev`; deployable to Vercel later (swap SQLite for Postgres).

## Name ideas
Callit, Dibs, Clutch, Lockd, Sidebet — building as "Callit" so it's a one-line rename later.
