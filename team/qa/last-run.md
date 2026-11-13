# Callit QA e2e last run

**When:** 2026-11-13 12:54:20 America/New_York  
**Base URL:** http://127.0.0.1:3100  
**Viewports:** 390x844, 1280x800 (lifecycle at 390x844)  
**Result:** FAILED — 44 passed, 7 failed, 0 skipped in 515.0s

## Summary

| Status | Step | Title | Time | Detail |
| --- | --- | --- | --- | --- |
| PASS | welcome | Welcome / auth form loads (unauthenticated / redirects) | 1275ms | status=200 url=http://127.0.0.1:3100/welcome form=true disclaimer=true |
| PASS | signup-a | Sign up test user A with email + password | 1238ms | signed up QA A qaf9pjh0 |
| PASS | empty-states | Empty states for a fresh user (home, rivals, groups, badges) | 1295ms | empty states ok: empty-home, empty-rivals, empty-groups, empty-badges |
| PASS | cold-start | Fresh user sees 3-5 catalog tiles and taps through to Send (target 3, max 5) | 30663ms | tiles=5 tried=3 chores-dishwasher-unloaded-morning taps=1 ready=true clarify=false off-slate; work-slack-reply-time taps=1 ready=true clarify=false; eat-burrito-speed taps=2 ready=true clarify=false sent |
| PASS | signup-bc | Sign up test users B and C | 2299ms | signed up QA B qaf9pjh0, QA C qaf9pjh0 |
| PASS | signin-a | Sign out and sign back in as user A | 1847ms | sign out + sign in ok |
| PASS | settings-toggles | Settings push switches toggle and persist across a reload | 2345ms | toggled 3 switches, first _R_79bn5rjlb_-invited_to_bet-label true→false and persisted |
| PASS | auth-takeover | Legacy session and username reuse must not sign you in as someone else | 3482ms | existing-username:blocked (alert="") | legacy-or-invalid-cookie:rejected url=http://127.0.0.1:3100/welcome | passwordless-username-form:absent demo-continue-as:dev-only visible |
| PASS | legal | Legal pages include not-real-money copy | 970ms | /terms, /privacy, footer disclaimer ok |
| PASS | not-found | 404 page for a missing route | 461ms | 404 page ok (http 404) |
| PASS | error-page | GET /__qa/throw shows the designed 500 with no stack or secrets | 638ms | error page ok (http 500) |
| PASS | create-group | User A starts a group | 937ms | group cmwf9qka000mt9qbk2oqxplz8 invite=mzjuaqmr |
| PASS | join-group | Users B and C join the group via invite link | 1862ms | B and C joined |
| PASS | nl-create-bet | NL box creates a bet; default stake must be bragging rights | 12982ms | slug=3ecyt7n defaultStake=["Bragging rights","QC QA Crew qaf9pjh0"] |
| PASS | fc26-clubs | FC 26 north-star prompt: sides are people, a winner market, clubs are labels | 5587ms | people=true winner=true clubsAsLabels=true sideBtns=2 |
| PASS | inbox-v1 | Header bell and /inbox render; a v1 event creates an inbox item | 2128ms | bell + /inbox (data-testid=inbox) with invited_to_bet row visible |
| PASS | share-link | Share link is not a raw localhost / 127.0.0.1 URL | 1619ms | accepted http://localhost:3100/b/3ecyt7n\ | http://localhost:3100/b/3ecyt7n/og?v=open-1794592007\; invite-token=yes; APP_URL=http://localhost:3100 |
| PASS | invite-logged-out | R13: logged-out share link, pick a side, sign up over the bet (target 2 taps) | 3077ms | taps=2 lockedIn=true user=QA D qaf9pjh0 |
| PASS | invite-signed-in | R13: signed-in visitor on a share link locks a pick in 1 tap | 2692ms | taps=1 locked |
| PASS | non-participant | A non-participant viewing /b/ sees no $ amounts | 591ms | no $ amounts on the public /b/ view |
| PASS | share-meta | /b/ and the og image have no $; theme-color and noindex; robots allows /b/ and /join/ | 763ms | theme=#0a0b0d noindex ok; og image/png; robots allows /b/ and /join/ |
| PASS | meals-slip | Meals stake against a favorite shows whole units, never fractions | 27572ms | meals slip uses whole units (copy_ok=true) |
| FAIL | privacy-stakes | Logged-out and non-participant viewers of a meals/$ bet get Stakes private and no amounts in HTML/RSC | 17519ms | group-member slip showed meal amounts (member is not on this bet) |
| PASS | feed-known-only | A fresh user with no groups does not see strangers' joins on the feed | 1070ms | feed has no strangers' joins for a user with no groups |
| PASS | switch-to-points | Creator sees Switch to points on a lopsided meals bet before anyone picks; non-creator and post-pick do not | 60014ms | creator switch worked on 9yxrbfe; non-creator and post-pick hid the offer |
| PASS | multi-way | A 3+ side bet renders sides and odds and can be taken | 11073ms | slug=tg4erpf sides=6 previewNames=3 locked |
| PASS | pick-sides | Two users pick opposite sides and lock in | 3512ms | A and B locked opposite sides |
| PASS | live-odds | Live odds move after picks | 580ms | movement visible (before=+106 afterB=+105) |
| PASS | propose-accept | B proposes a line; A (creator) accepts | 47139ms | approved QA airball qaf9pjh0 |
| PASS | withdraw-line | Proposer can withdraw a pending line; non-proposer cannot | 33652ms | proposer withdraw works; non-proposer has no button |
| PASS | counter-line | Counter a pending line (prefills propose sheet, replaces original) | 46845ms | counter sheet opened on pending QA counter qaf9pjh0 |
| PASS | settle-vote | Settle via group vote (propose + confirm) | 12847ms | group vote settled the bet |
| FAIL | lead-moment | Winner gets a lead moment ~1.4s after the result, with Share and Done | 11087ms | No lead moment on the settled bet page for A or B (A cele=You called it B cele=You called it) |
| PASS | lead-moment-replay | Lead moment plays once; reload and a new context as the same user do not replay | 7780ms | no replay on reload or new context |
| FAIL | lead-moment-loser | The losing side gets no full-screen moment, only a quiet line on the rivalry page | 4831ms | could not open rivalry page as the loser; rivalry page had no quiet lead line. text=Skip to contentCallitHomeFeedCall itRivalsGroupsCallit4QA B qaf9pjh0QRivalsYou vs each friend: your record when you took opposite sides, |
| FAIL | lead-moment-series | Comeback takes the lead (rolling score, Share/Done); 3-streak with reduced motion is a fade | 55874ms | took-the-lead moment did not appear for the comeback winner |
| PASS | h2h-multiway | A third person winning a multi-way bet does not change the A-vs-B record; a 2-way A win does, on both sides | 46022ms | before A 0-3 B 3-0; after C-win unchanged 0-3; after 2-way A 1-3 B 3-1 |
| PASS | rivalry-share-link | Share mints a long /r token; logged-out page and cards are record-only; revoke 404s all three sizes | 6255ms | token=XPJR42Os0fVQdKhfktfOPw minted, logged-out ok, revoked 404 |
| PASS | p3-settings-rivalry | Settings footer spacing and wrapping at 390; rivalry History clears the tab bar | 2219ms | settings footer spaced; descriptions wrap; History clears the tab bar |
| PASS | profile-privacy | Another user's profile does not show settled totals to a visitor | 2314ms | profile /u/QA%20A%20qaf9pjh0 hides settled totals from visitors |
| PASS | invite-locked | R13: a share link on a settled bet shows locked-before-join, no pick | 761ms | locked-before-join, names and sides only |
| PASS | confetti-once | Celebration animation fires once; the You called it headline may stay | 3201ms | headlineStay=true keys=callit:celebrated:win:cmwf9qb8t00m89qbk5i8wz4ik:cmwf9qv3p00ng9qbktdb4xa5n:2026-11-13T17:51:24.304Z canvas=1 no re-claim |
| FAIL | mark-paid | Two-tap mark paid, then Not settled? Undo reverts the balance and any paid badge | 13775ms | No Mark paid button after settlement (need a money/meals/cents IOU visible to a party) |
| FAIL | home-ledger | Home ledger stack: one row per friend and per group, open IOUs on top, Settle up | 2248ms | friend rows present but no Settle up (expected after a settled money IOU) |
| FAIL | reopen-blocked | Reopen bet is blocked once any debt is marked paid | 1850ms | Reopen bet was still clickable after paid; result unclear |
| PASS | rivalry | Rivalry page shows a head-to-head record | 2857ms | scoreboard + history; rematch opened /new (q=QA A qaf9pjh0 vs QA B qaf9pjh0, who wins the h2h two-way) |
| PASS | leaderboard | Group leaderboard lists members after the settled bet | 1454ms | group leaderboard ok, no money/stake amounts in the board (W-L / win% only in this run) |
| PASS | badges | Badges page lists the catalog and any unlocks | 454ms | badges page ok |
| PASS | suggestions | Suggestions appear on home or /new, or the API returns a list | 1043ms | ui=true api=200 count=4 |
| PASS | wrapped | Wrapped recap renders for the user (and group if present) | 4023ms | wrapped in-app + public share / OG have no $ |
| PASS | desktop-screens | Revisit key screens at the second viewport and collect shots / console errors | 5743ms | screenshots at 1280x800, including 1280 right column and bet side panel |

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

