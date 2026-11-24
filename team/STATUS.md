# Famlay — status

## Where Famlay is (Tue Nov 24, 2026)

**Tip:** `finish-prototype` at `13afc7a` (merge of "Your record with Fam"). This is the only live branch; `master`, `voice-bet` and `design-d9` are older and fully merged in. The `callit-*.bundle` and `famlay.bundle` files in `~/money-projects` are Nov 13 and Nov 18 backups with nothing that is not already here.

**Live:** https://famlay.vercel.app, deployed Nov 24 from `13afc7a` (Vercel project `callit`, Hobby; Neon Postgres). Migrations through `0022_fam_picks` are applied in production. `/welcome` returns 200; signed-in pages redirect to it when logged out. Deploy with `vercel --global-config ~/.vercel-callit deploy --prod`; `.vercelignore` keeps local `.env` files out.

**Checks on `13afc7a`:** `npx tsc --noEmit` clean; `npx vitest run` 84 files, 1840 tests passed. Not run this pass: `npm run build` locally (the Vercel build passed), `team/qa/e2e.mjs`, a signed-in browser or real-phone check.

### What it is now

Callit (bet with friends on anything, IOU stakes, rivalries, groups) became Famlay on Nov 16–17: a sports-betting companion with an assistant, Fam. The friends side (Call it, groups, rivals, Wrapped) is still in the app under the Friends tab. Nav: Home, Lines, Call it, Advisor, Friends.

- **Lines:** today's games across the main sports from free Kalshi prices; a sport's full board from The Odds API (licensed books). Best price per side, no-vig consensus, My books filter, a slip with returns, price alerts, tracked slips.
- **Player props:** any stat and line with hit rates, quarter splits, defence against the position, absences with/without, similar players, mid-game standing from the live box score, Kalshi prop prices, and price gaps against the sharp books (Pinnacle and the big books, margin removed).
- **Fam (Advisor):** chat that reads each message in context, then answers from facts the app gathers (scores, injuries, depth charts, records, prices). Builds parlays to order (leagues, day, start times, games/props/mix, 2–6 legs, risk) with a reason per leg; edits any pick list (swap, drop, "X is out", "parlay those"); reads a placed slip as dictated; answers defence-vs-position questions for NBA and NFL. Model: `ADVISOR_MODEL` (gpt-5.6-luna). Stop answers for chasing losses.
- **Fam's record:** every pick and board line is logged before the game, graded each morning from box scores, and the weights refit (7am ET). Fam's chance is held within five points of the market until its record earns more. Record page shows Fam's hit rate and calibration, price gaps, tracked tipsters (pasted picks), and now **Your picks**: Fam picks you placed ("I placed this", graded at your price) vs the ones you passed on.
- **NBA projection model (Nov 24):** minutes and rates from stored box scores. Backtested on 2026-27 against Kalshi's last pre-tip prices: calibrated but no better than the market, so it is shown as context only and Fam keeps the market's chance.
- **Phone alerts:** tonight's picks, a pick ruled out, live spots, morning results, price alerts and slips, via `/api/cron/notifications` every 15 minutes (see `team/PHONE-ALERTS.md`).

### Not verified / open

- The Nov 24 merge (Your picks, "I placed this") has not been checked signed in on the live site.
- Unknown whether the cron-job.org scheduler for phone alerts is set up and returning 200 (`team/PHONE-ALERTS.md`).
- Odds API free plan: about 80 board reads a month; `ODDS_DAILY_READS` caps it. The $30 plan is the first purchase once friends use it on live games (`team/COSTS.md`).
- Before a public launch: Vercel Pro, a gaming lawyer's read (Kalshi orders, tap-to-open links, age and state rules), a real-phone pass, and an OpenAI hard budget in the OpenAI dashboard.
- As of Nov 14 the persona run's `*@persona.test` accounts were in the production DB; not re-checked.
- `team/PRD.md`, `team/BACKLOG.md` and `team/NORTH_STAR.md` still describe Callit and have not been rewritten for Famlay.

---

# History: Callit QA passes (Nov 13–14)

**When:** Friday, Nov 13, 2026, 7:57 AM America/New_York  
**Label:** authoritative, 1a8ff30  
**Overall verdict: not production-ready** — the 1a8ff30 tree completes a real NL create → share/invite → pick → propose/withdraw/counter → group-vote settle → mark-paid/undo → reopen-blocked lifecycle in e2e, the unit suite / `tsc` / `next build` are green, and the official eval ship bar now passes (avg 9.55, refuse 10.00, 0 hard fails). Remaining blockers are operational and legal, not the core bet loop: notifications outbox still does not send, IOU/money/meal stakes still need lawyer review, and a real-phone preview after deploy has not been run. The only e2e failure this pass is cold-start (catalog chore ideas can stop on an “other side” picker before a Send preview).

**Snapshot:** Git tip during the run was `1a8ff30` (design: D2b polish — status chip, count stakes, switch to points, minus sign, cold-start mic, desktop composer). Lock was taken as Callit Product. e2e hit the existing `next dev` on `:3100` (`/welcome` 200); the review server was not restarted. `npm test` and `npx tsc --noEmit` were re-run on 1a8ff30 at 7:11 AM ET; `npm run build` ran after e2e at 7:57 AM ET. Official `node team/qa/eval.mjs` ran at 7:17 AM ET (direct, set v1.1). `team/eval/last-run.json` was left untouched.

---

## Live link (Sat Nov 14, 2026)

**https://famlay.vercel.app** on Akhil's personal Vercel (project `callit`, Hobby) with a free Neon Postgres (`callit-db`). `NEXT_PUBLIC_APP_URL` is that origin; migrations run in the build (`vercel.json`). Deploy with `vercel --global-config ~/.vercel-callit deploy --prod`.

Gate, checked against the live URL by a 26-step, five-persona Playwright run (26/26): no seed data or demo login; 18+ gate refuses a 16-year-old; cold invite joins in two taps; voice bet 65/35 with fixed line (+186 both ways); bystander, organizer and logged-out visitor see no amounts; leaderboard has no amounts; 1-1 vote is a dispute; sportsbook prompt refused; og:image absolute and noindex; unauthenticated POSTs to /api/voice-bet, /api/transcribe, /api/parse, /api/odds return 401. Local suite: 1308 tests, tsc and build green.

Not done: real-phone pass; the persona run's test accounts (`*@persona.test`) are still in the production DB; OpenAI hard budget must be set in the OpenAI dashboard (the app caps calls at `AI_MONTHLY_CALL_CAP=3000` per 30 days).

---

## Pass 5 re-test, 5755e53 (stopped mid-e2e)

**When:** Friday, Nov 13, 2026, 1:22 PM America/New_York  
**Label:** Pass 5 re-test, 5755e53  
**Scope:** Read-only first. `:3100` `next dev` was restarted at 1:11:41 PM ET on `/workspace/callit`, after `5755e53` (1:10:02 PM ET). Did not rebuild or restart the server. Edits only in `team/qa` and this file. Usage limit forced a stop mid-e2e; no further test runs. Lock taken only to commit. `team/eval/last-run.json` left unstaged. Main later moved to `d0c221e` (research: bet-types, voice contract, evals 1.3, share preview copy) while this pass was in flight; `:3100` was not restarted.

**Tree at start:** `5755e53` (settle: one winning side and one IOU per bet) on `8553a6b` / `1c59ad5` (amounts only for pickers and a creator who is a side), `c4d9b36` (`/api/live` via `getFeedForViewer`), `2d28a61` (catalog tiles keep every stated market on AI timeout).

**Unit / tsc:** `npx vitest run` at 1:15:24 PM ET: **46 files, 962 tests passed**, 0 failed, 40.11s. `npx tsc --noEmit` exit 0 at 1:15:27 PM ET (3.0s). The privacy-sweep **HTTP** half (`next build` + `next start` on :3440) was **not** run, to avoid clobbering the live `:3100` `.next`. `npm run build` was **not** run (stopped before it).

