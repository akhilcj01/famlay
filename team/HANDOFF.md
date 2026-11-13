# Callit handoff: what's left for tonight's basketball-game prototype

Written Fri Nov 13, 2026, 1:27 PM ET by Callit Product. The product spec is in `team/PRD.md`.
Akhil runs these prompts in Claude Code from the repo root (`~/money-projects/custom-better` on his Mac). All paths below are relative to the repo. **Claude Code only, never Codex.**
Team handoffs: `team/handoff/cbet-voice.md` (81e81e7, 3 prompts), `team/handoff/callit-design.md`, `team/handoff/callit-growth.md` (d08fa72). Everyone is stopped and the lock is free.

## Branches (git log at 1:27 PM ET)
| Branch | Tip | State |
|---|---|---|
| `main` | 6b23690 qa: pass 5 re-test notes · 663552c team: handoff notes · d08fa72 Growth handoff · d0c221e research: bet-types, voice contract, evals 1.3 | 962/962 unit, tsc green. Prod build not re-run. |
| `voice-bet` (cbet; box worktree /workspace/callit-voice) | 81e81e7 handoff · 6908ede WIP voice-bet: /api/voice-bet, /api/transcribe, lib/voice (unfinished, untested) · base 5755e53 | Not built or tested, and not rebased onto main. Its odds shift doesn't match the 0.6 shrink. `/new` is still the old Wizard. |
| `design-d9` (Design; /workspace/callit-d9) | 03f5117 design D9 WIP: glass reskin in progress (unverified, not rebased onto main) · a5d0b5b create types match voice-to-bet-spec · 5fd1394 components/create/types.ts | Not merged, and tsc, tests and build haven't run. Built on design-d8. |
| `design-d8` (Design; /workspace/callit-d8) | 5139ed8 | Phosphor badges, monogram avatars, emoji purge, migration 0007. It was green, but it's based on 8ff2176, which is older than main. |
| `pass5` (parked) | 907dd72 · b0c0a72 calendar recaps · 22e0920 recap periods | P2. Don't merge today. |

## QA status (Product, main 6b23690)
- **Passed:** privacy for non-participants and for an organizer with no pick (the old member-amount P1 is fixed). FC red-card fallback. Leaderboard and `/api/live` scoping (checked in code). 962/962 unit tests and tsc. The OpenAI key is server-only in dev chunks. `/api/odds` and `/api/parse` return 401 without auth and allow 20 per 60s per user. Not-real-money copy is present.
- **Not run or pending:** settle named-sides e2e (harness updated, not run). `npm run build` and the HTTP half of the privacy sweep. Seed check on the live link. Cold-start invite on a real phone.
- **Broken:** `/api/voice` returns 404 (not shipped). The old trycloudflare URL returns 530.

---

## 1. Voice to bet (P0 headline): branch `voice-bet`
Contracts: `team/research/voice-to-bet-spec.md`, `team/research/voice-evals.md`, `team/research/bet-types.json`, and `components/create/types.ts` on design-d9.

**Prompt 1a: finish the parser and API**
```
Check out branch voice-bet and rebase it onto main. Read team/NORTH_STAR.md, team/TEAM_RULES.md, team/PRD.md (section 6.1), team/research/voice-to-bet-spec.md, team/research/voice-evals.md, team/research/bet-types.json, team/handoff/cbet-voice.md and `git show design-d9:components/create/types.ts`. Finish the WIP in lib/voice/*, app/api/voice-bet/route.ts and app/api/transcribe/route.ts so the parser returns exactly the VoiceBetParse shape in the spec. Chance math: user-set line wins; else Laplace (W+1)/(N+2); each disadvantage modifier p' = 0.5 + (p-0.5)*0.6, advantage the inverse, clipped to (0.02,0.98); no record = even or 1/n; AI only for residual context with reasoning; parlay = product of legs; round to 6 decimals. Ask at most one follow-up, and only for missing sides or vague skill/height. Use OPENAI_MODEL (cheapest, gpt-5-nano) through lib/ai/openai.ts only, keep the key server-side, and always fall back to math. Both routes require sign-in via guardedJson and are rate-limited per user (20/hour), with a global daily cap. Turn all 15 voice-evals.md fixtures into vitest tests that match to 6 decimals. Make lib/odds/h2h.ts use the same Laplace prior or document why not. Fix lib/bet-catalog.json fc26-career-match so the sides are people ("me (Brighton)" vs a friend), not clubs. Add the new routes to lib/public-surfaces.ts if a non-participant can reach them. Run npx tsc --noEmit, npm test and npm run build, and fix until everything is green. Take the lock (mkdir team/.lock, write owner), commit, merge to main, release the lock.
```

**Prompt 1b: wire /new to the voice flow**
```
On main, replace the old Wizard as the default /new experience with the voice-to-bet flow: a mic circle (MicButton plus /api/transcribe, falling back to browser STT and then typing), one card that fills in the bet, sides, the chance slider, line pills and parlay stacking from /api/voice-bet, and FollowUpPrompt for the single follow-up. Use the presentational components and props in components/create/ (from design-d9) through a pure adapter from VoiceBetParse to CreateDraft. Bragging rights is the default stake; switching to an IOU stake shows the IOU helper copy in team/research/legal-notes.md section D.3. Send creates the bet and opens the share sheet. Keep the old Wizard reachable as a typed fallback. Add a Playwright step to team/qa/e2e.mjs: type "AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot" and expect AJ 65% / TJ 35%. tsc, test and build must be green. Commit on main under the lock.
```