- `[empty-states]` A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:

- A server/client branch `if (typeof window !== 'undefined')`.
- Variable input such as `Date.now()` or `Math.random()` which changes each time it's called.
- Date formatting in a user's locale which doesn't match the server.
- External changing data without sending a snapshot of it along with the HTML.
- Invalid HTML tag nesting.

It can also happen if the client has a browser extension installed which messes with the HTML before React loaded.

%s%s https://react.dev/link/hydration-mismatch 

  ...
    <RenderFromTemplateContext>
      <ScrollHandler renderTree={{...}}>
        <InnerScrollHandler scrollRef={{scrollRef:null, ...}} renderTree={{...}}>
          <ErrorBoundary errorComponent={undefined} errorStyles={undefined} errorScripts={undefined}>
            <LoadingBoundary name="groups/" loading={null}>
              <HTTPAccessFallbackBoundary notFound={undefined} forbidden={undefined} unauthorized={undefined}>
                <RedirectBoundary>
                  <RedirectErrorBoundary router={{...}}>
                    <InnerLayoutRouter url="/groups" tree={[...]} params={{}} renderTree={{...}} segmentPath={[...]} ...>
                      <SegmentViewNode type="page" pagePath="groups/pag...">
                        <SegmentTrieNode>
                        <Groups>
                          <div>
                            <h1>
                            <p>
                            <div>
                            <div>
                            <form action={function createGroupAction} className="space-y-3 ...">
                              <input
                                name="name"
                                required={true}
                                minLength={2}
                                maxLength={40}
                                placeholder="Sunday Run Club"
                                className="w-full rounded-xl border border-line bg-black/40 px-4 py-3 font-semibold ou..."
