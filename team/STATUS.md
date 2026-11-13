# Callit — PM / QA status

**When:** Friday, Nov 13, 2026, 7:57 AM America/New_York  
**Label:** authoritative, 1a8ff30  
**Overall verdict: not production-ready** — the 1a8ff30 tree completes a real NL create → share/invite → pick → propose/withdraw/counter → group-vote settle → mark-paid/undo → reopen-blocked lifecycle in e2e, the unit suite / `tsc` / `next build` are green, and the official eval ship bar now passes (avg 9.55, refuse 10.00, 0 hard fails). Remaining blockers are operational and legal, not the core bet loop: notifications outbox still does not send, IOU/money/meal stakes still need lawyer review, and a real-phone preview after deploy has not been run. The only e2e failure this pass is cold-start (catalog chore ideas can stop on an “other side” picker before a Send preview).

**Snapshot:** Git tip during the run was `1a8ff30` (design: D2b polish — status chip, count stakes, switch to points, minus sign, cold-start mic, desktop composer). Lock was taken as Callit Product. e2e hit the existing `next dev` on `:3100` (`/welcome` 200); the review server was not restarted. `npm test` and `npx tsc --noEmit` were re-run on 1a8ff30 at 7:11 AM ET; `npm run build` ran after e2e at 7:57 AM ET. Official `node team/qa/eval.mjs` ran at 7:17 AM ET (direct, set v1.1). `team/eval/last-run.json` was left untouched.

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
None confirmed. The earlier P1 “undo paid does not revoke badges” was addressed in `f03dc2e` (`unmarkPaid` → `revokeUnearnedPaidBadges`). This e2e run could not earn Settle-Up Saint on a single mark, so revoke was not observed end-to-end.

### P2
1. **Cold-start catalog idea can stall before a Send preview.** On this run the first tile was “Dishwasher unloaded before leaving.” After the tile tap (and a follow-up “Get the lines” tap) the composer showed “Who is the other side in this dishwasher bet?” (Roommate / Friend / Other / Type it) and never reached Send (taps=2, 111s). Shots: `team/shots/qa-cold-start-home-390x844.png`, `qa-cold-start-preview-390x844.png`. A same-commit run at 7:33 AM ET had passed this step in 11.5s (tiles=5, taps=2 to `/b/vd9umyg`), so the happy path still works when the idea already names two sides. Framer also starts tiles at opacity 0 — the home shot often shows only one idea painted.
2. **Desktop is improved but not a full market desktop.** D2b added a left-rail composer on the cold-start home at 1280. `desktop-screens` passed at 1280×800. Inviter row on the bet page was not separately asserted.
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
