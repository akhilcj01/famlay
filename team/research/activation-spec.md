# R13 — Activation spec

**Date:** Friday, November 13, 2026, America/New_York.
**Status:** Research spec only. No app code was changed. No accounts were created, no one was contacted, nothing was posted.
**Related:** [link-preview-spec.md](link-preview-spec.md) (R12 share pages and tokens), [notification-catalog.md](notification-catalog.md), [bet-catalog.json](bet-catalog.json), [design/DIRECTION.md](../design/DIRECTION.md) D3, [BACKLOG.md](../BACKLOG.md) goal 1, [retention-teardown.md](retention-teardown.md).
**Refs:** [refs/activation/](refs/activation/) (App Store screenshots and source list in [SOURCES.md](refs/activation/SOURCES.md)).

## TL;DR

- First real action is a locked pick (invite path) or a sent bet (cold-start path). Target: invite path under 60 seconds including signup; cold-start create-and-send under 30 seconds and in 5 taps or fewer, using D3 "Send to group".
- Invite landing is the R12 share page. Logged-out visitors see the market tile, who invited them, sides, and American odds. They pick a side first. A pending pick is held server-side by the share token. Then a lightweight account (username, email, password — the current auth; avatar deferred) locks it.
- Kalshi and Novig cannot trade until KYC. Venmo and BeReal gate the core action behind phone verify (and Venmo, a payment method). Copy Sleeper's "link drops you on the thing" and Duolingo's "do the real action before the account wall." Do not copy deposit bonuses, KYC, or phone OTP.
- Cold-start (no group, no bets) shows 3–5 prefilled catalog suggestions, plus "Start a group" and "Bet a friend by link". Friday-evening November slate: `watch-nfl-game`, `pickup-threes-makes-out-of-20`, `fc26-clubs-1v1`, `eat-burrito-speed`, `catan-four-player`.
- Notifications reuse the existing catalog only: `invited_to_bet`, `friend_joined`, `other_side_taken`. No same-side push, no "you haven't bet yet" nag.
- E10 logs `suggestion_shown` / `suggestion_tapped` / `suggestion_sent`, plus invite `side_picked_pre_auth` and `pending_pick_locked`. Starting targets: invite-to-pick ≥ 40% of landed tokens, pick-to-signup ≥ 70% within 24 hours, end-to-end locked pick ≥ 30%.

## What the six apps actually do

Claims below are cited. Anything about a flow not shown in an official doc, help article, or a dated third-party recording is marked **inferred**.

### Duolingo — value before the account wall

