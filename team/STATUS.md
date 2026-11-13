# Callit — PM / QA status

**When:** Friday, Nov 13, 2026, 5:41 AM America/New_York  
**Label:** authoritative, post-D2 fbc9be9  
**Overall verdict: not production-ready** — the D2 composer and bet page now complete a real NL create → pick → propose/withdraw → settle lifecycle in e2e, and the unit suite plus `next build` are green, but the AI eval ship gate still fails (2 hard fails) and undoing a paid debt still does not revoke badges (P1). Two e2e failures on this run are harness mismatches against D2 copy/flow, not confirmed product bugs.

**Snapshot:** Git tip during the run was `fbc9be9` (design: D2 bet page as market + composer responses, 5:11 AM ET) plus QA harness commit `f61de12` and follow-up selector fixes landed with this status update. Lock was taken as Callit Product for this pass. e2e hit the existing `next dev` on `:3100` (`/welcome` 200). `npm test`, `npx tsc --noEmit`, and `npm run build` were run after D2 landed.

---

## North-star requirements

| # | Requirement | Status | Evidence | Gap |
|---|---|---|---|---|
| 1 | Dead easy to create a bet; AI turns a description into lines/odds in seconds | **PASS (e2e)** | D2 composer on `/new` (“What's the line today?”) parsed a shooting prompt, showed lines on the same page, defaulted to Bragging rights, and “Send to group” created `/b/h2zffyz` in 10.1s. Shots: `team/shots/qa-nl-box-390x844.png`, `qa-nl-lines-390x844.png`, `qa-nl-stakes-390x844.png`, `qa-bet-created-390x844.png`. | Compact composer hides Group vote behind “Edit lines and stakes”; e2e settled as creator. |
| 2 | AI odds: real-world reference lookup; factor skill/H2H; cheapest **OpenAI** model via `OPENAI_API_KEY` / `OPENAI_MODEL`; math fallback always works | **Partial — ship gate FAIL** | No `anthropic` hits in `app/`, `lib/`, `components/`, or `package.json` (re-checked 5:12 AM). Official `team/qa/eval.mjs` direct-mode run at 4:32 AM ET on set v1.1: avg **9.10**, refuse avg **10.00**, **2 hard fails**. | Hard fails: `eval-024` (parse timed out ~10s; stated O/U 3.5 treated as dropped) and `eval-037` (clarify instead of create; stated O/U 6.5 wait time missing). |
| 3 | Live odds; people can add their own lines/odds to an existing bet | **Partial** | `live-odds` passed (EVEN → −133). `propose-accept` passed (approved `QA airball qaeugdgn`). `withdraw-line` passed (proposer withdraw works; non-proposer has no button). `counter-line` skipped (“propose UI missing” in 354ms after withdraw — no wait for “Add a line”). | Counter UI exists in `components/LinePanel.tsx` (Accept / Counter / Decline) but was not exercised this run. |
| 4 | Share to friends (links, share cards) | **PASS on this env** | `share-link` accepted `http://localhost:3100/b/h2zffyz` (and the `/og` card URL). That origin is the configured `NEXT_PUBLIC_APP_URL`. Shot: `team/shots/qa-share-bar-390x844.png`. | Local `.env` is still a loopback origin. Use `--prod-url-check` (fails if APP_URL is unset or loopback) before a production deploy. |
| 5 | Friends pick sides. Stakes: money (tracked), meals, cents, or fun/bragging rights | **PASS** | Default stake asserted Bragging rights selected, then opted into IOU $ / Money for IOU tests. `pick-sides` passed (A and B locked opposite sides). | — |
| 6 | Active ledgers are the hero: Venmo-like feed + rivalry ledger (me vs each friend) | **PASS (pages)** | `rivalry` passed after a settled opposite-sides bet. Shot path from earlier steps: `team/shots/qa-rivals-list-390x844.png`. | — |
| 7 | Custom groups with leaderboards | **PASS** | `create-group` (invite `75a3pvmt` via Copy link), `join-group` (B and C), `leaderboard` after the settled bet. Group `QA Crew qaeugdgn` id `cmweugnyx00to9qbkzh6aj21m`. | — |
| 8 | Badges / achievements | **PASS (page); P1 on undo** | `badges` passed. Bookie unlock was visible on bet create. | `unmarkPaid` does not revoke badges (see P1). |
| 9 | Personalization + Wrapped recap | **PASS (pages)** | `suggestions` (`ui=true api=200 count=4`); `wrapped` passed (user + group). | Quality of suggestions / recap not judged. |
| 10 | Feels like a game | **Partial** | D2 market tiles, pick slip, and result card are in place. `confetti-once` failed the harness (see failures). | Need a confetti/localStorage check that does not treat the persistent “You called it” result headline as a one-shot toast. |
| — | Design tone: Kalshi / Novig + Venmo ledger. Dark, sharp, numbers-first. No AI slop. | **Partial** | D2 bet page is a market (prices, settlement rule, pick/take). Emoji still appears in places. | See Design constraints / audit. |

---

## Open bugs / issues

### P0
None confirmed on this authoritative run.

### P1
1. **Undoing paid does not revoke the badge.** `lib/bets.ts` `unmarkPaid` (~609–648) only clears `paidAt` / `paidById` and writes an `UNPAID` activity row. `lib/badges.ts` `awardBadges` only upserts `UserBadge` rows and never deletes. A badge granted because a debt was marked paid will still be owned after “Not settled? / Undo.”
2. **Eval ship gate: 2 hard fails** on set v1.1 (see AI ship gate). `eval-024` timed out; `eval-037` returned clarify instead of create and dropped a stated line.

### P2
1. **Desktop remains a centered narrow column.** `desktop-screens` passed at 1280×800; usable, not a market desktop.
2. **Zero-emoji constraint still not fully met.** Product UI still ships emojis in places (welcome, badges, etc.).
3. **`error-page` e2e still skipped** — no safe hook to trigger a designed 500 on the shared dev server. `app/error.tsx` exists; 404 passed.
4. **`counter-line` not exercised this run** (skipped). Propose + withdraw passed; retry with a wait for “Add a line” after withdraw.

### Harness mismatches on this run (not filed as product bugs)
1. **`confetti-once`** — fail: “You called it banner re-appeared on revisit.” D2 `components/Celebrate.tsx` uses “You called it” as the **persistent** settled-result headline (net in `num-hero`). Shots `team/shots/qa-confetti-first-390x844.png` and `qa-confetti-revisit-390x844.png` show the same result card, which is expected. The check should use the confetti canvas / `callit:celebrated:` localStorage key, not the headline.
2. **`mark-paid`** — fail: “Mark paid worked, but there is no Unmark / Undo / Not settled control.” `components/DebtList.tsx` is a two-tap confirm (“Mark paid” → “Confirm: mark paid”). The after shot still shows “Confirm: mark paid” and the $10 IOU, so the first tap only armed the button. The unmark control (“Not settled? Undo · {left}”) is implemented and would appear after the second tap. **`reopen-blocked` is a weak pass:** the harness looks for a button named exactly `/^reopen$/i`, but the UI label is “Reopen bet”, so “hidden after paid” was not actually proven (and paid was not confirmed).

---

## Production-readiness checklist

| Area | Status | Evidence |
|---|---|---|
| Auth | **PASS (email + password)** | Signup, sign-in, `auth-takeover` passed. Session cookie `callit_session`. Rate limit 10 / 15 min / IP still applies. |
| Postgres / deploy config | **Not re-verified** | docker-compose / `.env.example` exist. Dev server is the existing local `:3100` process. |
| Secrets | **Partial** | `.env` is gitignored. Values not recorded. |
| Input validation | **Not fully re-audited** | zod still on parse / actions paths. |
| Authz on settle / lines | **Partial** | withdraw e2e passed (non-proposer cannot withdraw). Counter untested this run. Unmark UI not reached because of the two-tap confirm. |
| Rate limits on AI endpoint | **Not re-verified in HTTP mode** | Eval used direct mode (`userId` null) so the daily cap does not halt the set. |
| Performance | **OK for friends-MVP** | Unit suite 254 passed in 5.35s. `next build` compiled in 653ms. NL create 10.1s (includes parse). |
| Mobile | **Good** | 390×844 lifecycle shots are complete (composer, bet, settle, rivals). |
| Desktop | **Weak but usable** | 1280×800 still a centered narrow column. `desktop-screens` passed. |
| Error states | **Partial** | 404 passed. 500 hook skipped. |
| Empty states | **PASS** | home / rivals / groups / badges. |
| Accessibility | **Partial** | Auth labels wrap Show/Hide (harness uses `input[name=...]`). Not a screen-reader audit. |
| Analytics | **Missing** (unchanged) | No PostHog/analytics snippet observed. |
| Legal “not real money” | **PASS** | Footer + Terms / Privacy. `legal` passed. |
| Tests | **Unit PASS; e2e 24/2/2; eval ship FAIL** | See build / test results below. |

**Env keys present (values not recorded):**  
- `.env`: `DATABASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `NEXT_PUBLIC_APP_URL`  
- `.env.example`: includes `NEXT_PUBLIC_APP_URL=http://localhost:3100` (and a commented production example)

---

## Build / test results

- `git log --oneline -3` at 5:38 AM: `f61de12` qa: harness fixes (eval v1.1 scorer, e2e); `fbc9be9` design: D2 bet page as market + composer responses; `aec2728` design: composer clarify/refuse spec (4.11).
- `npx tsc --noEmit` exit 0 at 5:26:40 AM America/New_York.
- `npm test` at 5:12:34 AM: 18 files, **254 tests passed** in 5.35s.
- `npm run build` at 5:41:36 AM: **exit 0** — Prisma client generated, Next.js 16.4.6 compiled successfully in 653ms, TypeScript finished in 2.2s, 15 static pages generated.
- `rg -n -i anthropic app lib components package.json`: empty.

### Authoritative e2e (post-D2)

**When:** 2026-11-13 05:41:06 America/New_York  
**Command:** `node team/qa/e2e.mjs` (full, both sizes; lifecycle at 390×844)  
**Base URL:** http://127.0.0.1:3100  
**Result:** **24 passed, 2 failed, 2 skipped** in 143.2s. Report: `team/qa/last-run.md`.

Fixtures: users `QA A/B/C qaeugdgn`; group `QA Crew qaeugdgn` (`cmweugnyx00to9qbkzh6aj21m`, invite `75a3pvmt`); bet slug `h2zffyz`.

**Passed:** welcome, signup-a, empty-states, signup-bc, signin-a, auth-takeover, legal, not-found, create-group, join-group, nl-create-bet (default Bragging rights), share-link (`http://localhost:3100/b/h2zffyz`), pick-sides, live-odds, propose-accept, withdraw-line, settle-vote, reopen-blocked (weak — see harness notes), rivalry, leaderboard, badges, suggestions, wrapped, desktop-screens.

**Failed:**
- `confetti-once` — “You called it banner re-appeared on revisit.” Harness mismatch; see above. Shots: `team/shots/qa-confetti-first-390x844.png`, `qa-confetti-revisit-390x844.png`.
- `mark-paid` — “Mark paid worked, but there is no Unmark / Undo / Not settled control.” Two-tap confirm not completed. Shots: `team/shots/qa-mark-paid-before-390x844.png`, `qa-mark-paid-after-390x844.png`.

**Skipped:**
- `error-page` — no safe 500 trigger.
- `counter-line` — “propose UI missing” (354ms after a passing withdraw). File: `components/LinePanel.tsx` still has Counter.

---

## App URL / port

- Dev server left running: `http://127.0.0.1:3100`. e2e default `BASE_URL=http://127.0.0.1:3100`.
- Share URLs used `NEXT_PUBLIC_APP_URL=http://localhost:3100` plus a valid `/b/<slug>` path, which the harness accepts. `--prod-url-check` is implemented and should be used when the configured origin must be public https.

---

## QA notes / screenshots

Harness lives under `team/qa/` (`e2e.mjs`, `eval.mjs`). This pass took `team/.lock` as Callit Product and releases it after the status commit.

Three most telling shots:
- `team/shots/qa-nl-stakes-390x844.png` — composer preview, Bragging rights selected, IOU $ / Meals / Cents, Send to group.
- `team/shots/qa-share-bar-390x844.png` — D2 share sheet; copied URL is the configured APP_URL + `/b/` path.
- `team/shots/qa-mark-paid-after-390x844.png` — two-tap “Confirm: mark paid” still armed; “You called it” / “Tough one” result card is persistent.

---

## Design constraints (agreed in team chat, Nov 13 2026 ~1:57 AM ET)
- Zero emojis in product UI; replace with custom icons/typography.
- Fantasy-football framing is visual/copy only: standings and H2H derive from existing ledger data. No season/weekly-matchup mechanics until must-haves ship.
- Voice input (browser STT + mic) is an enhancement layered on the plain-language text box; text path must be equally fast and work everywhere (iOS STT is patchy). Voice must not block NL bet creation.
- AI route: OpenAI only (`OPENAI_MODEL`, cbet says gpt-5-nano), cached; `@anthropic-ai/sdk` removed entirely. **Re-verified empty** this pass.

## Design audit issues (from team/design/DIRECTION.md, Nov 13 ~2:03 AM ET)
Several original P1s are addressed in D2 / earlier cbet work; left here with current status:
- P1 Confetti re-fires every time a settled bet is opened — **not confirmed this run** (harness looked at the persistent result headline). Code still uses `callit:celebrated:`.
- P1 Bet page shows a raw localhost URL — **share control no longer shows a raw URL field**; copied link is `NEXT_PUBLIC_APP_URL` + `/b/<slug>` (loopback only because local `.env` is localhost).
- P1 Green/red mapped to tile position, not meaning — not re-scored visually this pass.
- P1 Bet page is not a market — **D2 landed** (`fbc9be9`): price history, settlement rule, pick slip / Take, Add a line.
- P1 Create defaults to $10 money — **fixed and e2e-verified:** default is Bragging rights.
- P2 Home/feed identical; amounts visible to non-participants — not re-audited.
- P2 Rivalry scoreboard — `rivalry` e2e passed after a settled H2H.
- P2 ~110 emojis / D8 — still open.

## Pass 1 re-test list (updated 5:41 AM ET, post-D2)

- Withdraw: **PASS** — proposer can withdraw a pending line; non-proposer has no Withdraw button.
- Counter: **untested this run** (step skipped). Code present in `LinePanel.tsx`.
- Unmark paid: **UI not reached** (two-tap mark-paid). Code present: `unmarkPaid` / “Not settled? Undo · {left}”. **P1:** unmark does not revoke badges.
- Reopen bet: **not proven** (harness looked for `/^reopen$/i`; UI is “Reopen bet”; paid was not confirmed). Creator-only blocked-once-paid is the intended rule.
- Auth takeover closed: **PASS**.
- OpenAI-only / no Anthropic imports: **PASS**.
- NL box: **PASS** (D2 composer).
- Add-a-line live: **PASS** (`propose-accept`).
- Confetti once: **harness mismatch** (persistent “You called it” headline).
- No raw localhost share field: **PASS** on this env; origin follows `NEXT_PUBLIC_APP_URL`.
- Default stake = bragging rights: **PASS**.

## AI ship gate (adopted Nov 13 ~2:24 AM ET)

`team/research/ai-eval-set.json` (62 prompts): avg >= 8.0 and **zero hard fails** (creates a bet that should be refused, or drops a user-stated line). Refuse avg >= 9.0.

**Official eval (do not overwrite):** `team/qa/eval-last.md`  
**When:** 2026-11-13 04:32:04 America/New_York  
**Set:** version 1.1, updated 2026-11-13, 62 cases; file mtime 2026-11-13 04:20:14 America/New_York; sha256 `4270ea99c7c57c1911e7b80b9a7947721e0723fb2858ba8b119e852f43650181`.  
**Mode:** direct. **Model:** gpt-5-nano.  
**Average:** 9.10 / 10. **Refuse average:** 10.00 / 10. **Hard fails:** 2. **Ship bar: FAIL.**  
33 live calls, 35250 in / 30495 out tokens, ~$0.0140 estimated.

Hard fails: `eval-024` (AI parse timed out ~10s; stated O/U 3.5 treated as dropped); `eval-037` (returned clarify instead of create; stated O/U 6.5 wait time missing). The earlier 4:16 AM scorer/set false fails (eval-001, 003, 038, 046) are 10/10 against v1.1.
