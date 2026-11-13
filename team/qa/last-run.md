# Callit QA e2e last run

**When:** 2026-11-13 09:58:39 America/New_York  
**Base URL:** http://127.0.0.1:3100  
**Viewports:** 390x844, 1280x800 (lifecycle at 390x844)  
**Result:** FAILED — 18 passed, 3 failed, 0 skipped in 225.0s

## Summary

| Status | Step | Title | Time | Detail |
| --- | --- | --- | --- | --- |
| PASS | welcome | Welcome / auth form loads (unauthenticated / redirects) | 813ms | status=200 url=http://127.0.0.1:3100/welcome form=true disclaimer=true |
| PASS | signup-a | Sign up test user A with email + password | 1263ms | signed up QA A qaf3ltwj |
| PASS | cold-start | Fresh user sees 3-5 catalog tiles and taps through to Send (target 3, max 5) | 23954ms | tiles=5 tried=3 chores-dishwasher-unloaded-morning taps=1 ready=true clarify=false; travel-commute-door-to-door taps=1 ready=true clarify=false; fitness-steps-today taps=2 ready=true clarify=false sent |
| PASS | signup-bc | Sign up test users B and C | 2246ms | signed up QA B qaf3ltwj, QA C qaf3ltwj |
| PASS | create-group | User A starts a group | 1365ms | group cmwf3mguy00179q6vub6x9p2w invite=gvmjqs86 |
| PASS | join-group | Users B and C join the group via invite link | 1793ms | B and C joined |
| PASS | nl-create-bet | NL box creates a bet; default stake must be bragging rights | 10711ms | slug=e39zz3x defaultStake=["Bragging rights","QC QA Crew qaf3ltwj"] |
| PASS | inbox-v1 | Header bell and /inbox render; a v1 event creates an inbox item | 2314ms | bell + /inbox (data-testid=inbox) with invited_to_bet row visible |
| PASS | share-link | Share link is not a raw localhost / 127.0.0.1 URL | 1766ms | accepted http://localhost:3100/b/e39zz3x\ | http://localhost:3100/b/e39zz3x/og?v=open-1794581736\; invite-token=yes; APP_URL=http://localhost:3100 |
| PASS | invite-logged-out | R13: logged-out share link, pick a side, sign up over the bet (target 2 taps) | 3037ms | taps=2 lockedIn=true user=QA D qaf3ltwj |
| PASS | invite-signed-in | R13: signed-in visitor on a share link locks a pick in 1 tap | 3242ms | taps=1 locked |
| PASS | non-participant | A non-participant viewing /b/ sees no $ amounts | 521ms | no $ amounts on the public /b/ view |
| PASS | meals-slip | Meals stake against a favorite shows whole units, never fractions | 29085ms | meals slip uses whole units (copy_ok=true) |
| FAIL | privacy-stakes | Logged-out and non-participant viewers of a meals/$ bet get Stakes private and no amounts in HTML/RSC | 13102ms | logged-out HTML leaked: $1, $21, $1, $26; logged-out RSC leaked: $2, $3, $16, $3; signed-in non-participant slip missing "Stakes private"; signed-in non-participant HTML leaked: $1, $21, $1, $26; signed-in non-participan |
| PASS | switch-to-points | Creator sees Switch to points on a lopsided meals bet before anyone picks; non-creator and post-pick do not | 65918ms | creator switch worked on y7gqt8p; non-creator and post-pick hid the offer |
| FAIL | multi-way | A 3+ side bet renders sides and odds and can be taken | 38323ms | locator.click: Timeout 30000ms exceeded. Call log: - waiting for getByRole('button', { name: /(\d+ percent| at [+\-−]?\d+| at even|take )/i }).first() - locator resolved to <button type="button" aria-pressed="false" aria |
| PASS | pick-sides | Two users pick opposite sides and lock in | 4216ms | A and B locked opposite sides |
| PASS | settle-vote | Settle via group vote (propose + confirm) | 12395ms | group vote settled the bet |
| FAIL | profile-privacy | Another user's profile does not show settled totals to a visitor | 2750ms | logged-out: Net by stake amounts visible; logged-out: dollar totals on profile; other-user: Net by stake amounts visible; other-user: dollar totals on profile |
| PASS | invite-locked | R13: a share link on a settled bet shows locked-before-join, no pick | 788ms | locked-before-join, names and sides only |
| PASS | mark-paid | Two-tap mark paid, then Not settled? Undo reverts the balance and any paid badge | 4459ms | two-tap pay + undo, balance reverted; no paid badge was earned on this single mark (Settle-Up Saint needs 5) |