- Official help/blog, December 2, 2024: after install you pick a language, answer motivation/goal questions, optionally take a placement test, and "Don't forget to create a profile to save your progress" so you can use other devices. That wording treats the profile as a save step, not a gate in front of the first lesson. [Duolingo 101](https://blog.duolingo.com/duolingo-101-how-to-learn-a-language-on-duolingo/)
- US App Store screenshot 2 (saved as `refs/activation/duolingo-appstore-2.jpg`, retrieved this date) is an in-lesson "Select the correct image" card with a one-tap answer grid — the first product action is a lesson tap, not a form. [App Store id 570060128](https://apps.apple.com/us/app/id570060128)
- Third-party, December 2024 recording (Botsi, 33 screens): the first lesson starts with no account, no email, and no paywall; the author timed real work in the language at about ninety seconds from install; questions up to that point were one tap; the mic permission is asked inside the speaking exercise, not at launch. [Botsi, Duolingo Dec 2024](https://www.botsi.com/resources/flows/apps/duolingo-2024-12)
- Third-party timed walkthrough, 2024 vs 2022 (Rosie Hoggmascall / uxdesign.cc): onboarding from welcome to home was about 4 minutes in 2024, down from 7 in 2022; the intro lesson itself was about 2 minutes, down from 3–4. [Duolingo's onboarding, 2 years on](https://uxdesign.cc/duolingos-onboarding-2-years-on-3cbccad139f7)
- A "+20% DAU from moving signup after the first lesson" figure is widely repeated in third-party case studies. No primary Duolingo publication for that number was found in this pass. Do not treat it as official.

**Takeaway for Callit:** let the visitor do the real action (pick a side / send a prefilled bet) before asking them to create an account. Keep the account wall short, and ask permissions only when a feature needs them.

### Sleeper — the link is the lobby

- Official help (updated September 18, 2026): each league has a unique invite link, shareable by any member, not only the commissioner. "Anyone that you give the link to will automatically be taken to your league, whether they come in from web or mobile." Recipients do not search for a league ID. [How do I invite friends to join my league?](https://support.sleeper.com/en/articles/3995033-how-do-i-invite-friends-to-join-my-league) Same mechanism, with a contacts-invite path, in [Inviting Friends and Finding Public Leagues](https://support.sleeper.com/en/articles/4645595-inviting-friends-and-finding-public-leagues). A follow-up article (September 22, 2026) documents a desktop-browser fallback and a username invite when the link fails. [My Invite Link Isn't Working](https://support.sleeper.com/en/articles/4240914-my-invite-link-isn-t-working)
- Whether a logged-out visitor can claim a team before creating a Sleeper account is **not stated** in those articles. **Inferred:** some account step still sits between "land in the league" and "you are a member." Official text only guarantees the landing, not a pre-auth join.
- US App Store screenshots retrieved this date lead with Sleeper Picks (player props, combo slips, a "$100 DEPOSIT MATCH") rather than the fantasy-league invite flow (`sleeper-appstore-1.jpg`, `sleeper-appstore-2.jpg`). [App Store id 987367543](https://apps.apple.com/us/app/id987367543). Callit should copy the official *league-link* pattern, not the deposit-offer marketing.

**Takeaway for Callit:** a share URL should drop the visitor onto the bet (or group), not onto a generic homepage or a "search for this code" screen.

### Venmo — request/pay is the action; onboarding is heavy

- Official help: from the app, tap Pay/Request, search by name, Venmo username, phone number, or email, enter an amount and a note, tap Request or Pay. Top partners can be paid from avatars on the Home tab. [Sending & Requesting Money](https://help.venmo.com/cs/articles/sending-requesting-money-vhel171)
- US App Store screenshot 1 (`venmo-appstore-1.jpg`) is that composer: a named person, an amount, a note, Request and Pay as the two equal actions. [App Store id 351727428](https://apps.apple.com/us/app/id351727428)
- Third-party iOS recording (Page Flows): start → account type → phone number → verify → create account → import contacts → add payment method → payment settings → enable notifications → home. Fifteen screens in the recording. [Venmo Onboarding Flow on iOS](https://pageflows.com/post/ios/onboarding/venmo/)
- Third-party screen library (Mobbin) describes a home CTA "Make your first payment." [Venmo iOS Home Screen](https://mobbin.com/explore/screens/4fb35f8a-c08c-4338-b364-c2158868fd2e)
- Whether a recipient with no Venmo account can see a request *before* signup is commonly claimed by unofficial guides. Official help in this pass confirms you can address a request to a phone number or email; it does not, on the pages cited above, document a pre-auth accept. Treat pre-auth visibility as **unconfirmed**.

**Takeaway for Callit:** the composer is two choices on a named counterparty (Request / Pay ↔ the two sides of a tile). Do not copy phone OTP, contacts default-on, or a payment-method wall. Callit has no payments.

### BeReal — friends and a first post; signup is not 60 seconds

- Official help: open the friends tab, "Invite friends on BeReal," copy or share your username; or search a username and tap Add; or add from contacts; or use "People You May Know." There is no invite *code*. [Invite & Add Friends](https://help.bereal.com/hc/en-us/articles/7537949847069-Invite-Add-Friends)
- US App Store screenshot 1 (`bereal-appstore-1.jpg`) shows the dual-camera post (front and back) as the product, not the signup form. [App Store id 1459645446](https://apps.apple.com/us/app/id1459645446)
- Third-party iOS recording (Page Flows): splash → phone → verify → name → birthday → username → contacts → notifications → friends / profile / home / invite friends, about 1:17 of UI in the published timeline. That recording's clock stops at the friends/home shell, not at a completed first post. [BeReal. Onboarding Flow on iOS](https://pageflows.com/post/ios/onboarding/bereal/)
- Third-party student teardowns (Nextleap PDFs) describe a "Post your first BeReal" CTA, camera permission at the moment of capture, and a "you can't see friends' posts until you post" rule. Those PDFs also count a long path (one estimates 16 steps) to the first post. Treat the lurk-wall and the exact step count as **third-party**, not official.

**Takeaway for Callit:** invite someone with a link or a username, not a code they have to type. Ask camera/contacts/notification only when the action needs them. A long phone-and-profile gauntlet is the opposite of a 60-second first action. Callit should not borrow "you must post to lurk"; a visitor should see the bet tile before they sign up.

### Kalshi — browse the market; trade is KYC-gated

- Official: creating an account (email verify, or Google or Apple) "does not allow a user to trade — no user can place any trade on Kalshi until they complete the digital verification process" (name, DOB, phone, address, and whatever the KYC vendor asks). [Customer Identification on Kalshi](https://kalshi.com/market-integrity/customer-identification). Email and phone both use a four-digit code. [How Do I Verify My Email and Phone Number?](https://help.kalshi.com/en/articles/13823780-how-do-i-verify-my-email-and-phone-number) (August 15, 2026). Document verification (driver's license or passport) is a further step; "access to certain account functions may be restricted until identity verification is successfully completed." [Document verification on Kalshi](https://help.kalshi.com/en/articles/15581140-document-verification-on-kalshi) (July 8, 2026).
- US App Store screenshot 2 (`kalshi-appstore-2.jpg`) shows a "FOR YOU" board of market tiles with sides and implied percentages, plus "Recently viewed." The visual first action is browsing a contract, not filling a KYC form. [App Store id 1632713844](https://apps.apple.com/us/app/id1632713844)
- Logged-out browse of public market pages on the web was captured in earlier research (`refs/kalshi-browse-mobile.png`, `refs/kalshi-browse-desktop.png`). This pass did not re-walk a logged-out session.

**Takeaway for Callit:** show the contract (question, sides, prices) before commitment. Do not copy identity verification, SSN, or deposit bonuses. Callit is not a CFTC exchange and must not talk like one.

### Novig — referral link, then verify, then deposit

- Official help (September 2, 2026): during signup you provide legal name, date of birth, address, phone number, and the last four digits of SSN; a US driver's license or state ID may also be required. Verification is required to redeem funds. [Account Verification](https://support.novig.com/en/articles/15089470-account-verification)
- Official referral (program terms dated from October 22, 2026): share a unique link from the in-app Referral page. The friend must sign up through the link, "create and verify a Novig Account, link a payment method, and make a qualifying deposit of at least $10" to get Trade Credits. The referrer has additional trade/deposit thresholds. [Refer A Friend](https://support.novig.com/en/articles/16116481-refer-a-friend)
- US App Store screenshots (`novig-appstore-1.jpg`, `novig-appstore-2.jpg`) lead with "Deposit $10 Get $50 in Trade Credits" and a sports board (sides and implied %). [App Store id 6443958997](https://apps.apple.com/us/app/id6443958997)

**Takeaway for Callit:** a unique invite link is right; a deposit, a bonus, or KYC as the price of first action is wrong. Callit has no payments, no Trade Credits, and no "get $50" copy.

### Pattern table (for the five Callit sections)

| App | First *visible* product | First *irreversible* action | Invite-link arrival | Auth sitting in front of that action | Under 60s? |
| --- | --- | --- | --- | --- | --- |
| Duolingo | Lesson card | Completing the first lesson (progress may be local until a profile is saved) | Not the core loop | Official blog treats the profile as a save step; Botsi (2024) recorded the first lesson with no account | Third-party: first exercises in ~90s; full onboarding longer |
| Sleeper | League (official) or Picks board (App Store) | Joining a league / making a pick | Unique link "automatically taken to your league" (official) | Pre-auth join **not documented** | Link-to-landing can be; link-to-roster is **inferred** longer |
| Venmo | Pay/Request composer | Send or request money | Address by phone/email (official); pre-auth accept **unconfirmed** | Phone verify + payment method (Page Flows) | Unlikely for a brand-new user |
| BeReal | Friends tab / camera | First post | Share username or profile, not a code (official) | Phone, name, birthday, username (Page Flows) | Unlikely for a first post |
| Kalshi | Market tile with sides and % | A trade | Not studied as a share-a-contract invite in official help | Email/phone + KYC before trade (official) | Browse maybe; first trade no |
| Novig | Market board | A trade after deposit | Referral link, then verify + $10 deposit (official) | KYC + payment method (official) | No |

## 1. Invite-link landing (no account)

The landing **is** the R12 share page, not a second URL. Prefer `/b/{slug}?s={token}` or `/s/{token}` with an unguessable, rotatable share token ([link-preview-spec.md](link-preview-spec.md)). `noindex`. OG follows R12: question, up to three outcome tiles, American odds and implied %, "Pick a side on Callit", no amounts, monograms not emoji.

### What they see before signup

On a working token, paint the live (or last-known) market immediately — no interstitial carousel, no "what is Callit," no marketing.

Show:

- The bet question (same title as the OG card).
- Who invited them: `{username} invited you` plus the inviter's monogram. If the inviter is missing (link forwarded), fall back to `A friend invited you`. Never show the inviter's email or phone.
- Stake *type* only: `For bragging rights` or, for meal/cents/money IOUs, the legal-notes label `IOU, not real money`. No dollar, meal, or points *amounts* (R12, DIRECTION §3.10).
- Each side as a tappable tile: label, American odds, implied % if we have them.
- A one-line settlement rule if it fits; otherwise omit.
- Who is already on a side: at most the first names or monograms already allowed on the public share card, or a count (`2 already on this side`). No group roster, no rivalry ledger, no "you owe…".

Functional strings:

- `{username} invited you`
- `Pick a side to lock it in`
- `For bragging rights`
- `Sign in` (text link, for people who already have an account)
- After a side is chosen, on the account sheet: `Lock in {side} — create your account`

If the token is missing, revoked, or the bet is no longer open, show a dead state (`This link is closed`) and a path to the cold-start screen after signup. Do not leak whether a private slug exists without a token (R12).

### Pick first, then a lightweight account

**Recommendation:** the visitor taps a side *before* creating an account. That matches Duolingo's value-before-account pattern and the product goal "share link → pick a side in two taps." Signing up first is allowed but is the secondary path (`Sign in` / a `Create account first` text link), not the default.

On tap of a side:

1. The client highlights the chosen tile (`Your pick: {side} — lock it with an account`).
2. The server records a **pending pick** keyed by the share token (and the outcome id). TTL **24 hours**. No session required. Bound to the token, not to a guessable slug alone. Optional: store user-agent as telemetry, not as a second auth factor.
3. An account sheet opens **on the same page**. Do not route through a generic `/welcome` that can drop the token. Today's `AuthForm` already accepts `next`; the invite sheet should set `next` to the bet URL including the token (and a pending-pick id if you issue one).
4. On successful `signUpAction` (or `signInAction`), the server converts the pending pick into a real `Pick` for that user, if the bet is still `OPEN` and the token still matches. Then land on `/b/{slug}`.

If they abandon after tapping: the highlight is gone when they return, but the pending pick is still redeemable for the TTL if they reopen the same token and complete auth (re-show the chosen side as preselected). If the TTL expires or the market is no longer open, they re-pick.

Do not require email verification, a phone number, or contacts access to lock the pick. Current auth has none of those, and adding them would break the 60-second budget (see Venmo, BeReal, Kalshi, Novig above).

### Minimum signup fields (current email+password auth)

Today's signup (`components/AuthForm.tsx`, `signUpAction` in `app/actions.ts`) requires:

- **Username** — required, 2–20 characters, unique. Needed so the inviter and the share surfaces have a public name.
- **Email** — required, unique. This is the login identifier.
- **Password** — required, 8+ characters on signup. There is no magic link and no OAuth in the current auth. Do not invent either in this spec.
- **Avatar emoji** — collected today via `EmojiPicker`. **Defer it on the invite sheet.** Assign the default picker value or a DIRECTION identity color/monogram. They can change it later in profile. This is the only field we should drop from the invite path.

Terms and Privacy agreement stays as the existing one-liner under the button, including `For fun and IOU tracking only — no real-money gambling.`

If the email already has an account, the existing error (`That email already has an account. Sign in instead.`) should flip the sheet to sign-in and keep the pending pick.

### Tie to R12

- Same URL, same OG, same `noindex`, same token rules, same "no amounts on OG."
- The pre-auth HTML must still be share-preview-safe: crawlers see the R12 card, not a pending-pick UI.
- Rotating the token invalidates outstanding pending picks.
- A Messages/iMessage extension or App Clip that lets someone pick without a full install remains a later R12 option, not v1. v1 is the web landing plus the account sheet.

## 2. Cold-start screen (no group, no bets)

Shown when a session user has zero `GroupMember` rows and zero bets (created or picked). This includes someone who signed up from a dead link, or who opened the app with no invite.

Functional heading: `Start a line`
Functional subhead: `Pick one, or send a link to a friend`

### Suggestions (3–5), from `bet-catalog.json`

Render 3–5 prefilled tiles. Each tile cites a catalog `id`, shows the catalog `title`, a one-line `reason`, and taps through to `/new?q=...` with the template prompt already in the D3 composer (this is the path `SuggestedBets` already uses). The composer should return a preview `MarketTile` with **Bragging** preselected and "Send to group" as the primary (DIRECTION §3.3 / §4.11).

**Selection rules** (deterministic, no model required; E10 may later re-rank titles only):

1. **Time of day and weekday**, in the user's timezone if known, else `America/New_York`.
2. **Sport season** (US calendar): NFL roughly September through early February, boost `watch-nfl-game` Friday–Monday; NBA roughly October through June, boost `watch-nba-game` on game nights; do not surface a `watch-*` template in that league's offseason.
3. **Invite context:** if this account was created from a bet or group invite, boost templates in the same `category` or with the same sport tag. If there is no invite, skip this term.
4. **Diversity:** at most one template per catalog `category` in the five.
5. **Always include at least one instant-action template** — something they can finish today without a scheduled broadcast (pickup, chores, eating, wild, table games).
6. Prefer templates tagged `north-star` when they also pass (1)–(5).

**Worked slate — Friday evening, November 13, 2026, America/New_York (NFL and NBA in season, no invite context):**

| Rank | Template id | Why it is in this slate |
| --- | --- | --- |
| 1 | `watch-nfl-game` | NFL in season, Friday night / weekend watch-party window |
| 2 | `pickup-threes-makes-out-of-20` | North-star, instant, pickup category |
| 3 | `fc26-clubs-1v1` | Evening video-game slot |
| 4 | `eat-burrito-speed` | North-star, instant, eating-drinking |
| 5 | `catan-four-player` | Evening/weekend table game, board-games |

**Worked slate — weekday morning (no invite context):**

| Rank | Template id | Why |
| --- | --- | --- |
| 1 | `chores-dishwasher-unloaded-morning` | Morning chores bucket |
| 2 | `travel-commute-door-to-door` | Weekday commute window |
| 3 | `fitness-steps-today` | Same-day fitness, instant |
| 4 | `work-meeting-starts-late` | Weekday work bucket |
| 5 | `eat-burrito-speed` | Instant-action reserve (north-star) |

If invite context is a pickup or hoops bet, swap the top instant-action to `pickup-game-to-11` or keep `pickup-threes-makes-out-of-20`. If invite context is FC 26, promote `fc26-clubs-1v1` or `fc26-best-of-3`.

### Two standing paths (not suggestions)

Place these under the tiles, always, even if suggestions fail to load:

- **Start a group** — functional label `Start a group`. Opens a one-field sheet with a default name `{username}'s group` and a confirm button `Create group`. This is not required before the first bet.
- **Bet a friend by link** — functional label `Bet a friend by link`. Lands on the empty D3 composer (`/new`). After "Send to group" (or, when the user has no group, the same control can read `Send link` **inferred** as a label variant), the share sheet's primary is Copy link / native Share.

A first bet may exist with no group: the share link *is* the invite. Do not force "create a group" as a prerequisite. If they do use "Send to group" with zero groups, the share sheet offers `Create group and send` with the default name, one confirm.

## 3. Step budget (app open to first bet sent)

Count in-app taps after the page is interactive. Typing on a form is not a tap. The opening of an inbound link is the clock start, not a tap. Optional edits (steppers, "More stakes", renaming a side) are extra and are not required for the budget.

### Invite path (logged out, valid token)

| Step | Tap | Clock |
| --- | --- | --- |
| Land on `/b/{slug}?s={token}`; tile is visible | 0 | Target: first paint < 2s |
| Tap a side | 1 | Pick is pending |
| Account sheet is already open; fill username, email, password | 0 (typing) | |
| Tap `Create account` | 2 | Pending pick locks; land on the bet |

**Budget: 2 taps.** Matches "pick a side in two taps" (the second tap is the account lock). If they already have a session, it is 1 tap.

**Time target:** locked pick in **under 60 seconds** (p50), including typing. The pick itself should happen in a few seconds after paint.

### Cold-start, create-and-send, D3 "Send to group" (target: 5 taps or fewer)

| Step | Tap |
| --- | --- |
| App opens on the cold-start screen | 0 |
| Tap a suggestion tile | 1 |
| Preview `MarketTile` is prefilled; no edit required; tap `Send to group` | 2 — this creates the bet and opens the share sheet (DIRECTION: one tap creates and opens the sheet) |
| No group yet: tap `Create group and send` (default name already filled) | 3 |
| Sheet remains open with Copy link / native Share if they also want a link; not required | — |

**Budget: 3 taps** to a bet that is in a new group. If they skip group and use the sheet's `Copy link` or native Share instead, it is also **3 taps** (suggestion → Send to group → Copy link / Share), and the "bet sent" event is the link leaving the device.

Do not add a fourth screen for "name your group" or "add friends from contacts" on this path. Stay under 5 even if they open the default-name field and confirm separately (4) or fix one line with a stepper (5). A sixth tap means the flow is over budget.

### Time targets

| Path | p50 target | p90 target | Notes |
| --- | --- | --- | --- |
| Cold-start, suggestion, no edits, create-and-send | **< 30 seconds** from app open | < 2 minutes | BACKLOG goal 1 is < 30s from idea to a shareable link |
| Invite, new user, pick + signup | **< 60 seconds** from link open to locked pick | < 3 minutes | Typing the password is the usual p90 drag |
| Invite, existing session | < 10 seconds | < 30 seconds | One tap |

## 4. Notifications (existing types only)

No new notification types. Nothing that nags a user who has not yet picked or sent. Map activation moments onto [notification-catalog.md](notification-catalog.md) as follows.

| Moment | Catalog id | Send? | Why |
| --- | --- | --- | --- |
| A known user is invited to a bet (direct share target or group add of a new bet) | `invited_to_bet` | Yes, once per (user, bet), if they have no Pick yet | Already specified. If only a link is copied, **do not guess — no push** (catalog rule). |
| Invited friend completes signup (or joins the inviter's group) | `friend_joined` | Yes, once per (recipient, new user), to the inviter or the recorded inviter / group founder — **not** a group-wide blast | This is the "invited friend joined" moment. Deep link `/rivals/{newUserId}` stays as cataloged. |
| Friend locks the **opposing** side (including a redeemed pending pick) | `other_side_taken` | Yes, once per (user, market, opposing user), to people already on the bet | This is the "the other side is live" moment. |
| Friend locks the **same** side as you ("friend took your side") | — | **No push** | There is no catalog type for same-side joins. Do not add one. Show it in the bet feed only. |
| Someone proposes / accepts / counters a line on a bet you are in | `line_proposed`, `line_accepted`, `line_countered` | Yes, on those events, as already cataloged | Relevant if a new user's first act is a proposed line. |
| Bet closing, settle reminder, settlement vote, result, marked paid, rivalry flip, badge, weekly recap, streak at risk | existing ids | Only after the user already has a pick or a created bet, and only under each type's own caps | Not activation. Do not use `streak_at_risk` or `weekly_recap_ready` to haul a cold-start user back. |

**Do not notify on:** suggestion impressions, cold-start opens, "you haven't sent a bet," "finish signing up" after a pending pick (the pending state is held by the link they already have), marketing recaps, or any new "nudge to activate" type.

Quiet hours and frequency caps in the catalog still apply.

## 5. E10 — suggestions feed-in

### Inputs

- Local hour and weekday (user tz if known, else `America/New_York`).
- Sport-season flags (NFL, NBA, and later others) as a small calendar table, not a live odds dependency. If The Odds API is present it may boost a `watch-*` tile when a game is actually today; if it is absent, the calendar still works.
- Invite context: category and tags of the inbound bet, or the inviter's most recent category, when the account was created from an invite.
- Cold-start flag (0 groups, 0 bets).
- Already-shown, dismissed, and already-sent `template_id`s for this user (do not repeat a sent template for 7 days).
- Catalog fields: `id`, `category`, `tags` (including `north-star`), title, prompt.

A model may rewrite a title for punch (the existing `SuggestedBets` AI swap) but must not invent a template id or drop the deterministic shortlist on failure.

### Ranking

Score each eligible template:

`score = time_bucket + season_boost + invite_match + north_star_boost + instant_action`

Then take the top 5 with a greedy diversity cap of one per `category`, forcing at least one instant-action into the set if the greedy pass dropped it. Ties break by catalog order.

Do not block the screen on a network call. Rules-based tiles render immediately; any AI title swap is a progressive enhancement (already the `SuggestedBets` pattern).

### Events to log

| Event | When | Properties (minimum) |
| --- | --- | --- |
| `suggestion_shown` | Tile enters the viewport | `template_id`, `rank`, `reason`, `surface` (`cold_start` or `home`) |
| `suggestion_tapped` | User taps a tile | `template_id`, `rank`, `surface` |
| `suggestion_sent` | A bet is created from that prefilled prompt and the share sheet completes (group send, copy link, or native Share) | `template_id`, `bet_id`, `path` (`send_to_group` or `bet_by_link`) |
| `suggestion_dismissed` | User hides a tile, if that control exists | `template_id` |
| `start_group_tapped` | "Start a group" | `surface` |
| `bet_by_link_tapped` | "Bet a friend by link" | `surface` |
| `invite_landed` | Share token page paints for a unique token+visitor | `bet_id`, `has_session` |
| `side_picked_pre_auth` | Pending pick recorded | `bet_id`, `outcome_id` |
| `pending_pick_locked` | Pending pick becomes a real Pick after auth | `bet_id`, `user_id`, `seconds_to_lock` |
| `signup_completed_from_invite` | `signUpAction` succeeds with an invite `next` | `bet_id` (if any) |

### Activation metrics and starting targets

These are product targets, not competitor benchmarks. No comparable official conversion rates were found for the six apps in this pass.

| Metric | Definition | Starting target |
| --- | --- | --- |
| Time-to-first-bet (cold-start) | App open (or first cold-start paint) to `suggestion_sent` or any first bet created+shared | p50 < 30s, p90 < 2 min |
| Time-to-locked-pick (invite) | `invite_landed` to `pending_pick_locked` (or a same-session Pick) | p50 < 60s, p90 < 3 min |
| Invite-to-pick conversion | Unique landed tokens with `side_picked_pre_auth` or a session Pick, within the visit or 24h | ≥ 40% |
| Pick-to-signup conversion | Pre-auth picks that become `pending_pick_locked` within the 24h TTL | ≥ 70% |
| Invite-to-locked-pick (end-to-end) | Unique landed tokens that produce a real Pick within 24h | ≥ 30% |
| Cold-start send rate | Cold-start sessions that reach `suggestion_sent` or a first shared bet in the first session | ≥ 25% |

Review after the first 200 invite landings and the first 200 cold-start sessions; do not treat the percentages as permanent.

## Out of scope

Launch copy, App Store screenshots for Callit, paid acquisition, referral bonuses, OAuth, magic links, phone OTP, contact graph, KYC, payments, iMessage extensions, and App Clips. No new notification types.

## Sources

Official

- [Duolingo 101: How to learn a language on Duolingo](https://blog.duolingo.com/duolingo-101-how-to-learn-a-language-on-duolingo/) (December 2, 2024)
- [Sleeper — How do I invite friends to join my league?](https://support.sleeper.com/en/articles/3995033-how-do-i-invite-friends-to-join-my-league) (September 18, 2026)
- [Sleeper — Inviting Friends and Finding Public Leagues](https://support.sleeper.com/en/articles/4645595-inviting-friends-and-finding-public-leagues)
- [Sleeper — My Invite Link Isn't Working](https://support.sleeper.com/en/articles/4240914-my-invite-link-isn-t-working) (September 22, 2026)
- [Venmo — Sending & Requesting Money](https://help.venmo.com/cs/articles/sending-requesting-money-vhel171)
- [BeReal — Invite & Add Friends](https://help.bereal.com/hc/en-us/articles/7537949847069-Invite-Add-Friends)
- [Kalshi — Customer Identification](https://kalshi.com/market-integrity/customer-identification)
- [Kalshi — How Do I Verify My Email and Phone Number?](https://help.kalshi.com/en/articles/13823780-how-do-i-verify-my-email-and-phone-number) (August 15, 2026)
- [Kalshi — Document verification](https://help.kalshi.com/en/articles/15581140-document-verification-on-kalshi) (July 8, 2026)
- [Novig — Account Verification](https://support.novig.com/en/articles/15089470-account-verification) (September 2, 2026)
- [Novig — Refer A Friend](https://support.novig.com/en/articles/16116481-refer-a-friend)
- US App Store listings (screenshots retrieved November 13, 2026, America/New_York): Duolingo 570060128, Venmo 351727428, BeReal 1459645446, Sleeper 987367543, Kalshi 1632713844, Novig 6443958997. Files under [refs/activation/](refs/activation/).

Third-party (dated recordings and write-ups; not official)

- [Botsi — Duolingo (Dec 2024) onboarding flow](https://www.botsi.com/resources/flows/apps/duolingo-2024-12)
- [Rosie Hoggmascall / uxdesign.cc — Duolingo's onboarding, 2 years on](https://uxdesign.cc/duolingos-onboarding-2-years-on-3cbccad139f7)
- [Page Flows — Venmo Onboarding Flow on iOS](https://pageflows.com/post/ios/onboarding/venmo/)
- [Page Flows — BeReal. Onboarding Flow on iOS](https://pageflows.com/post/ios/onboarding/bereal/)
- [Mobbin — Venmo iOS Home Screen](https://mobbin.com/explore/screens/4fb35f8a-c08c-4338-b364-c2158868fd2e)
- Nextleap BeReal teardown PDFs (first-post lurk-wall, step counts) — treated as unofficial

Internal, this repo (not external claims)

- `components/AuthForm.tsx`, `app/actions.ts` (signup fields)
- `components/SuggestedBets.tsx`
- [design/DIRECTION.md](../design/DIRECTION.md) §3.3 and §4.11 (D3 "Send to group")
- [notification-catalog.md](notification-catalog.md)
- [link-preview-spec.md](link-preview-spec.md)
- [bet-catalog.json](bet-catalog.json)
