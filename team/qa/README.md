# Callit Product QA harness

Scripts live here so they do not touch app code or take `team/.lock`. Playwright is installed in `team/qa/node_modules` (not the app `package.json`).

The running app is expected at `http://127.0.0.1:3100`. These scripts will **not** start or restart the dev server.

## End-to-end (`e2e.mjs`)

```bash
node team/qa/e2e.mjs
node team/qa/e2e.mjs --limit 3          # selector dry run (first N steps)
node team/qa/e2e.mjs --only welcome,signup-a
node team/qa/e2e.mjs --size 390         # or 1280
node team/qa/e2e.mjs --headed
node team/qa/e2e.mjs --list
node team/qa/e2e.mjs --from nl-create-bet
node team/qa/e2e.mjs --prod-url-check   # require NEXT_PUBLIC_APP_URL to be a public (non-loopback) origin
```

`BASE_URL` defaults to `http://127.0.0.1:3100`. Each check is independent (a failure does not abort the run). Screenshots go to `team/shots/qa-<step>-<size>.png`. The report is `team/qa/last-run.md` plus `last-run.json` (the JSON files are gitignored; keep the markdown reports). Share-link accepts a URL whose origin equals `NEXT_PUBLIC_APP_URL` and whose path is `/b/<slug>`, including a localhost origin in local dev. Use `--prod-url-check` to fail when that env var is missing or still a loopback host.

Lifecycle checks run at 390×844; key screens are revisited at 1280×800. Auth is the real email + password flow (`callit_session`). The script also asserts that a leftover `callit_uid` cookie, an invalid session token, and signing up with an existing username do not take over an account.

## AI eval (`eval.mjs`)

Scores `team/research/ai-eval-set.json` (62 prompts) against the rubric in `ai-eval-set.md`.

```bash
node team/qa/eval.mjs --limit 3         # smoke a few cases
node team/qa/eval.mjs                   # full 62 — spends OpenAI tokens; wait for Product's go
node team/qa/eval.mjs --mode http       # POST /api/parse as a signed-in test user
node team/qa/eval.mjs --respect-limits  # count direct-mode calls against AI_DAILY_LIMIT
```

Default mode is `direct`: re-execs under the repo's `tsx` with a `server-only` stub and calls `parseBet` with the eval set context (speaker Akhil, friends AJ/Rishi/TJ/Maya/Jordan). Direct mode leaves `userId` null so a 62-case run is not cut off by the 25/day cap. HTTP mode is paced under the 20/min `/api/parse` limit.

Ship bar: average ≥ 8.0, zero hard fails, refuse-case average ≥ 9.0. Report: `team/qa/eval-last.md` and `eval-last.json`.