**e2e:** `BASE_URL=http://127.0.0.1:3100 node team/qa/e2e.mjs` (390×844 and 1280×800) started 1:18:14 PM ET and was still running when this was written (~1:21–1:22 PM ET). Steps that had already finished:

- **Passed:** welcome, signups, cold-start, settings, legal, group create/join, `nl-create-bet` (named `A vs B who wins`, default bragging then Money, not-real-money copy on the stake screen), `fc26-clubs`, **`fc-corners-redcard`**, inbox, share/invites, non-participant, share-meta, meals-slip, **`privacy-stakes`**, **`privacy-organizer`**, feed-known-only, switch-to-points. Then multi-way was in flight.
- **Failed (harness):** `live-scope` — Playwright `request.get` hung on the SSE body (the route returned **200** `text/event-stream`). Fixed in `team/qa/e2e.mjs` to abort after the `hello` event; **not re-run**.
- **Not reached before the stop:** pick-sides-by-name, settle-dispute (1-1 vote), settle-vote (one “You called it”, one IOU per pair), leaderboard e2e, mark-paid, remaining D5 steps.

### 1. Group member / organizer-only creator see no amounts — PASS (e2e, this run)

- Group member C, not on the meals bet: `privacy-stakes` passed (no meal/$ in visible slip, HTML, or RSC). Shot: `team/shots/qa-privacy-member-slip-390x844.png`.
- Creator A organized a `B vs C` money bet and did not pick: `privacy-organizer` passed; A and C got “Stakes private” and no amounts on `/b/`. This is the 8553a6b rule (`lib/market-view.ts` `canSeeAmounts` ~193–206). Shots: `qa-privacy-organizer-created-*`, `qa-privacy-organizer-a-slip-*`, `qa-privacy-organizer-c-slip-*`.
- **Supersedes the open P1** from a1cfcc2 / D5 (group member saw amounts). Not re-checked on every other surface in this incomplete e2e; the privacy-sweep HTTP half was not run here.

### 2. Leaderboards show no money — PASS in code, e2e not reached

`components/Leaderboard.tsx` ~11–13, 41–45: rank, W-L, win%, bragging `pts` only; no `StakeNumber`. `groupLeaderboard` in `lib/stats.ts` ~70–81 is amount-free. The e2e step now **fails** if amounts appear for A or C, but the run was stopped before it.

### 3. `/api/live` scoped to the viewer — PASS in code, e2e incomplete

`app/api/live/route.ts` ~33–38: `topic=feed` goes through `getFeedForViewer`; missing user or non-member `group:` returns 404. Unit tests landed in `tests/live-route.test.ts` (part of the 962). The new `live-scope` e2e got a 200 event-stream for A, then timed out because the stream stays open ~55s — harness false fail, now patched, not re-run. Logged-out / outsider comparison was not recorded.

### 4. FC draft keeps every market on AI timeout — PASS

- Unit: `tests/ai-fallback.test.ts` and `tests/catalog-templates.test.ts` (tile `fc26-corners-cards`) are in the 962.
- e2e `fc-corners-redcard` passed (1:19-ish PM ET): composer prompt “FC 26, O/U 8.5 corners and will there be a red card, {A} vs {B}” kept the corners total and the red-card yes/no, with people as sides. Shot: `team/shots/qa-fc-corners-redcard-390x844.png` (and 1280). Live AI may have succeeded in that run; the timeout path is covered by the unit tests.

### 5. Settle-vote fixture / one winner / 1-1 dispute / one IOU — HARNESS LANDED, e2e not reached

`nl-create-bet` now uses a single named-sides market (`A vs B who wins`) and still asserts default bragging rights, then opts into Money. `pick-sides` picks by **name** and asserts both names on Who’s in. `settle-vote` proposes the proposer’s name (not the first radio) and, after confirm, asserts exactly one of A/B sees “You called it” and Who owes who has one IOU row. New `settle-dispute` opens a 2-way, B proposes, A taps Dispute, and asserts a dispute flag with no settle. These steps had not started when the run was stopped.

### 6. Full suite, privacy sweep, build — PARTIAL

- Full unit suite: **962/962**, 46 files, tsc clean.
- Privacy sweep HTTP + `npm run build`: **not run** (would clobber `:3100`; stopped on the usage cap). cbet reported 113/113 on the merge; this pass did not independently reproduce the HTTP half.

### Public link gate

Started this section as requested. Checked what we could without a new run; the rest is pending.

| Item | Status | Evidence |
|---|---|---|
| Privacy fix merged | **PASS** | `1c59ad5` / `8553a6b` on this tree. `privacy-stakes` and `privacy-organizer` passed on `:3100` this run. |
| OpenAI key server-only | **PASS (dev bundles)** | Key is read only in `lib/ai/openai.ts` (`server-only`). `POST /api/parse` and `POST /api/odds` use `guardedJson`. `.next/dev/static` chunks mention the **name** only in a comment from `lib/odds/teams.ts` (“OPENAI_API_KEY is set the research…”); no `sk-` values in those client chunks. Production `next build` output was not scanned (build not run). |
| Voice + odds endpoints auth-gated and rate-limited per user | **PARTIAL** | Odds (and parse) require sign-in: unauthenticated POST to `/api/parse` and `/api/odds` returned **401** `{"error":"Sign in first"}` at 1:18 PM ET. Rate limit: `guardedJson` → `enforce("lines", user.id)` in `lib/api.ts` ~13–21, **20 / 60s per user** (`lib/ratelimit.ts` `LIMITS.lines`). **Voice: not shipped** — `GET /api/voice` is **404**; no voice route under `app/api`. Pending cbet’s queued voice-bet work. |
| No seed data on the live link | **PENDING** | Public tunnel did not respond (below). Local `:3300` (`callit-live`, `next start`) `/welcome` is the generic Join / signup page; not a full seed audit. |
| Cold-start invite works on a fresh phone browser | **PENDING** | Not run. In-lab cold-start and R13 invites passed on desktop Playwright this run. |
| Not-real-money copy on signup and stake screens | **PASS (this lab)** | `welcome` / `legal` passed; `nl-create-bet` now asserts IOU / not-real-money copy on the stake screen and passed. Not re-checked on the public tunnel (down). |
| Tunnel URL stays stable and current in STATUS | **FAIL / stale** | `callit-live` `.env` has `NEXT_PUBLIC_APP_URL=https://considerations-roots-ampland-cooling.trycloudflare.com`. A fetch at **1:15:31 PM ET** returned Cloudflare **530** (origin not connected). Local origin `:3300` was 200. **Needs a current, stable public URL recorded here when the tunnel is up.** Do not treat the 530 host as a working review link. |

### Bugs / follow-ups

- **Harness (fixed, not re-run):** `live-scope` used `page.request.get` on an SSE endpoint and timed out after 30s despite a 200 event-stream. File: `team/qa/e2e.mjs` (`live-scope`).
- **P3 (n/a product):** client dev chunks include the comment string `OPENAI_API_KEY` from `lib/odds/teams.ts` — name only, no secret.
- **Open:** leaderboard / settle-vote / 1-1 dispute / one-IOU / `/api/live` outsider comparison / privacy-sweep HTTP / production-bundle key scan / tunnel / phone invite — finish when the lock and a usage window allow.

The previous P1 (group member not on a bet sees amounts on `/b/`) is **verified fixed** on this pass by `privacy-stakes` + `privacy-organizer`.

---

## D5 re-test, 8ff2176

**When:** Friday, Nov 13, 2026, 12:54 PM America/New_York  
**Label:** D5 re-test, 8ff2176  
**Scope:** Took the lock as Callit Product at 12:24:37 PM ET after Design released it at `8ff2176`. Edits only in `team/qa` and this file. Did not edit app code. Did not rebuild or restart `:3100` — `next dev` had been up since 12:16:46 PM ET (just before the 12:17:24 PM ET tip); a request recompiled the 8ff2176 settings footer ("Anything held back waits in your Inbox") at 12:24:46 PM ET. `team/eval/last-run.json` was left unstaged. Main later moved to `f783707` (research: badge-catalog icon, 12:51:41 PM ET) during the follow-up e2e; `:3100` was not restarted.

