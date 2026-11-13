# Callit QA e2e last run

**When:** 2026-11-13 12:05:03 America/New_York  
**Base URL:** http://127.0.0.1:3100  
**Viewports:** 390x844, 1280x800 (lifecycle at 390x844)  
**Result:** FAILED — 41 passed, 3 failed, 0 skipped in 357.8s

## Summary

| Status | Step | Title | Time | Detail |
| --- | --- | --- | --- | --- |
| PASS | welcome | Welcome / auth form loads (unauthenticated / redirects) | 933ms | status=200 url=http://127.0.0.1:3100/welcome form=true disclaimer=true |
| PASS | signup-a | Sign up test user A with email + password | 1219ms | signed up QA A qaf81ivu |
| PASS | empty-states | Empty states for a fresh user (home, rivals, groups, badges) | 1535ms | empty states ok: empty-home, empty-rivals, empty-groups, empty-badges |
| PASS | cold-start | Fresh user sees 3-5 catalog tiles and taps through to Send (target 3, max 5) | 23391ms | tiles=5 tried=3 chores-dishwasher-unloaded-morning taps=1 ready=true clarify=false off-slate; work-slack-reply-time taps=1 ready=true clarify=false; eat-burrito-speed taps=2 ready=true clarify=false sent |
| PASS | signup-bc | Sign up test users B and C | 2207ms | signed up QA B qaf81ivu, QA C qaf81ivu |
| PASS | signin-a | Sign out and sign back in as user A | 2123ms | sign out + sign in ok |
| PASS | settings-toggles | Settings push switches toggle and persist across a reload | 2394ms | toggled 3 switches, first _R_79bn5rjlb_-invited_to_bet-label true→false and persisted |
| PASS | auth-takeover | Legacy session and username reuse must not sign you in as someone else | 3570ms | existing-username:blocked (alert="") | legacy-or-invalid-cookie:rejected url=http://127.0.0.1:3100/welcome | passwordless-username-form:absent demo-continue-as:dev-only visible |
| PASS | legal | Legal pages include not-real-money copy | 948ms | /terms, /privacy, footer disclaimer ok |
| PASS | not-found | 404 page for a missing route | 465ms | 404 page ok (http 404) |
| PASS | error-page | GET /__qa/throw shows the designed 500 with no stack or secrets | 558ms | error page ok (http 500) |
| PASS | create-group | User A starts a group | 884ms | group cmwf82e1j006v9q9h4w6etkm1 invite=qkxgfjmk |
| PASS | join-group | Users B and C join the group via invite link | 2321ms | B and C joined |
| PASS | nl-create-bet | NL box creates a bet; default stake must be bragging rights | 7525ms | slug=rcttn7v defaultStake=["Bragging rights","QC QA Crew qaf81ivu"] |
| PASS | fc26-clubs | FC 26 north-star prompt: sides are people, a winner market, clubs are labels | 5587ms | people=true winner=true clubsAsLabels=true sideBtns=2 |
| PASS | inbox-v1 | Header bell and /inbox render; a v1 event creates an inbox item | 2337ms | bell + /inbox (data-testid=inbox) with invited_to_bet row visible |
| PASS | share-link | Share link is not a raw localhost / 127.0.0.1 URL | 1724ms | accepted http://localhost:3100/b/rcttn7v\ | http://localhost:3100/b/rcttn7v/og?v=open-1794589195\; invite-token=yes; APP_URL=http://localhost:3100 |
| PASS | invite-logged-out | R13: logged-out share link, pick a side, sign up over the bet (target 2 taps) | 3180ms | taps=2 lockedIn=true user=QA D qaf81ivu |
| PASS | invite-signed-in | R13: signed-in visitor on a share link locks a pick in 1 tap | 2984ms | taps=1 locked |
| PASS | non-participant | A non-participant viewing /b/ sees no $ amounts | 648ms | no $ amounts on the public /b/ view |
| PASS | share-meta | /b/ and the og image have no $; theme-color and noindex; robots allows /b/ and /join/ | 811ms | theme=#0a0b0d noindex ok; og image/png; robots allows /b/ and /join/ |
| PASS | meals-slip | Meals stake against a favorite shows whole units, never fractions | 27872ms | meals slip uses whole units (copy_ok=true) |
| FAIL | privacy-stakes | Logged-out and non-participant viewers of a meals/$ bet get Stakes private and no amounts in HTML/RSC | 17336ms | group-member slip showed meal amounts (member is not on this bet) |
| PASS | feed-known-only | A fresh user with no groups does not see strangers' joins on the feed | 971ms | feed has no strangers' joins for a user with no groups |
| PASS | switch-to-points | Creator sees Switch to points on a lopsided meals bet before anyone picks; non-creator and post-pick do not | 53479ms | creator switch worked on 4vat33n; non-creator and post-pick hid the offer |
| PASS | multi-way | A 3+ side bet renders sides and odds and can be taken | 11439ms | slug=vemjsvp sides=6 previewNames=3 locked |
| PASS | pick-sides | Two users pick opposite sides and lock in | 3593ms | A and B locked opposite sides |
| PASS | live-odds | Live odds move after picks | 692ms | movement visible (before=+106 afterB=+105) |
| PASS | propose-accept | B proposes a line; A (creator) accepts | 48140ms | approved QA airball qaf81ivu |
| PASS | withdraw-line | Proposer can withdraw a pending line; non-proposer cannot | 33568ms | proposer withdraw works; non-proposer has no button |
| PASS | counter-line | Counter a pending line (prefills propose sheet, replaces original) | 47034ms | counter sheet opened on pending QA counter qaf81ivu |
| PASS | settle-vote | Settle via group vote (propose + confirm) | 12644ms | group vote settled the bet |
| PASS | profile-privacy | Another user's profile does not show settled totals to a visitor | 2158ms | profile /u/QA%20A%20qaf81ivu hides settled totals from visitors |
| PASS | invite-locked | R13: a share link on a settled bet shows locked-before-join, no pick | 898ms | locked-before-join, names and sides only |
| PASS | confetti-once | Celebration animation fires once; the You called it headline may stay | 3543ms | headlineStay=true keys=callit:celebrated:win:cmwf824wb006a9q9hajhg1x6v:cmwf82l0x007h9q9hxd7q2k1a:2026-11-13T17:04:27.963Z,callit:celebrated:badge:cmwf824wb006a9q9hajhg1x6v:oracle canvas=1 no re-claim |
| FAIL | mark-paid | Two-tap mark paid, then Not settled? Undo reverts the balance and any paid badge | 1503ms | No Mark paid button after settlement (need a money/meals/cents IOU visible to a party) |
| PASS | home-ledger | Home ledger stack: one row per friend and per group, open IOUs on top, Settle up | 1514ms | friends=3 groups=1 settle-up=3 IOUs on top |
| PASS | reopen-blocked | Reopen bet is blocked once any debt is marked paid | 1934ms | Reopen bet disabled after paid (reason shown) |
| FAIL | rivalry | Rivalry page shows a head-to-head record | 1689ms | Rivalry page missing History |
| PASS | leaderboard | Group leaderboard lists members after the settled bet | 1430ms | group leaderboard ok, no money/stake amounts in the board (W-L / win% only in this run) |
| PASS | badges | Badges page lists the catalog and any unlocks | 533ms | badges page ok |
| PASS | suggestions | Suggestions appear on home or /new, or the API returns a list | 7270ms | ui=true api=200 count=4 |
| PASS | wrapped | Wrapped recap renders for the user (and group if present) | 4524ms | wrapped in-app + public share / OG have no $ |
| PASS | desktop-screens | Revisit key screens at the second viewport and collect shots / console errors | 6089ms | screenshots at 1280x800, including 1280 right column and bet side panel |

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
    <LoadingBoundary name="/" loading={null}>
      <HTTPAccessFallbackBoundary notFound={<SegmentViewNode>} forbidden={undefined} unauthorized={undefined}>
        <HTTPAccessFallbackErrorBoundary pathname="/" notFound={<SegmentViewNode>} forbidden={undefined} ...>
          <RedirectBoundary>
            <RedirectErrorBoundary router={{...}}>
              <InnerLayoutRouter url="/" tree={[...]} params={{}} renderTree={{...}} segmentPath={[...]} ...>
                <SegmentViewNode type="page" pagePath="page.tsx">
                  <SegmentTrieNode>
                  <Home>
                    <ColdStart username="QA A qaf81ivu" ideas={[...]}>
                      <div className="bleed-desktop">
                        <div className="lg:grid lg...">
                          <div>
                          <div className="mt-5 lg:st...">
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
                                  id="cold-composer"
                                  name="q"
                                  value=""
                                  onChange={function onChange}
                                  required={true}
                                  minLength={3}
                                  maxLength={280}
                                  autoComplete="off"
                                  placeholder={"What's the line today?"}
                                  className="title-md min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-..."
