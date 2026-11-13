# Callit QA e2e last run

**When:** 2026-11-13 05:08:52 America/New_York  
**Base URL:** http://127.0.0.1:3100  
**Viewports:** 390x844, 1280x800 (lifecycle at 390x844)  
**Result:** FAILED — 12 passed, 4 failed, 2 skipped in 43.7s

## Summary

| Status | Step | Title | Time | Detail |
| --- | --- | --- | --- | --- |
| PASS | restore-session | Sign back in as fixture users (resume) | 2596ms | signed in QA A qaetaw3i, QA B qaetaw3i, QA C qaetaw3i |
| PASS | nl-create-bet | NL box creates a bet; default stake must be bragging rights | 11897ms | slug=3v9qpbw defaultStake=["Bragging rights","QC QA Crew qaetaw3i"] |
| PASS | share-link | Share link is not a raw localhost / 127.0.0.1 URL | 1521ms | accepted http://localhost:3100/b/3v9qpbw\ | http://localhost:3100/b/3v9qpbw/og?v=open-1794564503\; APP_URL=http://localhost:3100 |
| PASS | pick-sides | Two users pick opposite sides and lock in | 3473ms | A and B locked opposite sides |
| PASS | live-odds | Live odds move after picks | 437ms | movement visible (before=+200 afterB=+133) |
| FAIL | propose-accept | B proposes a line; A (creator) accepts | 465ms | Add your own line button not found |
| SKIP | withdraw-line | Proposer can withdraw a pending line; non-proposer cannot | 375ms | propose UI missing |
| SKIP | counter-line | Counter a pending line (prefills propose sheet, replaces original) | 399ms | propose UI missing |
| FAIL | settle-vote | Settle via group vote (propose + confirm) | 429ms | No settle / propose-the-result button for a participant |
| FAIL | confetti-once | Celebration plays once on a settled win, not again on revisit | 5237ms | locator.waitFor: Timeout 5000ms exceeded. Call log: - waiting for getByText(/you called it/i) to be visible at /workspace/callit/team/qa/e2e.mjs:1081:42 at async Runner.check (/workspace/callit/team/qa/e2e.mjs:262:23) at |
| FAIL | mark-paid | Mark paid, and unmark within 24h only by the marker | 1138ms | No Mark paid button after settlement (need a money/meals/cents IOU visible to a party) |
| PASS | reopen-blocked | Reopen is blocked once any debt is marked paid | 526ms | Reopen control hidden after paid (canReopen=false) |
| PASS | rivalry | Rivalry page shows a head-to-head record | 571ms | rivalry scoreboard visible |
| PASS | leaderboard | Group leaderboard lists members after the settled bet | 529ms | group leaderboard ok |
| PASS | badges | Badges page lists the catalog and any unlocks | 411ms | badges page ok |
| PASS | suggestions | Suggestions appear on home or /new, or the API returns a list | 6868ms | ui=true api=200 count=4 |
| PASS | wrapped | Wrapped recap renders for the user (and group if present) | 1843ms | wrapped ok |
| PASS | desktop-screens | Revisit key screens at the second viewport and collect shots / console errors | 4650ms | screenshots at 1280x800 |

## Features not found in the running app

- propose-line UI

## Console errors

- `[suggestions]` A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:

- A server/client branch `if (typeof window !== 'undefined')`.
- Variable input such as `Date.now()` or `Math.random()` which changes each time it's called.
- Date formatting in a user's locale which doesn't match the server.
- External changing data without sending a snapshot of it along with the HTML.
- Invalid HTML tag nesting.

It can also happen if the client has a browser extension installed which messes with the HTML before React loaded.

%s%s https://react.dev/link/hydration-mismatch 

  ...
    <SegmentViewNode type="page" pagePath="new/page.tsx">
      <SegmentTrieNode>
      <NewBet>
        <Wizard me="QA A qaetaw3i" friends={[...]} groups={[...]} aiEnabled={true} suggestions={[...]}>
          <div>
            <div>
            <AnimatePresence mode="wait" custom={1} initial={false}>
              <PresenceChild isPresent={true} initial={false} custom={1} presenceAffectsLayout={true} mode="wait" ...>
                <PopChild pop={false} isPresent={true} anchorX="left" anchorY="top" root={undefined} popNode={{...}}>
                  <PopChildMeasure isPresent={true} getElement={function getElement} sizeRef={{...}} pop={false}>
                    <motion.div custom={1} initial={{opacity:0,x:40}} animate={{opacity:1,x:0}} exit={{opacity:0,x:-40}} ...>
                      <div style={{opacity:1, ...}} ref={function useMotionRef.useCallback}>
                        <div>
                          <h1>
                          <p>
                          <div className="relative mt-4">
                            <textarea
                              id="bet-text"
                              ref={{current:null}}
                              value=""
                              onChange={function onChange}
                              onKeyDown={function onKeyDown}
                              rows={3}
                              maxLength={280}
                              aria-label={"What's the line today?"}
                              placeholder="QA B qaetaw3i vs QA A qaetaw3i, who eats a burrito faster"
                              className="w-full resize-none rounded-[10px] border border-line bg-surface-2 px-4 py-3.5..."
-                             style={{caret-color:"transparent"}}
                            >
                            ...
                          <div>
                          <label className="mt-4 flex ...">
                            <span>
                            <input
                              type="checkbox"
                              checked={true}
                              onChange={function onChange}
                              className="h-5 w-5 accent-[var(--color-ink)]"
-                             style={{caret-color:"transparent"}}
                            >
                          ...
                          ...
    ...


## Page errors

_None collected._

## Failed requests (status >= 400 or network failure)

- `[nl-create-bet]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/3v9qpbw?new=1&_rsc=9Getux_p9nqsRF1e
- `[pick-sides]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/3v9qpbw?_rsc=xqFPIcFDbJHZyNbv
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/%5Bturbopack%5D_browser_dev_hmr-client_hmr-client_ts_1mojsayzyj2p6._.js
- `[rivalry]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwetb0m400ln9qbkobq6sr1f?_rsc=533GfEZimHspBQ4_
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3A3v9qpbw
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=group%3Acmwetb6l900md9qbkjb0nqmne

## Fixtures

- Users: {"a":{"username":"QA A qaetaw3i","email":"qa-a-qaetaw3i@example.com"},"b":{"username":"QA B qaetaw3i","email":"qa-b-qaetaw3i@example.com"},"c":{"username":"QA C qaetaw3i","email":"qa-c-qaetaw3i@example.com"}}
- Group: {"id":"cmwetb6l900md9qbkjb0nqmne","name":"QA Crew qaetaw3i","inviteCode":"yn6m4357"}
- Bet: {"slug":"3v9qpbw"}

Screenshots: `team/shots/qa-<step>-<size>.png`
JSON report: `team/qa/last-run.json`
