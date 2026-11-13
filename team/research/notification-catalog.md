# Callit notification catalog (R8)

Research date: Friday, November 13, 2026, America/New_York.  
For E13 (and D5 in-app receipts). Research only. Copy uses the name Callit and should stay find-replace friendly. No emoji. No gambling-ad language. Default stake is bragging rights; money and meal rows stay labeled IOU, not real money.

This extends the return-trigger list in `retention-teardown.md` (R3 items 7 and 10) to the full E13 set, with Prisma-backed triggers, and adds a web-push feasibility note for an iOS Home Screen PWA.

{app} in copy is Callit. `{friend}`, `{user}`, and `{group}` render as a display name truncated to 12 characters so titles stay inside 30 characters. `{question}` truncates to 40 characters in bodies. Titles max 30 characters, bodies max 90, measured on the template as written (placeholders count as their token length in this file; implementers must re-check after substitution and clip with an ellipsis).

---

## In-app versus push

Push is for events that need the user *now* and that they opted into. The feed is for everything else.

**In-app only (no push, ever):** another friend's bet you are not on; feed rows; odds ticks under the 5-point bar; badge progress that is not an unlock; typographic receipts while the user is already on the bet page (D5 lock-in, settle, flip). If the user has the bet open, suppress the matching push.

**Push, default on:** someone took the other side; invited to a bet; line proposed / accepted / countered; result needs settling; settlement vote; settled result; marked paid / unmarked; rivalry flip; badge unlocked; friend joined.

**Push, default off:** odds moved (prompt once after the user has been in a moved market); weekly recap; streak at risk (only once a real breakable streak exists); bet closing soon (off until `Bet.settleBy` exists).

**Push suppressed, in-app badge instead:** any event after the daily budget is spent; the third settle reminder; ignored reminder types that have been backed off; iOS Safari in a tab (no Home Screen web app) — see web push below.

Each type is its own toggle, grouped where noted (Line updates, IOU updates). Marketing stays off and is not in this catalog. Ask for permission after the first successful `pick_locked`, with one honest sentence: "Get a ping when someone takes the other side, the line moves, or it's time to settle." No pre-checked marketing box. Do not re-prompt in the same session after a denial (FTC nagging; see R3).

---

## Global rules (R3 #7 and #10)

**Quiet hours.** Default 22:00–08:00 in the user's local timezone, user-editable. Honor OS Focus / Do Not Disturb. Interruption level stays active or passive; never mark rivalry, badges, recap, or marketing as Time Sensitive. ([Apple, UNNotificationInterruptionLevel](https://developer.apple.com/documentation/usernotifications/unnotificationinterruptionlevel))

**Daily budget.** At most two pushes to a given user per local day, and at most one of them may be an engagement nudge (streak at risk, weekly recap, bet closing soon, invited-but-not-yet-relevant). Transactional events may use the second slot. If the budget is spent, write an in-app badge and stop.

**Backoff after ignored reminders.** A reminder type is streak at risk, settle reminder, weekly recap, bet closing soon, or invited to a bet. If the user receives that type seven days in a row without opening the app or the deep link, turn that type off and stop sending it. Transactional types (other side taken, line accepted or countered, vote, settled result, paid, rivalry flip, badge, friend joined) do not back off; they follow the bet's life and the daily budget only. This is the published Duolingo stop rule, applied only where a reminder can nag. ([Reach Capital / Mazal](https://www.reachcapital.com/resources/thought-leadership/product-lessons-from-duolingos-former-chief-product-officer-jorge-mazal/))

**Aggregation for bursts.** If two or more push-eligible events for the same user occur within 120 seconds, send one push, not a stack. Title: `{n} updates on Callit`. Body: the highest-priority item's body (priority: settlement vote and settled result, then other side taken, then rivalry flip, then line updates, then paid, then badge, then the rest). Deep link to `/` (the feed) if the items span two or more bets; otherwise to the single bet. Badge unlocks that happen in the same settle collapse into that one push and do not get a second.

**No guilt, no nagging, no dark patterns.** No "don't let it die", "we miss you", "last chance", countdown fake urgency, or mascot voice. No re-request of notification permission after a denial in the same session. Share is never auto-posted. BeReal-style feed gating is not used.

**Analytics (E13).** Existing events: `bet_created`, `bet_shared`, `pick_locked`, `bet_settled`. Additional names in the table are recommendations; do not block on them.

---

## Catalog