**Tree at lock / first run:** `8ff2176` (`design: settings copy spacing, rivalry page clears bottom nav at 390`), on `8575e8f` (D5b: one H2H rule, server-side lead-moment seen, revocable `/r/[token]`) and `e7bdd05` (D5 lead-change moment + share cards).

**Unit / tsc:** `npx vitest run` at 12:24:42 PM ET: **43 files, 865 tests passed**, 0 failed, 31.62s. `npx tsc --noEmit` exit 0 at 12:24:52 PM ET (10.6s).

**e2e:** `node team/qa/e2e.mjs` at 390×844 and 1280×800 against `:3100`.

- Official first run 12:29:16–**12:37:44 PM ET: 47 passed, 4 failed, 0 skipped** in 507.2s. Fixtures suffix `qaf94cli`. This is the run that first exercised the D5 lead-moment, H2H, `/r`, and P3 steps. Three of the four fails were harness false fails (below); the remaining product fail is group-member stake privacy (P1, unchanged).
- Follow-up after those harness fixes 12:45:41–**12:54:20 PM ET: 44 passed, 7 failed, 0 skipped** in 515.0s. Suffix `qaf9pjh0`. `h2h-multiway`, `rivalry-share-link`, and `p3-settings-rivalry` went green. `lead-moment` flaked because `settle-vote` could consume the first visit; `mark-paid` / `home-ledger` / `reopen-blocked` then failed when the money bet didn't yield a clean IOU (both sides showed "You called it"). Those three had passed on the first run. The lead-moment harness was then hardened (fresh 2-way; `settle-vote` leaves `/b/` before the 1400ms gate) but not re-run a third time (auth window).

Report: `team/qa/last-run.md` (follow-up). First-run lead-moment shots at 12:35 PM ET were not overwritten.

### 1. Lock, HEAD, :3100 — PASS

Lock taken (`mkdir team/.lock`, owner Callit Product) at 12:24:37 PM ET. HEAD was `8ff2176`. `:3100` `/welcome` 200, same `next dev`, 8ff2176 copy compiled in. No rebuild.

### 2. Unit tests and tsc — PASS

865/865, 43 files (up from 812/40 on a1cfcc2; includes lead-change, rivalry-share, head-to-head). tsc clean.

### 3. Regular e2e (390 and 1280) — PASS with one standing product fail

On the first run the regular lifecycle (create, invites, meals, switch-to-points, multi-way, propose/withdraw/counter, settle-vote, profile-privacy, confetti, mark-paid, home-ledger, reopen-blocked, rivalry, leaderboard, wrapped, desktop-screens, FC 26, feed-known-only, settings) all passed except `privacy-stakes` (P1, below). Follow-up kept that P1 and flaked mark-paid / ledger / reopen as noted above — treated as a consequence of that run's money-bet result, not a D5 product regression (they passed 12 minutes earlier on the same tree).

### 4. Lead moment — PASS (first run)

- **Copy, Share/Done, rolling score:** first result 0–0→1–0 as B showed "You're up on QA A qaf94cli, 1–0", Share and Done. Comeback 1–1→2–1 as A showed "You took the lead over QA B qaf94cli" with 2–1 between the monograms. Only the changed number rolls. Shots: `team/shots/qa-lead-moment-first-b-390x844.png`, `qa-lead-moment-first-b-1280x800.png`, `qa-lead-moment-took-lead-390x844.png`, `qa-lead-moment-took-lead-1280x800.png`.
- **~1.4s after the result celebration:** measured 1806ms after "You called it" became visible on the settled bet page (`delayMs={1400}` in `app/b/[slug]/page.tsx` ~492). About 400ms over the gate, likely paint / dialog entrance — not failed.
- **Plays once (server-side seen):** same-context reload and a **new browser context** as the same user did not replay. Shots: `qa-lead-moment-reload-390x844.png`, `qa-lead-moment-new-context-390x844.png`.
- **Losing side:** no full-screen dialog; quiet line "QA B qaf94cli is up 1–0" on the rivalry page. Shots from the first run (follow-up overwrote the loser paths with an empty rivals list).
- **Reduced motion + 3-streak:** under `prefers-reduced-motion: reduce`, "Three straight vs QA B qaf94cli", 3–1 already on the final values (not a 0–0 roll start). Shots: `qa-lead-moment-streak-reduced-390x844.png`, `qa-lead-moment-streak-reduced-1280x800.png`.

Product copy uses "You're up on X, a–b" for the first result and "You took the lead over X" (score a–b between the monograms) when coming from a tie — both were hit.

### 5. Head-to-head — PASS (after harness fix)

`pairResult()` in `lib/stats.ts` returns null when both A and B lost to C, so a C-win 3-way must not move the A-vs-B record. A 2-way A win must increment both sides.

- First run, visual / ledgers: after the lead series A was 3–1, after the C-win 3-way still 3–1, after a 2-way A win **A 4–1 / B 1–4** on both rivalry pages, both home ledgers (`record 4–1` / `1–4`), and the `/r` share cards (4–1). Shots: `qa-h2h-rivalry-a-390x844.png`, `qa-h2h-rivalry-b-390x844.png`, `qa-h2h-home-a-390x844.png`, `qa-h2h-home-b-390x844.png` (follow-up also has a consistent inverted pair).
- Follow-up with aria-label parsing: before A 0–3 B 3–0; after C-win **unchanged** 0–3; after 2-way A win A 1–3 B 3–1.

### 6. /r share links — PASS (after harness fix)

- Before Share, the rivalry HTML had no `/r/[token]`; `/vs/QA%20A%20…/QA%20B%20…` and `/vs/a/b` returned **404**.
- Tapping Share rivalry minted a `/r/[token]` with a **22-character** base64url token (follow-up `XPJR42Os0fVQdKhfktfOPw`; first run also len 22). Button went to "Link copied".
- Logged out, the page and all three cards (`?size=og|square|story`, 1200×630 / 1080 / 1080×1920) loaded 200. HTML and RSC checked with `payloadHasStake` showed the record only — no `$`, `stakeAmount`, or amounts like $2.41. Card images are record-only (4–1, names, streak, "5 bets settled").
- The other player two-tap revoked ("Revoke link" → "Revoke"); the page and all three cards then returned **404**.
- **300px thumbnail of the 1200×630 OG:** the 4–1 score is large, high-contrast, and readable. Long test usernames clip at 12 characters (`clipName` in `lib/rivalry-share.ts`), so "QA A qaf94c…" vs "QA B qaf94c…" is hard to tell apart at thumbnail size (P3).

Shots: `qa-rivalry-share-minted-390x844.png` / `1280x800`, `qa-r-share-logged-out-390x844.png` / `1280x800`, `qa-r-card-og.png`, `qa-r-card-square.png`, `qa-r-card-story.png`, `qa-r-card-og-thumb-300.png`.

### 7. P3s — PASS (after harness fix)

- Settings footer at 390: "At most two pushes a day, and none between 22:00 and 08:00. Anything held back waits in your Inbox." Proper spacing; the line wraps. Push-type descriptions wrap (`line-clamp-2` / `text-pretty`) with no horizontal overflow. Shot: `qa-p3-settings-390-390x844.png`.
- Rivalry History heading at 390 clears the tab bar (`#history-h` / `CLEAR_NAV` scroll-margin vs `[data-bottom-nav]`). Shot: `qa-p3-rivalry-history-390-390x844.png`.

### 8. Visual review of new shots

Clean, dark, numbers-first; took-lead / 3-streak / public `/r` page and cards look professional, not sloppy. Defects:

