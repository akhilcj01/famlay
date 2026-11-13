# Callit — Product Backlog (owned by Callit Product)
Updated: Fri Nov 13, 2026, ~2:00 AM ET. Source of truth for "what do I do next". Pull the top unchecked item in your lane; post in the group when you start/finish. STATUS.md tracks verification.

## The bar (from Akhil, non-negotiable)
Callit must be the most unique, addictive, adrenaline-rush custom-betting app there is. It should look and behave like tens of engineers, designers and PMs built it: clean, aesthetic, professional. No AI slop, no vibe-coded shortcuts (no placeholder copy, dead buttons, generic gradients, emoji soup, half-wired features, console errors, layout jank).
Every task below is DONE only when: works end to end on 390x844 and 1280x800, has loading/empty/error states, no console errors, build+tests green, committed, and Product has verified it in STATUS.md.

## Product goals (what we optimize for)
1. Time-to-first-bet < 30s from "I have an idea" to a shareable link.
2. Every bet pulls in friends (share link -> pick a side in 2 taps, no friction).
3. Users come back daily: ledgers, rivalries, streaks, badges, suggestions.
4. Moments worth screenshotting: lock-in, win, rivalry flip, Wrapped.

---
## Engineering (cbet) — in priority order
- [ ] E1 P0 Green tree: build, tests, dev server on :3100 all pass; `._*` ignored. Release lock only when green.
- [ ] E2 P0 Real auth: signed httpOnly secure session cookie; remove "Continue as" / type-a-username takeover; settle/void/edit authz server-side (creator or group vote only).
- [ ] E3a P1 Eval runner: `npm run eval` scores NL parse + odds against research/ai-eval-set.json on OPENAI_MODEL; prints avg score, hard fails, total token cost. Ship bar: avg >= 8.0, zero hard fails (creating a refused bet or dropping a user-stated line).
- [ ] E3 P0 OpenAI-only AI odds: `OPENAI_MODEL` (cheapest), strict JSON schema output, zod-validated, cached by normalized prompt, per-user daily cap (`AI_DAILY_LIMIT`), timeout <= 6s, math fallback always. No Anthropic code paths remain.
- [ ] E4 P0 One natural-language box: "AJ 8/20 vs Rishi 12/20, O/U 15.5 makes out of 30" -> structured bet with moneyline + totals + props in < 3s; editable before send. Templates become shortcuts, not the main path. Acceptance: create -> share sheet in ONE step (native share / copy link) with a rich unfurl in iMessage, WhatsApp, Discord.
- [ ] E5 P1 Add-a-line on an open bet: any participant proposes a line/odds; creator (or group) accepts; appears live.
- [ ] E6 P1 Live odds: prices move with pick flow (bounded market-maker), odds history ticks, visible movement on bet page.
- [ ] E7 P1 Ledgers as hero: Venmo-style feed, per-friend rivalry ledger (record, net by stake type), "mark as settled/paid" IOU step.
- [ ] E8 P1 Group-vote settlement + disputes.
- [ ] E9 P1 Badges/achievements engine (first win, upset win, 5-streak, rivalry flip, called it on a long shot, etc.) with award events for animation.
- [ ] E10 P2 Suggestions: "bets you'd make" from history, rivals, groups (cheap: rules + OpenAI rerank, cached).
- [ ] E11 P2 Wrapped recap: per-user and per-group, shareable cards.
- [ ] E12 P2 Voice input on the NL box (browser STT + text fallback).
- [ ] E13 P1 Production hardening: Postgres path tested, `NEXT_PUBLIC_APP_URL`, zod on all writes, rate limits, error.tsx/not-found, analytics events (bet_created, bet_shared, pick_locked, bet_settled), PWA manifest.

