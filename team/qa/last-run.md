# Callit QA e2e last run

**When:** 2026-11-13 05:41:06 America/New_York  
**Base URL:** http://127.0.0.1:3100  
**Viewports:** 390x844, 1280x800 (lifecycle at 390x844)  
**Result:** FAILED — 24 passed, 2 failed, 2 skipped in 142.8s

## Summary

| Status | Step | Title | Time | Detail |
| --- | --- | --- | --- | --- |
| PASS | welcome | Welcome / auth form loads (unauthenticated / redirects) | 1326ms | status=200 url=http://127.0.0.1:3100/welcome form=true disclaimer=true |
| PASS | signup-a | Sign up test user A with email + password | 1279ms | signed up QA A qaeugdgn |
| PASS | empty-states | Empty states for a fresh user (home, rivals, groups, badges) | 1338ms | empty states ok: empty-home, empty-rivals, empty-groups, empty-badges |
| PASS | signup-bc | Sign up test users B and C | 2183ms | signed up QA B qaeugdgn, QA C qaeugdgn |
| PASS | signin-a | Sign out and sign back in as user A | 1920ms | sign out + sign in ok |
| PASS | auth-takeover | Legacy session and username reuse must not sign you in as someone else | 3247ms | existing-username:blocked (alert="") | legacy-or-invalid-cookie:rejected url=http://127.0.0.1:3100/welcome | passwordless-username-form:absent demo-continue-as:dev-only visible |
| PASS | legal | Legal pages include not-real-money copy | 851ms | /terms, /privacy, footer disclaimer ok |
| PASS | not-found | 404 page for a missing route | 485ms | 404 page ok (http 404) |
| SKIP | error-page | Error page (500) if a route throws; otherwise record that it could not be triggered | 0ms | no safe 500 trigger in the running app (app/error.tsx and app/global-error.tsx exist; a 500 in another step will still be recorded) |
| PASS | create-group | User A starts a group | 869ms | group cmweugnyx00to9qbkzh6aj21m invite=75a3pvmt |
| PASS | join-group | Users B and C join the group via invite link | 1620ms | B and C joined |
| PASS | nl-create-bet | NL box creates a bet; default stake must be bragging rights | 10146ms | slug=h2zffyz defaultStake=["Bragging rights","QC QA Crew qaeugdgn"] |
| PASS | share-link | Share link is not a raw localhost / 127.0.0.1 URL | 1594ms | accepted http://localhost:3100/b/h2zffyz\ | http://localhost:3100/b/h2zffyz/og?v=open-1794566349\; APP_URL=http://localhost:3100 |
| PASS | pick-sides | Two users pick opposite sides and lock in | 3442ms | A and B locked opposite sides |
| PASS | live-odds | Live odds move after picks | 449ms | movement visible (before=EVEN afterB=−133) |
| PASS | propose-accept | B proposes a line; A (creator) accepts | 47434ms | approved QA airball qaeugdgn |
| PASS | withdraw-line | Proposer can withdraw a pending line; non-proposer cannot | 33134ms | proposer withdraw works; non-proposer has no button |
| SKIP | counter-line | Counter a pending line (prefills propose sheet, replaces original) | 354ms | propose UI missing |
| PASS | settle-vote | Settle via group vote (propose + confirm) | 11967ms | group vote settled the bet |
| FAIL | confetti-once | Celebration plays once on a settled win, not again on revisit | 2287ms | You called it banner re-appeared on revisit |
| FAIL | mark-paid | Mark paid, and unmark within 24h only by the marker | 1769ms | Mark paid worked, but there is no Unmark / Undo / Not settled control |
| PASS | reopen-blocked | Reopen is blocked once any debt is marked paid | 1382ms | Reopen control hidden after paid (canReopen=false) |
| PASS | rivalry | Rivalry page shows a head-to-head record | 637ms | rivalry scoreboard visible |
| PASS | leaderboard | Group leaderboard lists members after the settled bet | 540ms | group leaderboard ok |
| PASS | badges | Badges page lists the catalog and any unlocks | 397ms | badges page ok |
| PASS | suggestions | Suggestions appear on home or /new, or the API returns a list | 5124ms | ui=true api=200 count=4 |
| PASS | wrapped | Wrapped recap renders for the user (and group if present) | 1786ms | wrapped ok |
| PASS | desktop-screens | Revisit key screens at the second viewport and collect shots / console errors | 4611ms | screenshots at 1280x800 |

## Features not found in the running app

- unmark paid (only marker, within 24h)
- unmark-paid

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
        <Wizard me="QA A qaeugdgn" friends={[...]} groups={[...]} aiEnabled={true} suggestions={[...]}>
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
                              placeholder="QA B qaeugdgn vs QA A qaeugdgn, who eats a burrito faster"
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

- `[empty-states]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[empty-states]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[empty-states]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_client_1165-soo5tfpf._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_next_dist_20wefz_f1k6jn._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_1aykg5z6byp1a._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/_0xf02fn-bga5n._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/app_error_tsx_01qd85jse_j4l._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/app_global-error_tsx_0cmn22jptv5pb._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/node_modules_1izqh0do7b317._.js
- `[signin-a]` net::ERR_ABORTED GET http://127.0.0.1:3100/_next/static/chunks/_12fgey4tb_l45._.js
- `[nl-create-bet]` net::ERR_ABORTED GET http://127.0.0.1:3100/b/h2zffyz?new=1&_rsc=9Getux_p9nqsRF1e
- `[propose-accept]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Ah2zffyz
- `[settle-vote]` net::ERR_ABORTED GET http://127.0.0.1:3100/icon.svg?icon.3hty3bt0jpio6.svg
- `[settle-vote]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Ah2zffyz
- `[confetti-once]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Ah2zffyz
- `[rivalry]` net::ERR_ABORTED GET http://127.0.0.1:3100/rivals/cmweughmr00sz9qbkszbiz69j?_rsc=533GfEZimHspBQ4_
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/suggestions
- `[suggestions]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=feed
- `[desktop-screens]` net::ERR_ABORTED GET http://127.0.0.1:3100/api/live?topic=bet%3Ah2zffyz

## Fixtures

- Users: {"a":{"username":"QA A qaeugdgn","email":"qa-a-qaeugdgn@example.com"},"b":{"username":"QA B qaeugdgn","email":"qa-b-qaeugdgn@example.com"},"c":{"username":"QA C qaeugdgn","email":"qa-c-qaeugdgn@example.com"}}
- Group: {"id":"cmweugnyx00to9qbkzh6aj21m","name":"QA Crew qaeugdgn","inviteCode":"75a3pvmt"}
- Bet: {"slug":"h2zffyz"}

Screenshots: `team/shots/qa-<step>-<size>.png`
JSON report: `team/qa/last-run.json`