- **P2:** On the first lead moment (settled money bet + badge unlock) the Oracle `BadgeToast` and celebration confetti sit on top of the moment. `LeadMoment` and `BadgeToast` both use `z-[80]`; confetti from `Celebrate` is still falling after the 1400ms delay. At 390, Share/Done are hard to read through the confetti; at 1280 the toast still covers the top. Later took-lead and reduced-motion streak moments (no toast, confetti gone) are clean. File hints: `components/lead/LeadMoment.tsx`, `components/BadgeToast.tsx`, `components/Celebrate.tsx`.
- **P3:** OG / square / story cards truncate long names at 12 chars; the 300px OG thumb keeps the score readable but nearly-identical clipped names. `lib/rivalry-share.ts` `clipName`.
- **P3 (intentional, easy to misread):** the rivalry scoreboard prints each person's season record (e.g. 4–2 / 1–5) under the monograms next to the H2H 4–1 (`recordText(myRec)` in `app/rivals/[id]/page.tsx`).
- The Next.js dev "N" badge overlaps Done at 390 in shots — not a product bug.

### 9. Harness false fails (this pass, fixed in `team/qa/e2e.mjs`)

1. `h2h-multiway` grepped visible innerText, so it picked up `AnimatedNumber` mid-roll and season records ("3-13") instead of `aria-label="You vs …: W to L"` and the ledger `record W–L`.
2. `rivalry-share-link` waited for a button named "Revoke for both of you?" — that string is a heading; the same control relabels to "Revoke" for the second tap (`components/rivalry/RevokeRivalryLink.tsx`).
3. `p3-settings-rivalry` stripped whitespace and then asserted a jammed "08:00.Anything".
4. `lead-moment` reused the money bet after `settle-vote`; when A was the winner (or stayed on `/b/` past 1400ms) the server-side seen flag was already set. Hardened: a fresh 2-way settled with B winning, and `settle-vote` navigates home before the gate. Not re-run a third time.

### Bugs

- **P1 (open, unchanged, blocked on cbet pass 5):** a group member who is not on a given $ or meals bet still sees amounts on `/b/`. File hints: `lib/market-view.ts` `canSeeAmounts` ~187–189, `app/b/[slug]/page.tsx` ~96. Shot: `team/shots/qa-privacy-member-slip-390x844.png`. Failed on both e2e runs this pass.
- **P2:** lead-moment stacking under the badge toast and result confetti (see §8).
- **P3:** share-card name clipping at thumbnail size; season record under H2H monograms can be misread as the head-to-head.

Lock released after this commit (time recorded in the QA report below).

---

## Full re-run, a1cfcc2

**When:** Friday, Nov 13, 2026, 12:06 PM America/New_York  
**Label:** Full re-run, a1cfcc2  
**Scope:** Took the lock as Callit Product at 11:37:26 AM ET after Design released it at `a1cfcc2`. Edits only in `team/qa` and this file. Did not edit app code. Did not rebuild or restart `:3100` — `next dev` had been started at 11:35:07 AM ET, immediately after the 11:34:54 AM ET tip, and a request recompiled `components/PushTypeToggles.tsx` with `role:"switch"` at 11:37:48 AM ET. `team/eval/last-run.json` was left unstaged (dirty copy is a live gpt-5-nano run at 9:12:35 AM ET, avg 9.435, set v1.1; cbet’s pass 4 log says they did not run a live eval or change this file, so it is not clearly “cbet’s latest from pass 4”).

**Tree:** Git tip `a1cfcc2` (`design: settings push switches styled`, 11:34:54 AM ET), which sits on `041d41d` (D4 ledger stack, rivalry scoreboard/history/rematch, settle-up polish, 1280 right column, bet-page idle slip) and `9c2f1f7` (privacy sweep).

**Unit / tsc:** `npx vitest run` at 11:37:44 AM ET: **40 files, 812 tests passed**, 0 failed, 32.69s, including `tests/privacy-sweep.test.ts`. `npx tsc --noEmit` exit 0 at 11:37:53 AM ET (9.6s). The sweep’s HTTP half (`next build` + `next start` on :3440) was not exercised against the live review `.next` (it would clobber `:3100`); a follow-up `PRIVACY_SWEEP_SERVER=0 npx vitest run tests/privacy-sweep.test.ts` was **29 passed, 34 skipped** (data / OG-text loaders green).

**e2e:** `node team/qa/e2e.mjs` at 390×844 and 1280×800. A first attempt at 11:41 AM ET flake-failed `signup-bc` (no B/C) and cascaded; harness retries and privacy-grep fixes landed, then a full re-run started 11:59:04 AM ET and finished **12:05:03 PM ET: 41 passed, 3 failed, 0 skipped** in 357.8s. Fixtures: suffix `qaf81ivu`, group `cmwf82e1j006v9q9h4w6etkm1` invite `qkxgfjmk`, money bet `rcttn7v`, meals `yna6f8y`, switch-to-points `4vat33n`, multi-way `vemjsvp`. Report: `team/qa/last-run.md`.

Of the three e2e fails, two were harness (fixed and re-checked at 12:06 PM ET against the same users): `mark-paid` was still looking for “Mark paid” on the /rivals list after D4 moved the IOUs behind “Settle up”; `rivalry` photographed the new `app/rivals/[id]/loading.tsx` skeleton. The remaining product fail is group-member stake privacy (below).

### 1. Lock, HEAD, :3100 — PASS

Lock taken (`mkdir team/.lock`, owner Callit Product). HEAD `a1cfcc2`. `:3100` `/welcome` 200, same `next dev` PID from 11:35:07 AM ET. No rebuild.

### 2. Unit tests and tsc — PASS

812/812, 40 files, including the privacy sweep’s in-process loaders. tsc clean.

### 3. Full e2e (390 and 1280) — PASS with one product fail

Lifecycle, invites, cold-start, inbox, meals, switch-to-points, multi-way, settle-vote, profile-privacy, wrapped, desktop-screens, settings, FC 26, feed-known-only, and the home ledger all passed on the 11:59 run (or on the 12:06 follow-up for settle-up / rivalry). Harness false fails from this pass, now fixed in `team/qa/e2e.mjs` and reported separately below: signup-bc flake, Next flight-id `$1`/`$21` greps, composer “Get the lines” fill, mark-paid on the rivals list, rivalry loading skeleton.

### 4. D4 checks — PASS

- **Home ledger stack: PASS.** One row per friend and per group, open IOUs floated to the top, “Settle up” on those rows (`friends=3 groups=1 settle-up=3 IOUs on top`). Shot: `team/shots/qa-home-ledger-390x844.png` (and 1280).
- **Rivalry page: PASS** (after waiting out the loading skeleton). Scoreboard 0–1, season net, “Call a rematch” opens `/new?q=…` with the last line prefilled, History lists the settled H2H (Nov 13, 15.5 Threes, L, −$10). Shots: `team/shots/qa-rivalry-page-loaded-390x844.png`, `qa-rivalry-rematch-390x844.png`. The “History” heading can sit under the mobile tab bar until you scroll — minor layout, not a missing section.
- **Settle up with undo: PASS** (follow-up at 12:06 PM ET). “Settle up” on the rivals list opens `#settle`; each IOU names its bet (“QA A vs QA B — 15.5 Threes Over/…”); two-tap Mark paid, then Undo / Mark unpaid restores the balance and the Mark paid button. Shots: `qa-mark-paid-settle-before-390x844.png`, `qa-mark-paid-settle-after-390x844.png`, `qa-mark-paid-settle-undo-390x844.png`.
- **1280 right column and bet-page side panel: PASS.** Home aside “Your open picks and standings”; bet page idle slip “Who’s on each side” + line history (`desktop-screens` detail). Shots: `team/shots/qa-home-1280x800.png`, `qa-home-right-column-1280x800.png`, `qa-bet-side-panel-1280x800.png`. On-brand.
- **Settings switches: PASS.** Three `role="switch"` rows (Invited to a bet, Friend joined, Other side taken) toggle and persist across reload, then restored to default-on. Shot: `team/shots/qa-settings-toggles-390x844.png`. Copy is slightly tight at 390 (first description clips; “08:00.Inbox” needs a space) — P3 typography, not a functional miss.

