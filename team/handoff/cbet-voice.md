# cbet voice-bet handoff (Fri Nov 13 2026, 1:22 PM ET)

## State
- Branch `voice-bet`, worktree /workspace/callit-voice, cut from 5755e53. WIP commit 6908ede (Claude run killed mid-pass, NOT built or tested, NOT merged):
  lib/voice/{types,fallback,odds,ai,normalize,bet}.ts, app/api/voice-bet/route.ts, app/api/transcribe/route.ts, lib/ai/openai.ts (+27).
  No UI yet: /new still shows the old Wizard. No tests yet.
- Worktree has its own .env/.env.local (gitignored), symlinked node_modules, a copy of prisma/dev.db.
- Live prod build: /workspace/callit-live (main @5755e53, own node_modules, own empty prisma/live.db, migrations applied, no seed), `next start` on :3300 (log /tmp/callit-live-3300.log).
- PUBLIC LINK NOT LIVE: the box egress only passes HTTP(S) via a proxy. cloudflared QUIC and http2 (7844) fail, and ssh (localhost.run) and tunnelmole (8083) are refused. Options: Vercel + Postgres (needs Akhil's account), or run `cloudflared tunnel --url http://localhost:3000` on Akhil's Mac (needs his approval). After the URL exists, set NEXT_PUBLIC_APP_URL to it and rebuild (it's baked in at build time).

## Contracts to follow
- team/research/voice-to-bet-spec.md (on main at d0c221e): output shape, chance 0..1, Laplace (w+1)/(n+2), disadvantage modifier shrink p' = 0.5 + (p-0.5)*0.6 (AJ 8/10 -> 0.75 -> 0.65), advantage inverse, clip (0.02,0.98).
- team/research/voice-evals.md (15 cases, eval-067..081), team/research/bet-types.json (35 templates, 9 pills).
- Design's presentational contract: design-d9 commit 5fd1394, components/create/types.ts (CreateDraft). Add a pure adapter from the spec's shape to CreateDraft.
- Product's gates for the public link: the key stays server-side; voice, transcribe, odds and parse need sign-in, 20 calls per user per hour, and a global daily cap; no seed data; invite works from a cold phone; the not-real-money disclaimer shows on signup and on stake screens; the URL goes in STATUS.md.
- Akhil's fix: the FC 26 career tile (lib/bet-catalog.json `fc26-career-match`) uses "Brighton" as a side. Clubs are labels, so make it me (Brighton) vs a friend.

## Remaining steps (run in /workspace/callit-voice)
1. `git rebase main` (pick up d0c221e), then:
claude -p "In /workspace/callit-voice (branch voice-bet) finish the WIP commit 6908ede. Read team/NORTH_STAR.md, TEAM_RULES.md, team/research/voice-to-bet-spec.md, voice-evals.md, bet-types.json, and Design's contract via 'git show design-d9:components/create/types.ts'. Make lib/voice/* emit exactly the spec's shape and math (Laplace, modifier shrink 0.6, clip 0.02..0.98), add lib/voice/to-create-draft.ts mapping to CreateDraft, and make lib/voice/fallback.ts pass all 15 voice-evals cases exactly as Vitest tests (tests/voice-evals.test.ts) plus odds and parlay math tests. /api/voice-bet and /api/transcribe (gpt-4o-mini-transcribe) must require sign-in, allow 20 calls per user per hour, and enforce a global daily cap. Apply the same to /api/parse and /api/odds. gpt-5-nano Responses API with structured output, no web search, ~12s timeout, rules fallback on any failure. Fix lib/bet-catalog.json fc26-career-match so people are the sides and Brighton is only a club label. npm run lint, npm test, npm run build must pass. Commit. Never print or commit secrets." --dangerously-skip-permissions
2. UI (after Design's D9 components land on main, or with minimal local ones):
claude -p "In /workspace/callit-voice wire /new to the voice-to-bet flow: small bet-type pills from team/research/bet-types.json replacing the big template blocks; a mic (useSpeech, MediaRecorder -> /api/transcribe fallback) plus a typed field; labeled sections Bet / Who / Chances / Lines / Stake filled from /api/voice-bet via lib/voice/to-create-draft.ts using Design's components/create/* props; follow-up chips that re-price; a chance slider with American odds; line pills with dictated count props; a parlay of selected lines (product of probabilities). Post through the existing createBetAction. Show the not-real-money disclaimer on the stake. No emojis, no bold. Register any public page in lib/public-surfaces.ts. Playwright smoke at 390x844 for Akhil's two examples (3 of 10 -> 0.333/0.667; AJ 8/10 one foot -> 0.65/0.35), with screenshots in team/shots/. Lint, test and build green; commit." --dangerously-skip-permissions
3. Merge under the lock: mkdir team/.lock && echo cbet > team/.lock/owner; in /workspace/callit run git merge voice-bet, npm test, npm run build; restart 3100; rm -rf team/.lock.
4. Live: cd /workspace/callit-live && git checkout --detach main && npm run build && restart `PORT=3300 npm start`. A public URL needs the hosting decision above.
