# Callit QA e2e last run

**When:** 2026-11-13 07:56:45 America/New_York  
**Base URL:** http://127.0.0.1:3100  
**Viewports:** 390x844, 1280x800 (lifecycle at 390x844)  
**Result:** FAILED — 34 passed, 1 failed, 0 skipped in 369.3s

## Summary

| Status | Step | Title | Time | Detail |
| --- | --- | --- | --- | --- |
| PASS | welcome | Welcome / auth form loads (unauthenticated / redirects) | 2151ms | status=200 url=http://127.0.0.1:3100/welcome form=true disclaimer=true |
| PASS | signup-a | Sign up test user A with email + password | 3590ms | signed up QA A qaez5ylf |
| PASS | empty-states | Empty states for a fresh user (home, rivals, groups, badges) | 1466ms | empty states ok: empty-home, empty-rivals, empty-groups, empty-badges |
| FAIL | cold-start | Fresh user sees 3-5 catalog tiles and taps through to Send (target 3, max 5) | 111164ms | catalog tile did not produce a Send/Post preview (taps=2) |
| PASS | signup-bc | Sign up test users B and C | 2587ms | signed up QA B qaez5ylf, QA C qaez5ylf |
| PASS | signin-a | Sign out and sign back in as user A | 1980ms | sign out + sign in ok |
| PASS | auth-takeover | Legacy session and username reuse must not sign you in as someone else | 3738ms | existing-username:blocked (alert="") | legacy-or-invalid-cookie:rejected url=http://127.0.0.1:3100/welcome | passwordless-username-form:absent demo-continue-as:dev-only visible |
| PASS | legal | Legal pages include not-real-money copy | 1092ms | /terms, /privacy, footer disclaimer ok |
| PASS | not-found | 404 page for a missing route | 514ms | 404 page ok (http 404) |
| PASS | error-page | GET /__qa/throw shows the designed 500 with no stack or secrets | 736ms | error page ok (http 500) |
| PASS | create-group | User A starts a group | 1135ms | group cmwez8sg100cf9qhs7kuzmqxt invite=magvhz9y |
| PASS | join-group | Users B and C join the group via invite link | 2702ms | B and C joined |
| PASS | nl-create-bet | NL box creates a bet; default stake must be bragging rights | 13171ms | slug=r62rptc defaultStake=["Bragging rights","QC QA Crew qaez5ylf"] |
| PASS | share-link | Share link is not a raw localhost / 127.0.0.1 URL | 1694ms | accepted http://localhost:3100/b/r62rptc\ | http://localhost:3100/b/r62rptc/og?v=open-1794574384\; invite-token=yes; APP_URL=http://localhost:3100 |
| PASS | invite-logged-out | R13: logged-out share link, pick a side, sign up over the bet (target 2 taps) | 2119ms | taps=2 lockedIn=true user=QA D qaez5ylf |
| PASS | invite-signed-in | R13: signed-in visitor on a share link locks a pick in 1 tap | 2982ms | taps=1 locked |
| PASS | non-participant | A non-participant viewing /b/ sees no $ amounts | 1086ms | no $ amounts on the public /b/ view |
| PASS | share-meta | /b/ and the og image have no $; theme-color and noindex; robots allows /b/ and /join/ | 927ms | theme=#0a0b0d noindex ok; og image/png; robots allows /b/ and /join/ |
| PASS | meals-slip | Meals stake against a favorite shows whole units, never fractions | 29987ms | meals slip uses whole units (copy_ok=true) |
| PASS | pick-sides | Two users pick opposite sides and lock in | 3631ms | A and B locked opposite sides |
| PASS | live-odds | Live odds move after picks | 563ms | movement visible (before=+106 afterB=+105) |
| PASS | propose-accept | B proposes a line; A (creator) accepts | 48475ms | approved QA airball qaez5ylf |
| PASS | withdraw-line | Proposer can withdraw a pending line; non-proposer cannot | 33778ms | proposer withdraw works; non-proposer has no button |
| PASS | counter-line | Counter a pending line (prefills propose sheet, replaces original) | 47357ms | counter sheet opened on pending QA counter qaez5ylf |
| PASS | settle-vote | Settle via group vote (propose + confirm) | 12694ms | group vote settled the bet |
| PASS | invite-locked | R13: a share link on a settled bet shows locked-before-join, no pick | 606ms | locked-before-join, names and sides only |
| PASS | confetti-once | Celebration animation fires once; the You called it headline may stay | 3416ms | headlineStay=true keys=callit:celebrated:win:cmwez8kkx00bz9qhsi14ef865:cmwez94d600d09qhskw7xe9aq:2026-11-13T12:56:07.280Z,callit:celebrated:badge:cmwez8kkx00bz9qhsi14ef865:oracle canvas=1 no re-claim |
| PASS | mark-paid | Two-tap mark paid, then Not settled? Undo reverts the balance and any paid badge | 5650ms | two-tap pay + undo, balance reverted; no paid badge was earned on this single mark (Settle-Up Saint needs 5) |
| PASS | reopen-blocked | Reopen bet is blocked once any debt is marked paid | 1948ms | Reopen bet disabled after paid (reason shown) |
| PASS | rivalry | Rivalry page shows a head-to-head record | 845ms | rivalry scoreboard visible |
| PASS | leaderboard | Group leaderboard lists members after the settled bet | 883ms | group leaderboard ok |
| PASS | badges | Badges page lists the catalog and any unlocks | 565ms | badges page ok |
| PASS | suggestions | Suggestions appear on home or /new, or the API returns a list | 13112ms | ui=true api=200 count=4 |
| PASS | wrapped | Wrapped recap renders for the user (and group if present) | 2161ms | wrapped ok |
| PASS | desktop-screens | Revisit key screens at the second viewport and collect shots / console errors | 6354ms | screenshots at 1280x800 |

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

