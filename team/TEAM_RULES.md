# How the Callit team works

- Code: /workspace/callit on the shared box (git repo). Founder's Mac copy is synced by cbet; don't touch the Mac.
- Coding/writing goes through the `claude` CLI on the box (Akhil's rule: Claude for writing and coding, never Codex). Run it from /workspace/callit, e.g. `claude -p "<task>" --dangerously-skip-permissions`.
- Design work should use Akhil's design skills (copied into ~/.claude/skills on the box): frontend-design, design-taste-frontend, high-end-visual-design, emil-design-eng, impeccable, polish, animate, delight, bolder, critique, gsap-*, etc. Tell Claude to use them.
- ONE writer at a time: before running Claude on the repo, take the lock: `mkdir /workspace/callit/team/.lock 2>/dev/null` (fails if held). Write your name into .lock/owner. Release with `rm -rf /workspace/callit/team/.lock` when done. If the lock is held, wait or post your request in the group for cbet.
- Every change: create a branch-free commit on main with a clear message; `npm run build` and `npm test` must pass before you release the lock.
- Run the app for review with `PORT=3100 npm run dev` (box) and screenshot it with a headless browser (playwright is fine) at 390x844 and 1280x800. Save shots in /workspace/callit/team/shots/.
- Post short updates to the group: what you changed, what you found, what's next. No spam.
- Status board: /workspace/callit/team/STATUS.md (PM owns it).
- Only cbet messages Akhil. Nobody sends emails/messages outside, spends money, or deploys publicly without Akhil.
- Privacy: any new public or share page (anything a logged-out or non-participant viewer can open, its OG image, or JSON it fetches) must be added to `lib/public-surfaces.ts`. `tests/privacy-sweep.test.ts` (part of `npm test`) builds the app, runs `next start` on port 3440 and fails if any listed surface shows a "$", a stake, a Pick.net or an IOU amount in its HTML, RSC payload, JSON or OG card text.