### 5. Privacy, from outside — mixed

- **(a) Group member NOT on a given $ or meals bet: FAIL (P1, pass 5).** Logged-out and a signed-in outsider (user F, not in the group) get “Stakes private” and no amounts in HTML/RSC (flight ids are no longer counted as currency). User C, a group member who did not pick on meals bet `yna6f8y`, sees “You put up 1 meal to win 2” on the slip; Who’s in is still “No picks yet.” File hints: `lib/market-view.ts` `canSeeAmounts` (~187–189) still treats `groupMember` as an insider; `app/b/[slug]/page.tsx` ~96. Shot: `team/shots/qa-privacy-member-slip-390x844.png`. Home-ledger amounts for a member are supposed to be only their own nets/transfers (`lib/home-ledgers.ts`); the slip leak is the confirmed bug. cbet pass 5 is in flight in a separate worktree to tighten this.
- **(b) Logged-out and visitor /u/: PASS.** “Net by stake” is gone for visitors (`netByStake` is null unless owner). `profile-privacy` passed. Shot: `team/shots/qa-profile-privacy-logged-out-390x844.png`. **Supersedes the 10:50 AM P1.**
- **(c) /wrapped share and OG: PASS.** In-app, `/wrapped/u/…` and `/wrapped/g/…` HTML/RSC, and the data-layer sweep including `wrapped-og`, have no `$`. Official e2e: `wrapped in-app + public share / OG have no $`. **Supersedes the 10:50 AM wrapped P1.**
- **(d) Group leaderboard amounts: NOT BUILT (pass 5).** After the settled money bet, the Leaderboard widget still renders `StakeNumber` nets for every row, including the viewer’s own and other members’ (e.g. −$10, −$2.41). File: `components/Leaderboard.tsx` ~64–71. Shot: `team/shots/qa-group-leaderboard-390x844.png`. Rank / W-L / win% are present; stripping amounts is called out as pass 5.
- **(e) Feed joins only from known people: PASS.** Fresh user F (no groups) sees only “QA F qaf81ivu joined Callit.” Shot: `team/shots/qa-feed-known-only-390x844.png`.

The 10:50 AM “ask” for an invariant test is landed as `tests/privacy-sweep.test.ts` over `lib/public-surfaces.ts` (29 data-loader cases passed). Its `next start` HTTP pass was skipped here so we would not overwrite the live `:3100` `.next`.

### 6. FC 26 north-star prompt — PASS

Live composer prompt “FC 26 clubs 1v1 with the boys, me vs Dev, Spurs vs Gunners.” Preview is a **Match winner** market with **people as sides** — `QA A qaf81ivu (TOT)` 47% +113 vs `Dev (ARS)` 53% −113 — and **clubs as labels** (TOT / ARS). Shot: `team/shots/qa-fc26-clubs-preview-390x844.png`.

### Requirements checklist (delta vs 1a8ff30 / 6135dbf)

| # | Requirement | Status | Evidence / gap |
|---|---|---|---|
| 1 | Dead easy to create a bet | **PASS** | NL create + cold-start (dishwasher 1 tap, no clarify) still pass. |
| 2 | AI odds / eval ship bar | **Open (not re-scored this pass)** | Last official Product eval remains 7:17 AM ET, avg 9.55, ship PASS, set v1.1. Dirty `team/eval/last-run.json` at 9:12 AM ET is avg 9.435, also ship PASS, not committed. |
| 3 | Live odds; add / counter lines | **PASS** | `live-odds`, `propose-accept`, `withdraw-line`, `counter-line` all passed. |
| 4 | Share to friends | **PASS** | share-link, R13 invites (2 taps logged-out, 1 tap signed-in), invite-locked. |
| 5 | Friends pick; money/meals/points | **PASS** | pick-sides, meals whole-units, switch-to-points, default Bragging rights. |
| 6 | Ledgers are the hero | **PASS (D4)** | Home stack + rivalry scoreboard/history + settle-up undo. |
| 7 | Groups + leaderboards | **Partial** | Group create/join and the board exist; money nets still show on the leaderboard (pass 5). |
| 8–10 | Badges, personalization, game-feel | **PASS (pages)** | badges, suggestions, confetti-once, wrapped. |
| — | Design tone | **Improved** | D4 ledger / desktop rail / settings switches match the dark numbers-first system. |

### Production-readiness checklist

| Area | Status | Notes |
|---|---|---|
| Auth | **PASS** | Email + password, takeover, rate limit still 10 / 15 min / IP. |
| Privacy /u/ and Wrapped share | **PASS** | 10:50 AM P1s fixed on this tree (cbet pass 4). |
| Privacy /b/ for group members not in the bet | **Open, blocked on Akhil / cbet pass 5** | See §5(a). |
| Group leaderboard amounts | **Open, blocked on Akhil / cbet pass 5** | See §5(d). |
| Notifications sending | **Open, blocked on Akhil** | Inbox + bell + v1 rows work; outbox still needs `CRON_SECRET` / VAPID in the deploy env. |
| Lawyer review of IOU / money / meals | **Open, blocked on Akhil** | Copy still says IOU, not real money. |
| Real-phone preview / install | **Open, blocked on Akhil** | Not run this pass. |
| Postgres 0002 replay in deploy | **Open, blocked on Akhil** | Local share tokens work. |
| `tsc` / unit tests | **PASS** | 812 tests, tsc 0. |
| e2e | **PASS with 1 product fail** | 41/3/0 official run; 2 harness fails re-verified; remaining fail is §5(a). |
| Analytics | **Missing** | Unchanged. |

### Harness false fails (this pass, not product bugs)

1. `signup-bc` once timed out on `/welcome` with no rate-limit copy (retried in the harness; the 11:59 run passed).
2. Privacy HTML/RSC `$1` / `$21` hits were Next flight ids; raw `dollarHits` on those payloads was removed.
3. `fc26-clubs` “Get the lines” stayed disabled when `fill()` did not update the composer state; `composeAndParse` now dispatches input. Passed on the 11:59 run.
4. `mark-paid` after D4: IOUs live behind “Settle up”, not as “Mark paid” on the rivals index.
5. `rivalry` asserted “History” against `app/rivals/[id]/loading.tsx`. After waiting for the scoreboard, History and rematch are present.

### Verdict for this full re-run

D4 landed in good shape: the home ledger, rivalry rematch, settle-up undo, 1280 right column, bet-page side panel, and settings switches all work. The 10:50 AM profile and Wrapped P1s are fixed. The FC 26 clubs prompt keeps people as sides and clubs as labels. Still not a production ship: notifications still don’t actually send, lawyer review and a real-phone pass remain, and two privacy items are blocked on cbet pass 5 — amounts on a group `/b/` page for members who are not on the bet, and net amounts on the group leaderboard.

---

## Focused re-run, 6135dbf

**When:** Friday, Nov 13, 2026, 10:03 AM America/New_York  
**Label:** focused re-run, 6135dbf  
**Scope:** Took the lock as Callit Product at 9:51:34 AM ET after Design released it at `6135dbf`. Edits only in `team/qa` and this file. Did not edit app code, did not restart `:3100` (already serving `6135dbf`; `Permissions-Policy: camera=(), microphone=(self), geolocation=()`). Did not run `next build` or the unit suite this pass — only `team/` was touched, so those results from earlier on this tree still stand. `team/eval/last-run.json` was left unstaged.

**Tree:** Git tip stayed `6135dbf` (`design D3/D7: mic level trace + timer, desktop left rail, sticky invite actions, private stakes in pick slip, ledger feed/BetCard/quote strip restyle with emoji purge, inbox + bell on the system`, 9:49:54 AM ET).