-                                 style={{caret-color:"transparent"}}
                                >
                                ...
                            ...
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
- `[privacy-stakes]` A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:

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
        <Wizard me="QA A qaf81ivu" friends={[...]} groups={[...]} groupMates={{...}} aiEnabled={true} suggestions={[...]} ...>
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

- `[empty-states]` net::ERR_ABORTED GET http://127.0.0.1:3100/__nextjs_font/geist-latin.woff2
- `[empty-states]` net::ERR_ABORTED POST http://127.0.0.1:3100/__nextjs_original-stack-frames
- `[cold-start]` net::ERR_ABORTED GET http://127.0.0.1:3100/new?t=eat-burrito-speed&go=1&_rsc=2Md0sTUZcnjCijMr
- `[cold-start]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/u8xn4bt?new=1&_rsc=9Getux_p9nqsRF1e
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_client_1165-soo5tfpf._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_06n6kc-0w8tr2._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/_0sn2mga2t-j49._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_0iqov8sumfrma._.js
- `[error-page]` 500 GET http://127.0.0.1:3100/__qa/throw
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[inbox-v1]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[meals-slip]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/yna6f8y?new=1&_rsc=9Getux_p9nqsRF1e
- `[privacy-stakes]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[privacy-stakes]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[privacy-stakes]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[switch-to-points]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/4vat33n?new=1&_rsc=9Getux_p9nqsRF1e
- `[switch-to-points]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/4vat33n?new=1&_rsc=jonGW9KYmys7qf1a
- `[switch-to-points]` net::ERR_ABORTED POST http://127.0.0.1:3100/new
- `[switch-to-points]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/esydtwc?new=1&_rsc=9Getux_p9nqsRF1e
- `[multi-way]` net::ERR_ABORTED POST http://127.0.0.1:3100/new
- `[propose-accept]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/rcttn7v?_rsc=fKZqEB_8aS1dWXRO
- `[propose-accept]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Arcttn7v
- `[withdraw-line]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/rcttn7v?_rsc=fKZqEB_8aS1dWXRO
- `[settle-vote]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/rcttn7v?_rsc=fKZqEB_8aS1dWXRO
- `[confetti-once]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Arcttn7v
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/%5Bturbopack%5D_browser_dev_hmr-client_hmr-client_ts_1mojsayzyj2p6._.js
- `[rivalry]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwf824wb006a9q9hajhg1x6v?_rsc=533GfEZimHspBQ4_
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Arcttn7v

## Fixtures

- Users: {"a":{"username":"QA A qaf81ivu","email":"qa-a-qaf81ivu@example.com"},"b":{"username":"QA B qaf81ivu","email":"qa-b-qaf81ivu@example.com"},"c":{"username":"QA C qaf81ivu","email":"qa-c-qaf81ivu@example.com"},"d":{"username":"QA D qaf81ivu","email":"qa-d-qaf81ivu@example.com"},"e":{"username":"QA E qaf81ivu","email":"qa-e-qaf81ivu@example.com"},"f":{"username":"QA F qaf81ivu","email":"qa-f-qaf81ivu@example.com"}}
- Group: {"id":"cmwf82e1j006v9q9h4w6etkm1","name":"QA Crew qaf81ivu","inviteCode":"qkxgfjmk"}
- Bet: {"slug":"rcttn7v"}

Screenshots: `team/shots/qa-<step>-<size>.png`
JSON report: `team/qa/last-run.json`