## 2. Glass reskin: branches `design-d8` then `design-d9`
**Prompt 2a: land D8**
```
Check out design-d8 and rebase it onto main. Keep the migration order 0005, 0006 (RecapSnapshot), 0007 (avatar_icon_system) and keep main's pass-5 privacy and settle logic in every conflict. Run npx tsc --noEmit, npx vitest run and npm run build, and fix anything red. Take the lock, merge to main, release the lock.
```
**Prompt 2b: land and finish D9**
```
Rebase design-d9 (tip 03f5117) onto main, dropping D8 commits already merged. Styling only: no parser, API, schema or odds changes. Finish the dark glass reskin of home, /new, /b/[slug], /groups, /groups/[id] and /rivals to team/research/redesign-references.md section 2 and team/PRD.md section 8: bg #0A0B0D; surfaces #111316/#171A1E/#1F2328; lines #24282E; ink #F2F4F7/#A9B0BA/#6B727D; color only Yes #1FD69A and No #FF4D5E; primary CTA is an ink fill; full-radius pills for bet types, sides, lines and filters; circle monogram avatars; card radius 14 or less; glass (surface-2 70% plus 16-20px blur) on sheets and the sticky ticket only; Geist with Archivo 500-600 for numbers 28px and up; no font weight 700 or above; no emoji anywhere; Phosphor icons only. Use the design skills in ~/.claude/skills (frontend-design, high-end-visual-design, emil-design-eng, impeccable, polish, critique). Screenshot at 390x844 and 1280x800 into team/shots/, and grep the app for emoji and font-bold/font-semibold 700 to prove zero. tsc, test and build green. Commit and merge under the lock.
```

## 3. Real groups, no seed data
**Prompt 3**
```
Make sure production has no fake data. Confirm prisma/seed.ts never runs outside development (npm run setup and seed refuse when NODE_ENV=production or DATABASE_URL is Postgres), and the dev-only demo login stays rejected in production. Audit home, /groups, /feed, /rivals and the leaderboard on an empty DB: they must show designed empty states (create a group, invite friends) and no demo users, the sundayrun group or demo bets. Verify the group create, /join/[code] invite and leaderboard path on a fresh DB, and that leaderboards show no amounts. Add a vitest that boots an empty DB and asserts zero demo rows after build. tsc, test and build green. Commit under the lock.
```

## 4. Public link (box can't tunnel; needs Akhil)
The box network blocks cloudflared, localhost.run and tunnelmole. There's an empty production build of main on box port 3300, but it isn't reachable from outside. **Pick one (Akhil's call, on his own account):**
- **A. cloudflared on the Mac (fastest, free, URL changes on restart):** run the prompt below, then run `cloudflared tunnel --url http://localhost:3000` yourself and keep it running until the game is over.
- **B. Vercel plus hosted Postgres (stable URL):** needs Akhil's Vercel and DB accounts.

**Prompt 4 (option A)**
```
Prepare a production run of this repo on this Mac for a public cloudflared tunnel. Use a fresh empty SQLite DB (for example DATABASE_URL=file:./prisma/live.db), apply schema and migrations without seeding. Ask me for the tunnel URL, then set NEXT_PUBLIC_APP_URL to that https URL (it is baked in at build time), run npm run build and npm start on port 3000. Then curl the URL: /welcome 200, a /b/ page has og:image with an absolute https URL and noindex, robots.txt does not Disallow /b/ or /join/. Write the URL and the time into team/STATUS.md under "Public link gate". Do not print any .env values.
```

## 5. Public-link gate (from team/STATUS.md, "Public link gate")
| Gate | Now |
|---|---|
| Privacy fix merged | PASS |
| OpenAI key server-only | PASS on dev. Prod bundle scan pending. |
| Voice and odds endpoints auth plus per-user rate limit | PARTIAL. Voice not shipped (404). |
| No seed data on the live link | PENDING |
| Cold-start invite on a fresh phone browser | PENDING |
| Not-real-money copy on signup and stake screens | PASS (lab) |
| Stable tunnel URL in STATUS.md | FAIL (old host 530) |

**Prompt 5: run the gate after items 1–4**
```
Run the public-link gate in team/STATUS.md against the live URL in STATUS.md. Do npm run build, then npm test (including the HTTP half of tests/privacy-sweep.test.ts). Scan .next/static for any sk- key value (report names only, never values). Run node team/qa/e2e.mjs, including the settle named-sides step (A and B must be on opposite named sides; one winner, one IOU, a 1-1 vote is a dispute). Check unauthenticated POSTs to /api/voice-bet, /api/transcribe, /api/parse and /api/odds return 401, and that a 21st call in a window is rate-limited. Check the live URL shows no seed data, and that the not-real-money copy is on signup and the stake screen. Check whether an 18+ date-of-birth gate exists (team/research/legal-notes.md D.2/D.4) and report it if missing. Update the gate table in team/STATUS.md with PASS/FAIL, evidence and ET times. Don't change app code.
```

## 6. Final acceptance (Akhil, two real phones)
Follow `team/PRD.md` section 13. Open the link cold, sign up, create a group, dictate AJ vs TJ (expect 65/35), send, have a friend join from the invite and take the other side, settle, then see rivalry 1–0 and a leaderboard with no amounts. No emoji, no bold, no seed data.