| id | Push type | Trigger (Prisma) | Audience | Frequency cap | Quiet hours | Deep link | Copy (two options) | Default | Channel |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `other_side_taken` | Someone took the other side | A friend locks a Pick on the same Market with a different outcomeId than the recipient, or is the first counterparty on a Bet the recipient created (Bet.creatorId, no prior opposing Pick). | Users already on the bet (Pick or creator), excluding the actor. | Once per (user, market, opposing user). No re-ping if they later add another market on the same bet. | Hold until quiet hours end, then send if the bet is still OPEN. | `/b/{slug}` | **A.** {friend} took the other side — Your {side} is live. Two sides, one ledger. **B.** The other side is filled — {friend} locked {their_side} on {question}. | on | push |
| `invited_to_bet` | Invited to a bet | The creator shares a bet to a user (direct invite or group add). No Invite model today; fire when a share-target is recorded or when a GroupMember is added to a group with a brand-new Bet in the same action. If only a link is copied, do not guess — no push. | The invited user, not the creator. | Once per (user, bet). | Hold, then send if the bet is still OPEN and the user has no Pick yet. | `/b/{slug}` | **A.** {friend} invited you — {question}. Pick a side in two taps. For bragging rights. **B.** A line is waiting — {friend} opened {question}. Take a side on Callit. | on | push |
| `line_proposed` | Line proposed on your bet | Market created with proposerId != creator and status = 'PROPOSED' on a Bet the recipient created, or (if lineMode is OPEN, status = 'ACTIVE') a new friend-offered line appears. Activity type LINE_PROPOSED. | Bet.creatorId when lineMode = APPROVAL. All current participants when lineMode = OPEN, excluding the proposer. | Once per proposed Market. Do not also fire odds_moved for the same insert. | Hold. Drop if the line is no longer PROPOSED or ACTIVE when quiet hours end. | `/b/{slug}?line={marketId}` | **A.** {friend} proposed a line — {line_label} is waiting on {question}. **B.** New line on your bet — {friend} offered {line_label}. Accept, counter, or pass. | on | push |
| `line_accepted` | Line accepted | Market.status flips from PROPOSED to ACTIVE (creator accepted). Activity type LINE_ADDED. | The proposer, and any participant who was not the acceptor. | Once per Market. | Hold. Send if the market is still ACTIVE. | `/b/{slug}?line={marketId}` | **A.** Your line is up — {line_label} is live on {question}. **B.** Line accepted — {friend} put {line_label} on the board. | on | push |
| `line_countered` | Line countered | A proposed Market is set to REJECTED and a new Market is created as the counter (DIRECTION §4.2b). Activity: original declined plus a new LINE_PROPOSED. | The original proposer. | Once per rejected Market. Do not also send a bare 'declined' push; the counter is the news. | Hold. Drop if the new line is no longer pending or active. | `/b/{slug}?line={newMarketId}` | **A.** {friend} sent a counter — They passed on {old_line} and offered {new_line}. **B.** Your line was countered — {new_line} is on {question}. Take it or pass. | on | push |
| `odds_moved` | Odds moved significantly | An OddsTick (or live Market.prob) shows the recipient's picked Outcome implied probability moved at least 5 points since their Pick, or an accepted E5 line changed the posted number they are on. Not for a line the user just typed themselves. | Users with a PENDING Pick on that Outcome. | At most once per (user, market) per hour. Ignore later ticks inside the hour; they stay on the in-app tape. | Hold. Recalculate the delta at send time; drop if it has shrunk under 5 points. | `/b/{slug}` | **A.** Line moved — {question} is {new_line}, was {old_line}, after {n} picks. Open the tape. **B.** Your side moved {delta} — {side} sits at {implied_pct}. The tape is on the bet. | off | push_opt_in |
| `bet_closing_soon` | Bet closing soon | There is no settleBy column on Bet today. Fire only if a future Bet.settleBy (or a parsed event time stored in Bet.input) is within 60 minutes and status is still OPEN. Do not guess from the title ('tonight'). Until that field exists, this type stays default off and is in-app only. | Participants with a PENDING Pick, plus the creator if the bet has no picks yet. | Once per bet, 60 minutes before settleBy. | If the 60-minute mark lands in quiet hours, send at the previous 21:30 local, still only once. | `/b/{slug}` | **A.** This line is almost up — {question} settles in about an hour. Lock a side if you want in. **B.** An hour left to lock — {question} is still open. No new picks after it settles. | off | in_app_until_schema |
| `settle_reminder` | Result needs settling | Bet.status is still OPEN, and either Bet.settleBy (when present) has passed or, if missing, the bet has been OPEN with at least one Pick for 24 hours. E8: creator settle or a vote can still be started. | The creator first. If settleMode = 'VOTE', also participants who have not opened a SettleProposal. | First ping at the trigger. One follow-up the next local afternoon. Then in-app badge only. No third push. | If the first slot would land inside quiet hours, send at 08:30 local instead. Never at 01:00. | `/b/{slug}?settle=1` | **A.** Time to settle — {question} is still open. Confirm the result or start a vote. **B.** This one is still open — Settle {question}. The ledger cannot move until you do. | on | push |
| `settlement_vote` | Settlement vote | A SettleProposal is created with status OPEN on a Bet the recipient has a Pick on, or already created, and the recipient is not the proposer. Also fire (separate copy) when the proposal reaches ACCEPTED or REJECTED. | Participants on the bet, excluding the proposer, for the 'your vote is needed' copy. Everyone on the bet, including the proposer, for the accepted/rejected close. | Once per proposal for the ask. Once per proposal for the close. Do not also send settle_reminder or settled_result in the same burst; settled_result wins once status is SETTLED. | The ask can hold. The close (ACCEPTED/REJECTED) may send in quiet hours only if it is the accepted path that just settled the bet — otherwise hold. Prefer holding both. | `/b/{slug}?vote={proposalId}` | **A.** Your vote is needed — {friend} proposed a result on {question}. Confirm or dispute. **B.** A result is on the table — Vote on {question}. Majority of participants closes it. | on | push |
| `settled_result` | Settled result | Bet.status becomes SETTLED (creator settle or accepted vote). Pick.result is WIN, LOSS, or PUSH. Activity type SETTLED. E13 event bet_settled. | Every user with a Pick on the bet, plus the creator if they did not pick. | Once per (user, bet). | Hold until morning. The in-app D5 settle animation still plays on first open. | `/b/{slug}` | **A.** You took it — {question} vs {friend}. You're {record} in that rivalry. **B.** {friend} took it — {question} is settled. Record is {record}. The ledger is updated. | on | push |
| `marked_paid` | Marked paid | Transfer.paidAt is set (either side marked the IOU settled up). Activity type PAID. | The other party (fromId or toId, not the actor). | Once per Transfer when paidAt is set. | Hold. | `/b/{slug}?ledger=1` | **A.** {friend} marked it paid — The IOU on {question} is closed. Callit did not move money. **B.** IOU marked paid — {friend} closed the ledger row on {question}. Not real money. | on | push |
| `unmarked_paid` | Unmarked paid | Transfer.paidAt is cleared after having been set (if that action ships). If the product cannot unmark, do not implement the push. | The other party on the Transfer. | Once per clear. | Hold. | `/b/{slug}?ledger=1` | **A.** An IOU was reopened — {friend} unmarked the row on {question}. It is outstanding again. **B.** Ledger row is open — The IOU on {question} is no longer marked paid. | on | push |
| `rivalry_flip` | Rivalry flip | A just-settled Pick changes who leads a head-to-head record, using the lib/stats.ts rivalry game list (opposite sides). Same predicate as badge rivalry_flip, but this push may fire on later flips too (the badge is once-only). | Both users in the pair. | Once per (pair, settling bet). | Hold. In-app D5 flip still plays on first open. | `/rivals/{otherUserId}` | **A.** The record flipped — You're now {record} vs {friend}. That's the headline. **B.** {friend} took the lead — The series is {record}. Open the rivalry. | on | push |
| `streak_at_risk` | Streak at risk | Local 20:00, or two hours before quiet hours if that is sooner. The user has an active win streak (summarizePicks.streak.type = 'W' and count >= 3) or an activity streak (E9, once it ships) and has not taken a meaningful action today (Pick lock, Bet settle participation, or LINE_ADDED). Win-streak-at-risk is about an *open day* only if Product later defines activity streaks; until E9, do not ping just because a win streak exists — a win streak is not burned by a quiet day. Until E9 ships, this push is only for a rival or activity streak that can actually break at midnight, or it stays off. Recommended v1: fire only for an E9 activity streak, or a rival-streak-at-risk if both opted into a rival streak. Do not claim a win/loss heater dies at midnight. | The user with the at-risk streak. | Once per local day. Hard cap. Stop this type after seven ignored streak pings (opened neither the app nor the deep link). | Must land before quiet hours. Never after 22:00 local. No catch-up at 08:30 (the day already turned or the window passed). | `/` | **A.** Streak on the line — {n}-day Callit streak. One pick or a settle keeps it. **B.** One action keeps it — Your {n}-day streak holds if you lock or settle today. | off | push_after_streak_exists |
| `badge_unlocked` | Badge unlocked | A UserBadge row is created with seen = false. | That user. | If two or more badges unlock in the same settle, aggregate to one push (see aggregation). Otherwise once per badge. | Hold. D5 unlock still plays on first open. | `/you?badge={badgeId}` | **A.** Badge unlocked — {badge_name} is yours. {unlock_line} **B.** {badge_name} — New badge on your board. Open it when you want. | on | push |
| `weekly_recap_ready` | Weekly recap ready | Sunday 11:00 local, the user has at least five settled picks in the past 7 days (Wrapped eligibility). E11 card sequence can render. Activity not required. | Eligible users who have weekly recap on. | Once per week. Stop after two ignored weeks (treat as a reminder type). | If 11:00 is inside a custom quiet window, hold to the next open hour, still Sunday if possible. | `/wrapped?period=week` | **A.** Your week is in — {wins}-{losses} this week. The recap is ready to share. **B.** Weekly recap is ready — {n} settled picks this week. Open the cards. | off | push_opt_in |
| `friend_joined` | Friend joined | A referred or invited user completes auth (Session created, User.isDemo = false) and is linked to the recipient by an invite, or joins a Group the recipient already belongs to (GroupMember insert). Activity type JOINED or GROUP_JOINED. | The inviter, or existing members of a group the new user just joined (cap: only the member who invited them, not a blast to a 20-person group). If the group has no inviter recorded, notify only the most recent GROUP_CREATED user (Founder) once. | Once per (recipient, new user). Never a group-wide blast. | Hold. | `/rivals/{newUserId}` | **A.** {friend} joined Callit — You're already on the same ledger. Open a line when you want. **B.** {friend} is in the group — {group} just added {friend}. No line needed yet. | on | push |