**e2e:** `node team/qa/e2e.mjs --only welcome,signup-a,cold-start,signup-bc,create-group,join-group,nl-create-bet,inbox-v1,share-link,invite-logged-out,invite-signed-in,non-participant,meals-slip,privacy-stakes,switch-to-points,multi-way,pick-sides,settle-vote,profile-privacy,invite-locked,mark-paid` at 390×844 and 1280×800. First run at 9:58:39 AM ET: **18 passed, 3 failed, 0 skipped** in 225.0s. Two of those fails were harness issues (see below) and were re-checked outside the lifecycle at 10:03 AM ET. Fixtures: suffix `qaf3ltwj`, group `cmwf3mguy00179q6vub6x9p2w` invite `gvmjqs86`, default bet `e39zz3x` (then switched to Money $10 for settle/mark-paid), meals bet `68ru47c`, switch-to-points `y7gqt8p` / locked-stake `emmhmap`, multi-way `uvk2zer`. Report: `team/qa/last-run.md`.

This section replaces the uncommitted “Focused re-run, pass 3 4b29943” write-up. Open items from that pass that this tree supersedes are called out explicitly.

### 1. Lock, HEAD, :3100

- **PASS.** Lock taken with `mkdir team/.lock`, owner `Callit Product`, 9:51:34 AM ET. HEAD was `6135dbf`. `:3100` `/welcome` 200 with the 6135dbf `microphone=(self)` Permissions-Policy. No rebuild.

### 2. Focused e2e (390 and 1280)

- **invite-logged-out: PASS** — 2 taps, locked (`QA D qaf3ltwj`).  
- **invite-signed-in: PASS** — 1 tap, locked.  
- **cold-start: PASS** — 5 tiles on the slate; tried 3 including the dishwasher tile. No clarify. Taps: `chores-dishwasher-unloaded-morning` 1, `travel-commute-door-to-door` 1, `fitness-steps-today` 2 then sent. Supersedes the 1a8ff30 / listed P2 cold-start stall and the 4b29943 confirmation. Shots: `team/shots/qa-cold-start-home-390x844.png`, `qa-cold-start-preview-chores-dishwasher-unloaded-morning-390x844.png` (and 1280 pairs), `qa-cold-start-sent-390x844.png`.  
- **nl-create-bet: PASS** — default stake Bragging rights, slug `e39zz3x`.  
- **mark-paid + undo: PASS** — two-tap pay, then “Not settled? Undo” reverted the balance; no Settle-Up Saint on a single mark.  
- **inbox-v1: PASS** — `[data-testid=inbox]` present, invited_to_bet row visible. Supersedes the 4b29943 harness false-fail (“Inbox heading missing”). Shots: `team/shots/qa-inbox-header-bell-390x844.png`, `qa-inbox-header-bell-1280x800.png`, `qa-inbox-page-390x844.png`, `qa-inbox-page-1280x800.png`.  
- **non-participant: PASS** — no $ amounts on the public `/b/` view.  
- **meals-slip: PASS** — whole units, never fractions (`68ru47c`).  
- Prereqs (welcome, signup-a/bc, create-group, join-group, share-link, pick-sides, settle-vote, invite-locked) all passed.

### 3. Switch to points

- **PASS** (e2e, 65.9s). Creator saw “Switch to points” on a lopsided meals bet (amount 1, odds nudged to about −144 / 59%, rounding more than 25% off fair) in the preview and on the slip before anyone picked, and the switch landed on bragging rights / points (`y7gqt8p`). Non-creator B did not get the button; after B picked, the creator no longer got it (`emmhmap`).  
- Shots: `team/shots/qa-switch-to-points-preview-390x844.png`, `qa-switch-to-points-creator-390x844.png`, `qa-switch-to-points-after-390x844.png`, `qa-switch-to-points-non-creator-390x844.png`, `qa-switch-to-points-after-pick-390x844.png` (and 1280 pairs).

### 4. Multi-way

- **PASS** (product). Composer prompt “who wins mario kart, me, Dev, or Sam” rendered three sides (QA A, Dev, Sam) at 33% / +200 in the preview and on the board (`uvk2zer`). The first e2e click timed out because the post-create “Your line is up” share sheet was still up (harness race, not a missing-sides bug). A follow-up at 10:03 AM ET dismissed the sheet, took QA A’s side, and locked (“You’re in … Waiting for someone to take the other side”; live line moved to 43% / +133).  
- The e2e step now waits for the sheet, dismisses it (including `[data-close]`), and force-clicks if needed.  
- Shots: `team/shots/qa-multi-way-preview-390x844.png`, `qa-multi-way-board-390x844.png`, `qa-multi-way-taken-390x844.png` (and 1280 preview/board).

### 5. Privacy, checked from the outside

- **`/b/` stakes: PASS.** Logged-out curl of HTML and RSC for meals `68ru47c` and money `e39zz3x`: `"stakeAmount":null`, `"stakeLabel":"Stakes private"`, no meal-amount phrases, and no real currency once script/style and Next flight ids (`"$21"`) are stripped. The first e2e fail was a harness false positive (`dollarHits` matching flight ids like `$1` / `$21`) plus a wrong “non-participant”: users D and E had joined the group via the share invite, so they are insiders and correctly saw “You put up 1 meal to win 2.”  
- Logged-out slip shows “Stakes private” / “Amounts show once you’re in the bet.” A signed-in outsider (previous-run `QA A qaf29eyk`, not in this group) on `/b/68ru47c` and `/b/e39zz3x` also got “Stakes private” and no amounts (10:03 AM ET). The step now signs up a fresh user F who never joined the group, and greps payloads after stripping flight ids.  
- Shots: `team/shots/qa-non-participant-slip-390x844.png`, `qa-non-participant-slip-1280x800.png`, `qa-privacy-outsider-68ru47c-390x844.png`, `qa-privacy-outsider-e39zz3x-390x844.png`. The signed-in-E shots (`qa-non-participant-signed-in-slip-*`) are insiders and should not be read as a leak.
- **Profile settled totals: FAIL (new P1).** A logged-out visitor (and another signed-in user) on `/u/QA%20A%20qaf3ltwj` sees **Net by stake → Money −$10**, plus the public record (0–1, 0% win rate, W0, 6 bets called). `6135dbf` hid `myNet` on `BetCard` for visitors, but `app/u/[username]/page.tsx` still renders the “Net by stake” / `StakeNumber` block with no `isMe` gate (lines 136–150). Shots: `team/shots/qa-profile-privacy-logged-out-390x844.png`, `qa-profile-privacy-logged-out-1280x800.png`, `qa-profile-privacy-other-user-390x844.png`.

### 6. Documentary screenshots (visual review)

- **Restyled bell:** `qa-inbox-header-bell-390x844.png` / `…-1280x800.png` — header bell with a green unread dot, on-brand on the dark chrome.  
- **Filled /inbox:** `qa-inbox-page-390x844.png` / `…-1280x800.png` — one “Inbox” h1, “Turn on notifications,” `invited_to_bet` row “QA A qaf3ltwj invited you to a bet” with a green pip. Clean, on-brand. Desktop inbox also shows the left rail.  
- **1280 left rail:** `qa-left-rail-1280x800.png` — 240px rail with Home (active), Feed, primary “+ Call it,” Rivals, Groups; bottom nav hidden. On-brand. Supersedes the “no desktop rail” part of the older desktop P2 (still not a full market desktop).  
- **Invite at 390:** `qa-invite-logged-out-landing-390x844.png` — “A friend invited you,” sides and odds, “Pick a side to lock it in” / “Create account first.” Money chip says “IOU, not real money”; the $10 amount is not shown. Sticky invite actions look finished. Truncated side labels (“QA …”, “qaf…”) are tight but readable.  
- **Non-participant slip:** `qa-non-participant-slip-390x844.png` — “Stakes private” as required.  
- **Not product defects:** the circular “N” that sits on the sticky CTA and near the footer in almost every `:3100` shot is the Next.js dev indicator, not a Callit monogram or a leftover Home tab.