-                               style={{caret-color:"transparent"}}
                              >
                              <EmojiPicker name="emoji" initial="🏆" options={[...]}>
                                <div className="mt-2 grid ...">
                                  <input
                                    type="hidden"
                                    name="emoji"
                                    value="🏆"
-                                   style={{caret-color:"transparent"}}
                                  >
                                  ...
                              ...
                      ...
                    ...
          ...

- `[legal]` A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:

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

- `[not-found]` Failed to load resource: the server responded with a status of 404 (Not Found)
- `[error-page]` Failed to load resource: the server responded with a status of 500 (Internal Server Error)
- `[error-page]` %o

%s Error: QA: deliberate server error from /__qa/throw
    at QaThrow (about://React/Server/file:///workspace/callit/.next/dev/server/chunks/ssr/%5Broot-of-the-server%5D__1ojfj0mozezlw._.js?0:32:11)
    at resolveErrorDev (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2029:105)
    at processFullStringRow (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2548:29)
    at processFullBinaryRow (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2507:9)
    at processBinaryChunk (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2614:221)
    at progress (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2801:13) The above error occurred in the <QaThrow> component. It was handled by the <ErrorBoundaryHandler> error boundary.
- `[error-page]` Error: QA: deliberate server error from /__qa/throw
    at QaThrow (about://React/Server/file:///workspace/callit/.next/dev/server/chunks/ssr/%5Broot-of-the-server%5D__1ojfj0mozezlw._.js?0:32:11)
    at resolveErrorDev (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2029:105)
    at processFullStringRow (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2548:29)
    at processFullBinaryRow (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2507:9)
    at processBinaryChunk (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2614:221)
    at progress (http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_compiled_react-server-dom-turbopack_164kp-67asdr9._.js:2801:13)
- `[invite-logged-out]` Failed to load resource: the server responded with a status of 404 (Not Found)
- `[rivalry-share-link]` Failed to load resource: the server responded with a status of 404 (Not Found)
- `[suggestions]` A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:

- A server/client branch `if (typeof window !== 'undefined')`.
- Variable input such as `Date.now()` or `Math.random()` which changes each time it's called.
- Date formatting in a user's locale which doesn't match the server.
- External changing data without sending a snapshot of it along with the HTML.
- Invalid HTML tag nesting.

It can also happen if the client has a browser extension installed which messes with the HTML before React loaded.

%s%s https://react.dev/link/hydration-mismatch 

  ...
    <HTTPAccessFallbackBoundary notFound={<SegmentViewNode>} forbidden={undefined} unauthorized={undefined}>
      <HTTPAccessFallbackErrorBoundary pathname="/" notFound={<SegmentViewNode>} forbidden={undefined} ...>
        <RedirectBoundary>
          <RedirectErrorBoundary router={{...}}>
            <InnerLayoutRouter url="/" tree={[...]} params={{}} renderTree={{...}} segmentPath={[...]} ...>
              <SegmentViewNode type="page" pagePath="page.tsx">
                <SegmentTrieNode>
                <Home>
                  <div className="bleed-desktop">
                    <Live>
                    <Suspense>
                    <h1>
                    <div className="lg:grid lg...">
                      <div className="min-w-0">
                        <HomeComposer>
                          <div>
                            <Form action="/new" className="flex h-14 ...">
                              <form action="/new" className="flex h-14 ..." ref={function} onSubmit={function onSubmit}>
                                <input
                                  type="hidden"
                                  name="go"
                                  value="1"
-                                 style={{caret-color:"transparent"}}
                                >
                                <label>
                                <input
                                  ref={{current:null}}
                                  id="home-composer"
                                  name="q"
                                  value=""
                                  onChange={function onChange}
                                  required={true}
                                  minLength={3}
                                  maxLength={280}
                                  autoComplete="off"
                                  enterKeyHint="go"
                                  placeholder={"What's the line today?"}
                                  className="title-md min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-2"
-                                 style={{caret-color:"transparent"}}
                                >
                                ...
                            ...
                        ...
                      ...
              ...
            ...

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
        <Wizard me="QA A qaf9pjh0" friends={[...]} groups={[...]} groupMates={{...}} aiEnabled={true} suggestions={[...]} ...>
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
                              placeholder={"What's the line today?"}
                              className="block w-full resize-none rounded-[10px] border border-line bg-surface-2 pb-9 ..."
-                             style={{caret-color:"transparent"}}
                            >
                            ...
                          <div>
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

- `[cold-start]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/xn5kb2u?new=1&_rsc=9Getux_p9nqsRF1e
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/%5Bturbopack%5D_browser_dev_hmr-client_hmr-client_ts_1mojsayzyj2p6._.js
- `[error-page]` 500 GET http://127.0.0.1:3100/__qa/throw
- `[nl-create-bet]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/3ecyt7n?new=1&_rsc=9Getux_p9nqsRF1e
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[invite-signed-in]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/3ecyt7n?s=5oyetJbnUM61F3VD5foKfn7R&_rsc=DtuR00IcMfGsaS7l
- `[meals-slip]` net::ERR_ABORTED POST http://127.0.0.1:3100/new
- `[privacy-stakes]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[privacy-stakes]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[privacy-stakes]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[switch-to-points]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/9yxrbfe?new=1&_rsc=9Getux_p9nqsRF1e
- `[switch-to-points]` net::ERR_ABORTED POST http://127.0.0.1:3100/b/9yxrbfe?new=1
- `[switch-to-points]` net::ERR_ABORTED POST http://127.0.0.1:3100/new
- `[switch-to-points]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/b4ha4bq?new=1&_rsc=9Getux_p9nqsRF1e
- `[multi-way]` net::ERR_ABORTED POST http://127.0.0.1:3100/b/tg4erpf?new=1
- `[multi-way]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/tg4erpf?new=1&_rsc=Tx0fxEUQuKqirxCf
- `[propose-accept]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3A3ecyt7n
- `[lead-moment-replay]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3A3ecyt7n
- `[lead-moment-loser]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3A3ecyt7n
- `[h2h-multiway]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9qb8t00m89qbk5i8wz4ik?_rsc=533GfEZimHspBQ4_
- `[h2h-multiway]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9plof00l99qbkxitumleb?_rsc=533GfEZimHspBQ4_
- `[h2h-multiway]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9qb8t00m89qbk5i8wz4ik?_rsc=533GfEZimHspBQ4_
- `[h2h-multiway]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9plof00l99qbkxitumleb?_rsc=533GfEZimHspBQ4_
- `[h2h-multiway]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9qb8t00m89qbk5i8wz4ik?_rsc=533GfEZimHspBQ4_
- `[h2h-multiway]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9plof00l99qbkxitumleb?_rsc=533GfEZimHspBQ4_
- `[h2h-multiway]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9qb8t00m89qbk5i8wz4ik?_rsc=533GfEZimHspBQ4_
- `[h2h-multiway]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9plof00l99qbkxitumleb?_rsc=533GfEZimHspBQ4_
- `[rivalry-share-link]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9qb8t00m89qbk5i8wz4ik?_rsc=533GfEZimHspBQ4_
- `[rivalry-share-link]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9plof00l99qbkxitumleb?_rsc=533GfEZimHspBQ4_
- `[rivalry-share-link]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9plof00l99qbkxitumleb?_rsc=z_A_3eR-1a2bNEYw
- `[rivalry-share-link]` 404 GET http://127.0.0.1:3100/r/XPJR42Os0fVQdKhfktfOPw
- `[p3-settings-rivalry]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9qb8t00m89qbk5i8wz4ik?_rsc=533GfEZimHspBQ4_
- `[confetti-once]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3A3ecyt7n
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/%5Bturbopack%5D_browser_dev_hmr-client_hmr-client_ts_1mojsayzyj2p6._.js
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9qb8t00m89qbk5i8wz4ik?_rsc=533GfEZimHspBQ4_
- `[rivalry]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf9qb8t00m89qbk5i8wz4ik?_rsc=533GfEZimHspBQ4_
- `[rivalry]` net::ERR_ABORTED GET http://127.0.0.1:3100/new?q=QA%20A%20qaf9pjh0%20vs%20QA%20B%20qaf9pjh0%2C%20who%20wins%20the%20h2h%20two-way&_rsc=CsmAn4ZDBlV6BS07
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed

## Fixtures

- Users: {"a":{"username":"QA A qaf9pjh0","email":"qa-a-qaf9pjh0@example.com"},"b":{"username":"QA B qaf9pjh0","email":"qa-b-qaf9pjh0@example.com"},"c":{"username":"QA C qaf9pjh0","email":"qa-c-qaf9pjh0@example.com"},"d":{"username":"QA D qaf9pjh0","email":"qa-d-qaf9pjh0@example.com"},"e":{"username":"QA E qaf9pjh0","email":"qa-e-qaf9pjh0@example.com"},"f":{"username":"QA F qaf9pjh0","email":"qa-f-qaf9pjh0@example.com"}}
- Group: {"id":"cmwf9qka000mt9qbk2oqxplz8","name":"QA Crew qaf9pjh0","inviteCode":"mzjuaqmr"}
- Bet: {"slug":"3ecyt7n"}

Screenshots: `team/shots/qa-<step>-<size>.png`
JSON report: `team/qa/last-run.json`