## Features not found in the running app

_None flagged._

## Console errors

- `[welcome]` A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:

- A server/client branch `if (typeof window !== 'undefined')`.
- Variable input such as `Date.now()` or `Math.random()` which changes each time it's called.
- Date formatting in a user's locale which doesn't match the server.
- External changing data without sending a snapshot of it along with the HTML.
- Invalid HTML tag nesting.

It can also happen if the client has a browser extension installed which messes with the HTML before React loaded.

%s%s https://react.dev/link/hydration-mismatch 

  ...
    <InnerScrollHandler scrollRef={{scrollRef:null, ...}} renderTree={{...}}>
      <ErrorBoundary errorComponent={undefined} errorStyles={undefined} errorScripts={undefined}>
        <LoadingBoundary name="welcome/" loading={null}>
          <HTTPAccessFallbackBoundary notFound={undefined} forbidden={undefined} unauthorized={undefined}>
            <RedirectBoundary>
              <RedirectErrorBoundary router={{...}}>
                <InnerLayoutRouter url="/welcome" tree={[...]} params={{}} renderTree={{...}} segmentPath={[...]} ...>
                  <SegmentViewNode type="page" pagePath="welcome/pa...">
                    <SegmentTrieNode>
                    <Welcome>
                      <div className="pt-4">
                        <div>
                        <div>
                        <div className="mt-6">
                          <AuthForm mode="signup" next="/">
                            <form action={function bound dispatchActionState} className="space-y-4 ..." ...>
                              <input
                                type="hidden"
                                name="next"
                                value="/"
-                               style={{caret-color:"transparent"}}
                              >
                              <div>
                              <label className="block">
                                <span>
                                <input
                                  name="username"
                                  value=""
                                  onChange={function onChange}
                                  required={true}
                                  minLength={2}
                                  maxLength={20}
                                  autoComplete="username"
                                  placeholder="e.g. Rishi"
                                  className="mt-1.5 w-full rounded-xl border border-line bg-black/40 px-4 py-3 text-ba..."
-                                 style={{caret-color:"transparent"}}
                                >
                              <label className="block">
                                <span>
                                <input
                                  name="email"
                                  type="email"
                                  value=""
                                  onChange={function onChange}
                                  required={true}
                                  autoComplete="email"
                                  inputMode="email"
                                  placeholder="you@example.com"
                                  className="mt-1.5 w-full rounded-xl border border-line bg-black/40 px-4 py-3 text-ba..."
-                                 style={{caret-color:"transparent"}}
                                >
                              <label className="block">
                                <span>
                                <span className="relative b...">
                                  <input
                                    name="password"
                                    type="password"
                                    required={true}
                                    minLength={8}
                                    maxLength={128}
                                    autoComplete="new-password"
                                    placeholder="8+ characters"
                                    className="mt-1.5 w-full rounded-xl border border-line bg-black/40 px-4 py-3 text-..."
-                                   style={{caret-color:"transparent"}}
                                  >
                                  ...
                              <div>
                                <span>
                                <EmojiPicker name="emoji">
                                  <div className="mt-2 grid ...">
                                    <input
                                      type="hidden"
                                      name="emoji"
                                      value="😎"
-                                     style={{caret-color:"transparent"}}
                                    >
                                    ...
                              ...
                        <div className="mt-6 round...">
                          <p>
                          <div className="mt-3 flex ...">
                            <form action={function demoLoginAction}>
                              <input
                                type="hidden"
                                name="id"
                                value="cmwenk2cn00009qmmwd7hokzk"
-                               style={{caret-color:"transparent"}}
                              >
                              <input
                                type="hidden"
                                name="next"
                                value="/"