Placeholder fields used above: `{friend}`, `{side}`, `{their_side}`, `{question}`, `{line_label}`, `{old_line}`, `{new_line}`, `{n}`, `{delta}`, `{implied_pct}`, `{record}`, `{badge_name}`, `{unlock_line}`, `{wins}`, `{losses}`, `{group}`, `{slug}`, `{marketId}`, `{proposalId}`, `{otherUserId}`, `{newUserId}`, `{badgeId}`.

---

## Web push feasibility (iOS Home Screen PWA vs native / Expo)

Callit is a Next.js App Router app with a PWA manifest already set to `display: "standalone"` (`app/manifest.ts`, E13). That is the right manifest value for iOS web push. The transport for v1 should be **standards-based Web Push** (Push API + Notifications API + a service worker + VAPID) so the same code path covers Android Chrome, desktop, macOS Safari, and iOS Home Screen web apps. It is not a substitute for a later native/Expo app, and it will not reach an iPhone user who only opened the site in a Safari tab.

### What Apple ships (cite these, not a blog paraphrase)

- **iOS and iPadOS 16.4** added Web Push for **Home Screen web apps**, not for pages sitting in Safari. ([WebKit, “Web Push for Web Apps on iOS and iPadOS,” Feb 16, 2023](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/); [WebKit Features in Safari 16.4](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/))
- The site must be served over **HTTP or HTTPS**, include a **web app manifest** with `display` set to `standalone` or `fullscreen`, and be **added to the Home Screen**. Tapping that icon opens a web app (separate from the browser, with its own cookies and storage). A Home Screen bookmark without that manifest display mode is not a web app and does not get this push. ([WebKit post](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/); [WWDC23, “What’s new in web apps”](https://developer.apple.com/videos/play/wwdc2023/10120/))
- Permission may be requested **only in response to a direct user gesture** (for example a Subscribe button) after the user has opened the Home Screen icon. iOS then shows the system prompt. Users manage the web app under Settings → Notifications, like any other app. ([WebKit post](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/); [Apple, “Sending web push notifications in web apps and browsers”](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers))
- Notifications use the same **Apple Push Notification service** as native apps, appear on the Lock Screen, in Notification Center, and on a paired Apple Watch, and honor **Focus**. You do **not** need to join the Apple Developer Program. Allow `*.push.apple.com` if the server is firewalled. Identify the server with a **VAPID** key pair. ([WebKit post](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/); [Apple developer doc](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers))
- **Safari does not support invisible / silent push.** The service worker must present a notification immediately after the push event. If it does not, Safari can revoke notification permission for the site. ([Apple developer doc](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers))
- On **macOS**, Safari 16.1+ can receive Web Push on a webpage in the browser, not only as a web app. That is not the iOS rule. Feature-detect, do not browser-detect. ([WebKit post](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/))

### Limits that matter for Callit

- **iOS < 16.4, or a Safari tab on any iOS:** no web push. In-app only, plus a one-line install hint after the first lock: "Add Callit to your Home Screen to get a ping when someone takes the other side." Never fire `Notification.requestPermission()` from a tab on iOS; it will fail or confuse.
- **Deleting the Home Screen icon** drops the web app and its push subscription. The user has to add it again and grant permission again.
- **No silent background sync.** Settle reminders and odds moves must be visible notifications, or they must wait for the next open. That is compatible with this catalog (we already refuse invisible nags).
- **Focus and the system notification settings** are the user's quiet hours at the OS layer. Still keep the in-app 22:00–08:00 default so Android and desktop match.
- Web push will not give you Time Sensitive or Critical entitlements. Do not need them. Rivalry and recap are not time-sensitive.

### Permission UX versus native / Expo

| | Web push (v1 PWA) | Native / Expo later |
| --- | --- | --- |
| Install | User must Add to Home Screen (iOS 16.4+) | App Store / TestFlight install is enough |
| Permission | After first `pick_locked`, from a button, only inside the Home Screen web app | Same copy and timing, via the native permission dialog |
| Delivery | APNs via the Web Push standard; SW must show immediately | APNs via the Apple Developer Program + Expo or a native target |
| Reliability | Good when installed; zero when used only as a tab | Generally better; background handling is a real app |
| Badging | Badging API is available on Home Screen web apps (WWDC23) | Native badge on the icon |
| Scope | Android, desktop, macOS Safari, iOS PWA, one catalog | Worth it when TestFlight or store review is a real plan |

**Recommendation for E13.** Implement one notification catalog (this file) with a single server-side dispatcher. Transport #1: Web Push + VAPID + service worker, feature-detected. On iOS, hide the "turn on pings" control until the app is running in standalone (`window.matchMedia('(display-mode: standalone)')` or `navigator.standalone`) and the OS version can be assumed 16.4+ (or the Push API is present). Transport #2, later: Expo or native APNs, same types, caps, quiet hours, and copy. Do not add a third, iOS-tab-only workaround. Do not spend money or post publicly to test this; use a developer device and the Home Screen icon.

Callit's existing manifest already uses `standalone`, `start_url: "/"`, `scope: "/"`, and 192/512 PNG icons with `purpose: "any"`. Keep a non-maskable `any` icon; Apple may ignore maskable-only icons. Deep links in this catalog (`/b/{slug}`, `/wrapped`, `/rivals/{id}`) must stay inside `scope`.

---
## Template character counts
| id | option | title chars | body chars |
| --- | --- | --- | --- |
| `other_side_taken` | 1 | 28 | 43 |
| `other_side_taken` | 2 | 24 | 43 |
| `invited_to_bet` | 1 | 20 | 57 |
| `invited_to_bet` | 2 | 17 | 50 |
| `line_proposed` | 1 | 24 | 38 |
| `line_proposed` | 2 | 20 | 56 |
| `line_accepted` | 1 | 15 | 35 |
| `line_accepted` | 2 | 13 | 39 |
| `line_countered` | 1 | 23 | 49 |
| `line_countered` | 2 | 23 | 45 |
| `odds_moved` | 1 | 10 | 73 |
| `odds_moved` | 2 | 23 | 53 |
| `bet_closing_soon` | 1 | 22 | 64 |
| `bet_closing_soon` | 2 | 20 | 56 |
| `settle_reminder` | 1 | 14 | 61 |
| `settle_reminder` | 2 | 22 | 55 |
| `settlement_vote` | 1 | 19 | 61 |
| `settlement_vote` | 2 | 24 | 55 |
| `settled_result` | 1 | 11 | 56 |
| `settled_result` | 2 | 16 | 65 |
| `marked_paid` | 1 | 23 | 59 |
| `marked_paid` | 2 | 15 | 61 |
| `unmarked_paid` | 1 | 19 | 65 |
| `unmarked_paid` | 2 | 18 | 47 |
| `rivalry_flip` | 1 | 18 | 53 |
| `rivalry_flip` | 2 | 22 | 41 |
| `streak_at_risk` | 1 | 18 | 53 |
| `streak_at_risk` | 2 | 19 | 54 |
| `badge_unlocked` | 1 | 14 | 36 |
| `badge_unlocked` | 2 | 12 | 47 |
| `weekly_recap_ready` | 1 | 15 | 55 |
| `weekly_recap_ready` | 2 | 21 | 44 |
| `friend_joined` | 1 | 22 | 61 |
| `friend_joined` | 2 | 24 | 48 |