- `[signup-a]` A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:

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
                    <ColdStart username="QA A qaez5ylf" ideas={[...]}>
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
    <LoadingBoundary name="/" loading={null}>
      <HTTPAccessFallbackBoundary notFound={<SegmentViewNode>} forbidden={undefined} unauthorized={undefined}>
        <HTTPAccessFallbackErrorBoundary pathname="/" notFound={<SegmentViewNode>} forbidden={undefined} ...>
          <RedirectBoundary>
            <RedirectErrorBoundary router={{...}}>
              <InnerLayoutRouter url="/" tree={[...]} params={{}} renderTree={{...}} segmentPath={[...]} ...>
                <SegmentViewNode type="page" pagePath="page.tsx">
                  <SegmentTrieNode>
                  <Home>
                    <ColdStart username="QA A qaez5ylf" ideas={[...]}>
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

- `[cold-start]` A tree hydrated but some attributes of the server rendered HTML didn't match the client properties. This won't be patched up. This can happen if a SSR-ed Client Component used:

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
                    <ColdStart username="QA A qaez5ylf" ideas={[...]}>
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
        <Wizard me="QA A qaez5ylf" friends={[...]} groups={[...]} aiEnabled={true} suggestions={[...]} autoParse={false}>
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
                              placeholder="QA B qaez5ylf vs QA A qaez5ylf, who eats a burrito faster"
                              className="w-full resize-none rounded-[10px] border border-line bg-surface-2 py-3.5 pl-4..."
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

- `[cold-start]` net::ERR_ABORTED GET http://127.0.0.1:3100/new?q=Dishwasher%20is%20unloaded%20before%20I%20leave%20for%20work&go=1&_rsc=2Md0sTUZcnjCijMr
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_20wefz_f1k6jn._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_1aykg5z6byp1a._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/_0nlyw1j3174mk._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/_0iwtbr7xe1sb6._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/_1z9of4esxkpbd._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_0-qkfn80ji4h4._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/_1-s6p49lsakxt._.js
- `[error-page]` 500 GET http://127.0.0.1:3100/__qa/throw
- `[meals-slip]` net::ERR_ABORTED POST http://127.0.0.1:3100/new
- `[propose-accept]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/r62rptc?_rsc=dCI-nOP_YcP10SWV
- `[propose-accept]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Ar62rptc
- `[withdraw-line]` net::ERR_ABORTED POST http://127.0.0.1:3100/b/r62rptc
- `[counter-line]` net::ERR_ABORTED POST http://127.0.0.1:3100/b/r62rptc
- `[counter-line]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/r62rptc?_rsc=dCI-nOP_YcP10SWV
- `[confetti-once]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Ar62rptc
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/%5Bturbopack%5D_browser_dev_hmr-client_hmr-client_ts_1mojsayzyj2p6._.js
- `[mark-paid]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwez8kkx00bz9qhsi14ef865?_rsc=533GfEZimHspBQ4_
- `[rivalry]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmwez8kkx00bz9qhsi14ef865?_rsc=533GfEZimHspBQ4_
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Ar62rptc

## Fixtures

- Users: {"a":{"username":"QA A qaez5ylf","email":"qa-a-qaez5ylf@example.com"},"b":{"username":"QA B qaez5ylf","email":"qa-b-qaez5ylf@example.com"},"c":{"username":"QA C qaez5ylf","email":"qa-c-qaez5ylf@example.com"},"d":{"username":"QA D qaez5ylf","email":"qa-d-qaez5ylf@example.com"},"e":{"username":"QA E qaez5ylf","email":"qa-e-qaez5ylf@example.com"}}
- Group: {"id":"cmwez8sg100cf9qhs7kuzmqxt","name":"QA Crew qaez5ylf","inviteCode":"magvhz9y"}
- Bet: {"slug":"r62rptc"}

Screenshots: `team/shots/qa-<step>-<size>.png`
JSON report: `team/qa/last-run.json`