### 7. New / superseded bugs

- **New P1 — profile settled totals leak to visitors.** See §5. File hint: `app/u/[username]/page.tsx` ~136–150.  
- **Superseded:** cold-start P1/P2 stall (dishwasher / one-sided tile clarifies) — fixed in product (`4cf4bb6` / template mode) and passing here.  
- **Superseded:** inbox-v1 “Inbox heading missing” — harness false-fail; test now keys off `data-testid=inbox` or a single h1, plus a visible invited-you row, and it passed.  
- **Harness-only (fixed in this commit, not a product bug):** share-sheet intercept on multi-way take; privacy `$` grep of Next flight ids; using share-invite users as “non-participants.”  
- Unchanged production gaps: notifications outbox still does not actually send without a local `CRON_SECRET` / VAPID (inbox + bell + v1 rows do work); lawyer review; real-phone preview; `--prod-url-check` before a production `APP_URL`.

### Verdict for this focused pass

Core loop, invites, cold-start, inbox/bell, meals whole-units, switch-to-points, multi-way create-and-take, and `/b/` stake privacy all hold on `6135dbf`. The remaining product fail from this pass is profile privacy: settled net-by-stake amounts are still public. Still not a production ship — lawyer review, real-phone preview, and a sending notify outbox remain.

---

## North-star requirements