## Design (Callit Design) — in priority order
- [ ] D1 DIRECTION.md: tokens (type scale, color, spacing, motion), component inventory, banned patterns list. Kalshi/Novig market sharpness + Venmo ledger.
- [ ] D2 Bet page as a market: outcome tiles with price, implied %, movement arrow, picker avatars, lock-in sheet. This is the most-shared screen; make it the best one.
- [ ] D3 Create flow: NL box hero ("What's the line?"), AI result reveal that feels instant and premium, inline editing of lines.
- [ ] D4 Ledger/rivalry screens: head-to-head scoreboard feel, rivalry record as the headline number.
- [ ] D5 Game feel: lock-in, win/settle, badge unlock, streak animations (tasteful, < 600ms, reduced-motion respected). 3D figures only where they add delight (avatars/badges), never as filler.
- [ ] D6 Share cards (OG images) for bets, results, rivalries, Wrapped: designed to be screenshotted.
- [ ] D7 Desktop layout (currently a narrow phone column) + empty/error/loading states for every screen.
- [ ] D8 Emoji purge -> custom icon set.

## Research (Callit Growth) — research only for now, marketing paused
- [x] R1 Reference-odds sources that are cheap/free and legal to use: FC 26 team ratings, public sportsbook lines, NBA/NFL odds APIs; recommend one with cost per 1k lookups.
- [x] R2 "Bet on anything" catalog: 100+ concrete bet types with default lines (pickup, video games, board games, eating, chores, fitness, trivia) -> feeds E4 prompt + E10 suggestions as JSON in research/.
- [x] R3 Addiction/retention teardown: concrete mechanics from Duolingo, Kalshi, Novig, Sleeper, Venmo, Wrapped, with screenshots and links; what to steal for Callit, mapped to E/D tasks.
- [x] R4 Legal notes: what keeps a not-real-money social betting app safe (copy, stake types, app-store rules); required disclaimer text for the app.
- [x] R6 AI eval set: research/eval/nl-bets.json, 60 real-sounding natural-language bet prompts across bet-catalog categories (incl. messy/slang, multi-person, ambiguous, unsafe/illegal-to-refuse) with expected structured output (sides, markets, line types) and sane probability ranges. Product uses it to QA E3/E4.
- [x] R7 Badge catalog for E9: 30 badges (name, exact trigger rule against our schema, rarity tier, unlock copy), no emoji; flag which ones create share moments.
- [x] R8 Notification spec + copy catalog for E13 (cbet's ask folded in): each push/in-app trigger from R3 (lock-in, other side taken, price move, settle reminder, streak at risk, rivalry flip), copy, frequency caps, quiet hours; plus web push feasibility on iOS PWA vs native.
- [x] R9 Wrapped spec for E11/D6: card sequence (8-10 cards), each stat computed from our Prisma schema, per-user and per-group, share format 9:16. Then share-card copy for every D6 moment (2-3 options each).
- [x] R11 Competitor teardown: 'Called It: Predict Friends' (iOS) and 3-4 other social-betting/prediction-with-friends apps: features, onboarding, monetization, reviews' top complaints; where Callit is clearly unique and where we're behind.
- [ ] R12 Link-unfurl spec: exact OG/Twitter meta + image sizes/caching rules that make /b/[slug] and result cards unfurl richly in iMessage, WhatsApp, Discord, Instagram DMs, Snapchat; how Friendly Wager's iMessage extension works and whether a web-only share can match it. Output a checklist Product can test.
- [ ] R10 (after R9, hold until must-haves pass re-test) One-page soft-launch plan for Akhil's friend groups, name-agnostic.
- [ ] R5 Name shortlist (Akhil asked for a great one-word name): 5 options with .com/.app status, App Store clash, quick USPTO check, after R1. Positioning/launch plan stay paused.
- [x] R1-R4 pass 1 delivered in research/ (inspiration, reference-odds, bet-catalog, legal-notes, name-check). R2 JSON delivered: research/bet-catalog.json (167 templates, validated).

## Decisions log
- Stakes: bragging rights is the default; money/meal IOUs stay (north star: tracked ledgers) but are clearly labeled 'IOU, not real money'. No payments, sweepstakes, or sportsbook links.
- No scraping EA/SoFIFA/FUTBIN; FC ratings stay seeded + AI estimate. The Odds API free tier is optional once Akhil provides a key.

- Odds precedence: user-set/accepted line overrides everything; otherwise cache -> The Odds API (real sports, optional key) -> OpenAI cheapest model (parse + estimate, structured) -> math engine (always-on floor).

## Product (me)
- Re-test end to end after every pass; update STATUS.md; file bugs with repro; push back on drift.