-                               style={{caret-color:"transparent"}}
                              >
                              ...
                            <form action={function demoLoginAction}>
                              <input
                                type="hidden"
                                name="id"
                                value="cmwenk2co00019qmm9b7wyh7m"
-                               style={{caret-color:"transparent"}}
                              >
                              <input
                                type="hidden"
                                name="next"
                                value="/"
-                               style={{caret-color:"transparent"}}
                              >
                              ...
                            <form action={function demoLoginAction}>
                              <input
                                type="hidden"
                                name="id"
                                value="cmwenk2cp00029qmm8kp2li6j"
-                               style={{caret-color:"transparent"}}
                              >
                              <input
                                type="hidden"
                                name="next"
                                value="/"
-                               style={{caret-color:"transparent"}}
                              >
                              ...
                            <form action={function demoLoginAction}>
                              <input
                                type="hidden"
                                name="id"
                                value="cmwenk2cq00039qmmr79l7dxs"
-                               style={{caret-color:"transparent"}}
                              >
                              <input
                                type="hidden"
                                name="next"
                                value="/"
-                               style={{caret-color:"transparent"}}
                              >
                              ...
                  ...
                ...
      ...

- `[invite-logged-out]` Failed to load resource: the server responded with a status of 404 (Not Found)

## Page errors

_None collected._

## Failed requests (status >= 400 or network failure)

- `[signup-a]` net::ERR_ABORTED POST http://127.0.0.1:3100/welcome?mode=signup
- `[cold-start]` net::ERR_ABORTED GET http://127.0.0.1:3100/new?t=chores-dishwasher-unloaded-morning&go=1&_rsc=2Md0sTUZcnjCijMr
- `[cold-start]` net::ERR_ABORTED GET http://127.0.0.1:3100/new?t=travel-commute-door-to-door&go=1&_rsc=2Md0sTUZcnjCijMr
- `[cold-start]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/je2fyue?new=1&_rsc=9Getux_p9nqsRF1e
- `[nl-create-bet]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/e39zz3x?new=1&_rsc=9Getux_p9nqsRF1e
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[invite-logged-out]` net::ERR_ABORTED POST http://127.0.0.1:3100/b/e39zz3x?in=1
- `[meals-slip]` net::ERR_ABORTED POST http://127.0.0.1:3100/new
- `[meals-slip]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/68ru47c?new=1&_rsc=9Getux_p9nqsRF1e
- `[switch-to-points]` net::ERR_ABORTED POST http://127.0.0.1:3100/new
- `[switch-to-points]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/y7gqt8p?new=1&_rsc=9Getux_p9nqsRF1e
- `[switch-to-points]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/y7gqt8p?new=1&_rsc=sc5fTARvRBm9I6o4
- `[switch-to-points]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/emmhmap?new=1&_rsc=9Getux_p9nqsRF1e
- `[settle-vote]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/e39zz3x?_rsc=Z4DXhJ7qSnAoV-If
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/%5Bturbopack%5D_browser_dev_hmr-client_hmr-client_ts_1mojsayzyj2p6._.js
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Ae39zz3x
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/icon.svg?icon.3hty3bt0jpio6.svg

## Fixtures

- Users: {"a":{"username":"QA A qaf3ltwj","email":"qa-a-qaf3ltwj@example.com"},"b":{"username":"QA B qaf3ltwj","email":"qa-b-qaf3ltwj@example.com"},"c":{"username":"QA C qaf3ltwj","email":"qa-c-qaf3ltwj@example.com"},"d":{"username":"QA D qaf3ltwj","email":"qa-d-qaf3ltwj@example.com"},"e":{"username":"QA E qaf3ltwj","email":"qa-e-qaf3ltwj@example.com"}}
- Group: {"id":"cmwf3mguy00179q6vub6x9p2w","name":"QA Crew qaf3ltwj","inviteCode":"gvmjqs86"}
- Bet: {"slug":"e39zz3x"}

Screenshots: `team/shots/qa-<step>-<size>.png`
JSON report: `team/qa/last-run.json`