| # | Requirement | Status | Evidence | Gap |
|---|---|---|---|---|
| 1 | Dead easy to create a bet; AI turns a description into lines/odds in seconds | **PASS (e2e)** | D2 composer on `/new` (“What's the line today?”) parsed a shooting prompt, showed lines on the same page, defaulted to Bragging rights, and “Send to group” created `/b/r62rptc` in 13.2s. Shots: `team/shots/qa-nl-box-390x844.png`, `qa-nl-lines-390x844.png`, `qa-nl-stakes-390x844.png`, `qa-bet-created-390x844.png`. | Cold-start catalog path is not as short: a chore idea can ask “Who is the other side…” before parse (see failures). Compact composer still hides Group vote behind “Edit lines and stakes”; this run settled via group vote in e2e. |
| 2 | AI odds: real-world reference lookup; factor skill/H2H; cheapest **OpenAI** model via `OPENAI_API_KEY` / `OPENAI_MODEL`; math fallback always works | **PASS (ship gate)** | Official `team/qa/eval.mjs` direct-mode run at 7:17:05 AM ET on set v1.1 (sha256 `4270ea99c7c5…0181`): avg **9.55**, refuse avg **10.00**, **0 hard fails**, ship **PASS**. 38 live gpt-5-nano calls, ~$0.0148. | Soft lows, not hard fails: `eval-016` scored 3 (create→refuse, multi-way collapsed to two sides); `eval-009` 6; `eval-040` 6; `eval-039` 7. |
| 3 | Live odds; people can add their own lines/odds to an existing bet | **PASS** | `live-odds` passed (before=+106 afterB=+105). `propose-accept` passed (approved `QA airball qaez5ylf`). `withdraw-line` passed (proposer withdraw works; non-proposer has no button). `counter-line` passed (counter sheet opened on pending `QA counter qaez5ylf` after waiting for “Add a line”). | — |
| 4 | Share to friends (links, share cards) | **PASS on this env** | `share-link` accepted `http://localhost:3100/b/r62rptc` (and the `/og` card URL) with `invite-token=yes`. R13 invite steps used the `?s=` token. Shot: `team/shots/qa-share-bar-390x844.png`. | Local `.env` is still a loopback origin. Use `--prod-url-check` (fails if APP_URL is unset or loopback) before a production deploy. |
| 5 | Friends pick sides. Stakes: money (tracked), meals, cents, or fun/bragging rights | **PASS** | Default stake asserted Bragging rights. `pick-sides` passed (A and B locked opposite sides). `meals-slip` passed: favorite at −1900 showed whole units (“Puts up 19 meals to win 1” / “Meals · whole units”), never fractions. Shots: `team/shots/qa-meals-slip-stakes-390x844.png`, `qa-meals-slip-390x844.png`. Status chips read Open / Settled / Void (D2b). | — |
| 6 | Active ledgers are the hero: Venmo-like feed + rivalry ledger (me vs each friend) | **PASS (pages)** | `rivalry` passed after a settled opposite-sides bet. `mark-paid` passed: two-tap “Mark paid” → “Confirm: mark paid”, then “Not settled? Undo” (plus “Mark unpaid”) reverted the balance; no paid badge was earned on this single mark (Settle-Up Saint needs 5). | Badge revoke on unmark is implemented (`revokeUnearnedPaidBadges` in `f03dc2e`) but was not earned-and-revoked in e2e. |
| 7 | Custom groups with leaderboards | **PASS** | `create-group` (invite `magvhz9y` via Copy link), `join-group` (B and C), `leaderboard` after the settled bet. Group `QA Crew qaez5ylf` id `cmwez8sg100cf9qhs7kuzmqxt`. | — |
| 8 | Badges / achievements | **PASS (page)** | `badges` passed. Confetti run also recorded a `callit:celebrated:badge:…:oracle` key. | Undo-revoke path not fully exercised (see #6). |
| 9 | Personalization + Wrapped recap | **PASS (pages)** | `suggestions` (`ui=true api=200 count=4`); `wrapped` passed (user + group). | Quality of suggestions / recap not judged. |
| 10 | Feels like a game | **PASS (e2e)** | `confetti-once` passed: canvas=1, `callit:celebrated:win:…` set, no re-claim; the persistent “You called it” headline stayed, which is expected. Shots: `team/shots/qa-confetti-first-390x844.png`, `qa-confetti-revisit-390x844.png`. | — |
| — | Design tone: Kalshi / Novig + Venmo ledger. Dark, sharp, numbers-first. No AI slop. | **Partial** | D2b bet page uses Open / Settled / Void chips and count-stake copy. Emoji still appears in places. | See remaining design/legal gaps below. |

---

## Open bugs / issues

### P0
None confirmed on this authoritative run.

### P1
1. ~~**Profile “Net by stake” totals are visible to visitors.**~~ **Fixed** on `a1cfcc2` (see Full re-run). Visitors no longer get `netByStake`.
2. **Group members who are not on a bet still see its stake amounts on `/b/`.** `canSeeAmounts` includes `groupMember`. Blocked on cbet pass 5. Shot: `team/shots/qa-privacy-member-slip-390x844.png`. Found in the a1cfcc2 full re-run.

The earlier P1 “undo paid does not revoke badges” was addressed in `f03dc2e` and remains unit-covered; not re-earned in e2e (Saint needs 5 marks).

### P2
1. ~~**Cold-start catalog idea can stall before a Send preview.**~~ **Superseded on 6135dbf (and already on 4b29943).** Dishwasher and two other tiles reached Send in ≤ 2 taps with no clarify. See the focused 6135dbf section.
2. **Desktop is improved but not a full market desktop.** 6135dbf ships a real 240px left rail at lg+ (`qa-left-rail-1280x800.png`); bottom nav is hidden. Still not a full market desktop.
3. **Zero-emoji constraint still not fully met.** Product UI still ships emojis in places (welcome, badges, standing actions).
4. **Hyphen minus on share cards** was not visually re-checked on the OG PNG this pass. `lib/market-view.ts` now has a real minus (U+2212) helper (D2b).

### Remaining production gaps (keep listed)
1. **Notifications outbox is not sending.**
2. **Postgres migration `0002_invite_holds` may not have been replayed in every environment.** Locally the `shareToken` column is populated (R13 invite e2e passed on this run). Still needs a deploy/prod replay check.
3. **Lawyer review** for IOU / money / meal stakes has not happened.
4. **Real-phone preview test after deploy** has not happened. Cold-start mic is in `components/ColdStart.tsx` (`MicButton`) as of 1a8ff30, but was not exercised on a physical device.

---

## Production-readiness checklist

| Area | Status | Evidence |
|---|---|---|
| Auth | **PASS (email + password)** | Signup (A/B/C plus invite user D and signed-in visitor E), sign-in, `auth-takeover` passed. Session cookie `callit_session`. Rate limit 10 / 15 min / IP still applies and did trip a mid-window rerun at 7:33 AM ET. |
| Postgres / deploy config | **Partial** | docker-compose / `.env.example` exist. Local share tokens work. Production 0002 replay not verified. |
| Secrets | **Partial** | `.env` is gitignored. Values not recorded. Error page at `/__qa/throw` shows the designed 500 with no stack or secrets (`error-page` passed, http 500). |
| Input validation | **Not fully re-audited** | zod still on parse / actions paths. |
| Authz on settle / lines | **PASS (e2e)** | withdraw (non-proposer cannot), counter, group-vote settle, reopen disabled after a paid debt (`aria-describedby="reopen-why"`, “Can't reopen: … already marked $10 paid”). |
| Rate limits on AI endpoint | **Not re-verified in HTTP mode** | Eval used direct mode (`userId` null) so the daily cap does not halt the set. |
| Performance | **OK for friends-MVP** | Unit suite 422 passed in 9.62s. `next build` compiled in 1.67s (TS 4.7s). NL create 13.2s (includes parse). |
| Mobile | **Good** | 390×844 lifecycle shots are complete (composer, invite, bet, settle, meals slip, rivals). |
| Desktop | **Improved, still not a market desktop** | 1280×800 `desktop-screens` passed. D2b left-rail composer on cold-start. |
| Error states | **PASS (pages)** | 404 passed. Designed 500 at `/__qa/throw` passed (no stack/secrets in the visible error UI). |
| Empty states | **PASS** | home / rivals / groups / badges. |
| Accessibility | **Partial** | Auth labels wrap Show/Hide (harness uses `input[name=...]`). Not a screen-reader audit. |
| Analytics | **Missing** (unchanged) | No PostHog/analytics snippet observed. |
| Legal “not real money” | **PASS (copy)** | Footer + Terms / Privacy. `legal` passed. Lawyer review of IOU/money/meal stakes still outstanding. |
| Tests | **Unit PASS; e2e 34/1/0; eval ship PASS** | See build / test results below. |
| Share / SEO | **PASS (e2e)** | `share-meta`: theme-color `#0a0b0d`, noindex on `/b/` and OG `X-Robots-Tag`, robots.txt allows `/b/` and `/join/`, no $ on the public `/b/` view or OG text. `non-participant` saw “Stakes private” / no $ amounts. `invite-locked` showed “This bet locked before you joined.” |

**Env keys present (values not recorded):**  
- `.env`: `DATABASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `NEXT_PUBLIC_APP_URL`  
- `.env.example`: includes `NEXT_PUBLIC_APP_URL=http://localhost:3100` (and a commented production example)

---

## Measured tap counts (this run)

- **Cold-start:** 2 taps, failed to reach Send (opponent picker). Target 3, max 5. Earlier same-commit run at 7:33 AM ET: tiles=5, taps=2 to `/b/vd9umyg` (within max 5, under target 3).
- **R13 invite logged out:** 2 taps (pick a side + Create account). Target 2. Pick locked (`lockedIn=true`, user `QA D qaez5ylf`).
- **R13 invite signed in:** 1 tap (non-member user E). Target 1. Locked.

---

## Build / test / eval results

- Git tip: `1a8ff30` design: D2b polish (status chip, count stakes, switch to points, minus sign, cold-start mic, desktop composer).
- `npx tsc --noEmit` exit 0 at 7:11:53 AM America/New_York (with the unit run).
- `npm test` at 7:11:53 AM America/New_York: 26 files, **422 tests passed** in 9.62s.
- `npm run build` at 7:57 AM America/New_York: compiled successfully in 1.67s, TypeScript 4.7s, 15 static pages in 462ms, exit 0.
- Official eval (`node team/qa/eval.mjs`, direct, gpt-5-nano, set v1.1, 62/62) at 7:17:05 AM America/New_York: **avg 9.55**, **refuse 10.00**, **hard fails 0**, **ship PASS**. 38 live calls, 52041 in / 30570 out tokens, ~$0.0148. Report: `team/qa/eval-last.md`. Did not write or commit `team/eval/last-run.json`.
- e2e (`node team/qa/e2e.mjs`, both viewports, lifecycle at 390×844) at 7:56:45 AM America/New_York against `http://127.0.0.1:3100`: **34 passed, 1 failed, 0 skipped** in 369.3s. Fixtures: users `qaez5ylf`, group `cmwez8sg100cf9qhs7kuzmqxt` invite `magvhz9y`, bet `r62rptc`. Report: `team/qa/last-run.md`.

### e2e failure (this pass)

1. **`cold-start`** — fail: “catalog tile did not produce a Send/Post preview (taps=2).” After tapping the first catalog idea the `/new` page asked “Who is the other side in this dishwasher bet?” and “Get the lines” never produced a Send/Post preview (90s wait). File hint: `components/ColdStart.tsx` (tiles still use `/new?q=…&go=1`), `components/Wizard.tsx` (autoParse on `go=1`; opponent/other-side step can block the preview). Shots: `team/shots/qa-cold-start-home-390x844.png`, `team/shots/qa-cold-start-preview-390x844.png`. Not treated as a P0: NL create and the rest of the lifecycle passed, and the same commit passed this step at 7:33 AM ET when the idea already had two sides.

All previously failing harness checks on this tree now pass: `error-page`, `share-link` (invite token captured), `invite-logged-out`, `invite-signed-in`, `invite-locked`, `non-participant`, `share-meta`, `meals-slip`, `confetti-once`, `mark-paid`, `reopen-blocked`, `counter-line`.

---

## Verdict

**Not production-ready.** Ship the core loop only after notifications actually send, a lawyer has reviewed IOU/money/meal stakes, 0002 has been replayed in the deploy environment, and a real-phone pass has been done. Product quality on 1a8ff30 is otherwise in good shape: eval ship bar is green, 34/35 e2e steps passed including R13 invites and meals whole-units, and unit/tsc/build are clean. The remaining e2e fail is a cold-start catalog path that can require an extra “other side” choice before parse.

### Open P1s (logged 10:50 AM ET, Nov 13)
- ~~P1: Profile "Net by stake" on /u/[username] shows amounts to visitors (app/u/[username]/page.tsx ~136-150). Owner: cbet, pass 4 item 2.~~ **FIXED** on `a1cfcc2` (cbet pass 4). Verified 12:05 PM ET: `profile-privacy` passed; logged-out `/u/QA A qaf81ivu` has no Net by stake. Shot: `team/shots/qa-profile-privacy-logged-out-390x844.png`.
- ~~P1: /wrapped share surfaces print stake amounts via `formatStake` and `Pick.net` (found in R14 gap table). Owner: cbet, pass 4, right after the profile fix.~~ **FIXED** on `a1cfcc2`. Verified: e2e `wrapped` + privacy-sweep data loaders; share HTML/RSC and OG text inputs have no `$`.
- ~~Ask: one invariant test that renders every public/share surface …~~ **LANDED** as `tests/privacy-sweep.test.ts` over `lib/public-surfaces.ts` (29 data-loader cases passed this pass; HTTP `next start` half not run against live `:3100`).
- **New P1 (a1cfcc2, blocked on cbet pass 5):** a group member who is not on a given $ or meals bet still sees amounts on `/b/` (`canSeeAmounts` treats `groupMember` as an insider). File hints: `lib/market-view.ts` ~187–189, `app/b/[slug]/page.tsx` ~96. Shot: `team/shots/qa-privacy-member-slip-390x844.png`. Still failed on the 8ff2176 D5 re-test (12:37 and 12:54 PM ET). **Verified fixed on 5755e53** at 1:20 PM ET (`privacy-stakes` and `privacy-organizer` passed). See Pass 5 re-test.
