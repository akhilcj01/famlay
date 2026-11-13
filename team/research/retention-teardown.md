# Callit retention teardown (R3)

Research date: Friday, November 13, 2026, America/New_York.  
Scope: addiction and return mechanics from Duolingo, Kalshi, Novig, Sleeper, Venmo, Spotify Wrapped, plus BeReal and Locket. Research only. No app-code changes. Not legal advice.

How to use this file: each mechanic has four parts — what it is, published evidence it works, the Callit version (specific copy and trigger), and the E/D task it maps to. Push ethics and a v1 top-10 sit at the end. Screenshots are public marketing, help-center, or newsroom images saved under `research/refs/` for internal research, with source URLs in the [Screenshot index](#screenshot-index). Do not ship these files in the product.

Product goals this teardown serves ([BACKLOG.md](../BACKLOG.md)): time-to-first-bet under 30s; every bet pulls in friends; users come back daily (ledgers, rivalries, streaks, badges, suggestions); moments worth screenshotting (lock-in, win, rivalry flip, Wrapped). Tone stays dark, sharp, numbers-first. Copy is typographic (D8: no emoji soup). Stakes stay labeled “IOU, not real money” when they are not bragging rights (decisions log; [legal-notes.md](legal-notes.md)).

---

## 1. Duolingo

### 1.1 Daily streak

**What it is.** A flame count of consecutive days with a completed lesson. Official help: “Your streak (flame icon) represents the number of days in a row you’ve completed a lesson on Duolingo,” and practice reminders can be timed by the user ([Duolingo Help, “What is a streak?”](https://www.duolingo.com/help/what-is-a-streak)).

**Evidence.** Duolingo treats streaks as a core retention loop and publishes scale:

- August 5, 2024 product blog: “nearly 8 million learners on Duolingo have a streak of 365 days or more. People obsess over their streaks… the streak is one of the most powerful tools that get learners coming back every day” ([Friend Streak launch post](https://blog.duolingo.com/friend-streak/)).
- Q4 / FY 2024 shareholder letter: “Over 10 million of our users now maintain streaks of one year or longer.” In the same letter, DAU/MAU rose “more than 4 points year over year to 34.7% in Q4” (DAUs 40.5 million, MAUs 116.7 million) ([Q4FY24 shareholder letter, PDF](https://investors.duolingo.com/static-files/99006c40-d8cf-41ca-b5b1-c5cb1fa5ba88)).
- Q2 2026 shareholder letter: Current User Retention Rate (CURR) — “the proportion of ‘current user DAUs’ who come back the next day,” where a current-user DAU was also active another time in the previous seven days — “is at an all-time high of 84%, up by about 1% from last year” ([Q2FY26 shareholder letter, PDF](https://investors.duolingo.com/static-files/3c8277ee-bc94-4f5d-9b77-0db3e46f88b8)).
- Former CPO Jorge Mazal (Feb 28, 2023): after mid-2018 single-digit DAU growth, a gamification push that included “launching leaderboards, refocusing on push notifications, and optimizing the ‘streak’ feature,” together with other work, “helped us grow DAU by 4.5x over four years” ([Lenny’s Newsletter](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)).

**Callit version.** Count a day only on a *meaningful action*, not an app open: create a bet, lock a pick, accept a line, settle or vote, or mark an IOU paid. Show the count as a typographic numeral next to the user’s name on Home and on the rivalry screen, not as a cartoon flame.

- Trigger to increment: first qualifying action after local midnight.
- In-app, after the action: “Day 7. That’s a streak.”
- At-risk push (once per day, before quiet hours): title `Streak on the line`; body `7-day Callit streak. One pick or a settle keeps it.`

**Maps to:** E9 (badge/streak engine and award events), D5 (tasteful streak animation, under 600ms, reduced-motion), D4 (numeral on the rivalry header).

### 1.2 Streak freeze, repair, and revival

**What it is.** Official help: “A streak freeze lets you maintain your streak when you forget to practice for a day.” It “must be purchased in advance of the day of a missed lesson.” After a loss, users “can also purchase a streak repair with gems” in the Shop ([same Help article](https://www.duolingo.com/help/what-is-a-streak)). In June 2026 Duolingo ran a one-time Streak Revival event.

**Evidence.** The Q2 2026 letter describes Revival as allowing “eligible learners to restore their longest-ever streak by opting in and completing three lessons.” “15.4 million learners revived their streaks, including nearly 8 million users who had no active streak when the event began.” Duolingo called it “one of our most successful campaigns” and evidence that “the streak matters to our learners” and that there is “a large… opportunity… to bring former learners back” ([Q2FY26 shareholder letter](https://investors.duolingo.com/static-files/3c8277ee-bc94-4f5d-9b77-0db3e46f88b8)). That is reactivation evidence for a *user-initiated, time-boxed, earned* restore — not evidence that a gem shop is appropriate for Callit.

**Callit version.** Do **not** sell freezes or repairs. A gem shop around loss-aversion is a monetized anxiety loop and fights the not-real-money, no-dark-pattern bar (see [Ethical limits](#ethical-limits)). v1: if the day is missed, the streak breaks; the at-risk push is the only safety net. P2, if Product wants forgiveness: one earned “shield” after seven straight days, used automatically on the next miss, with a receipt (“Shield used. Streak still 12. Next shield in 7 days.”). A later “comeback week” can let a lapsed user opt in and complete three meaningful actions to restore *display* of their best streak — always opt-in, never a guilt paywall.

**Maps to:** E9 (rules for increment, break, optional shield), D5 (quiet receipt, not a shop modal).

### 1.3 Friend Streak

**What it is.** A separate daily streak shared with up to five mutual friends. Both people must accept the invite and each must complete a daily lesson. Friends can send a reminder if the other person has not done a lesson yet ([Friend Streak launch post](https://blog.duolingo.com/friend-streak/)).

**Evidence.** Same official post: “learners with at least one shared streak are 22% more likely to complete their daily lesson, and that likelihood increases the more friend streaks you have.” Q4FY24 letter: “one-third of our DAUs have a Friend Streak” ([Q4FY24 shareholder letter](https://investors.duolingo.com/static-files/99006c40-d8cf-41ca-b5b1-c5cb1fa5ba88)).

**Callit version.** A *rival streak* on an existing head-to-head, not a global friends list of five. Both people opt in from the rivalry screen. The day counts if *either* has a meaningful action in an open or newly created bet with the other (create, pick, settle, mark paid). Cap at a small number of rival streaks (three is enough for v1).

- Invite copy, on the rivalry screen: `Start a rival streak with Maya? You both have to take a side or settle something today.`
- Friend-nudge, once per day, only if the other person already acted and quiet hours are off; either person can disable nudges: title `Your streak with Maya is on the line`; body `Maya already locked a pick. One action today keeps the 12-day run.`
- Do not let the system impersonate the friend. The nudge is from Callit, clearly labeled.

**Maps to:** E7 (rivalry ledger as the social object), E9 (shared-streak state), D4 (record + streak as headline numbers).

### 1.4 Leagues and weekly leaderboards

**What it is.** Weekly leagues that reset every Sunday in the user’s timezone. Users are “matched with people who have similar study habits… and who are in a similar time zone,” including people studying different languages. Ten league tiers; top 10 in Diamond can enter a periodic Diamond Tournament. Leaderboards can be disabled by making the profile private ([“How Duolingo Leaderboards and Leagues Work,” May 3, 2023](https://blog.duolingo.com/duolingo-leagues-leaderboards/)). Official rationale: first tested in 2018; “a little competition worked for a lot of learners.”

**Evidence.** Mazal lists “launching leaderboards” among the first big wins in the same 4.5x DAU story ([Lenny’s Newsletter](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth)). In a June 15, 2023 Reach Capital conversation, Mazal called streaks and leaderboards “very powerful” and “the kind of things that people really care about and like to share on social media” ([Reach Capital writeup](https://www.reachcapital.com/resources/thought-leadership/product-lessons-from-duolingos-former-chief-product-officer-jorge-mazal/)). Same conversation: earlier “clubs where we grouped people who weren’t friends… died off very quickly.” Steal *friend-group* ladders, not anonymous stranger clubs.

**Callit version.** No global stranger leagues in v1. Ship a Sunday-reset *group ladder* inside an existing friend group: wins, upsets, and net bragging-rights record for the week. Opt-out at the group level. Promotion/relegation theater can wait.

- Weekly close, in-app and one push if the user opted into “group results”: title `Week locked`; body `Maya 4-1. You 3-2. The group ladder just reset.`
- Share card (D6): group name, 1–2–3, the user’s row highlighted.

**Maps to:** E7 (group feed / ledger), E9 (weekly totals), D4, D6.

### 1.5 Push discipline (timing, copy, knowing when to stop)

**What it is.** Official help lets users turn on practice reminders and “set the time that will work best for you” ([Help](https://www.duolingo.com/help/what-is-a-streak)). Mazal, in the Reach Capital conversation: “If you get push reminders for a week and you don’t come back, we know they’re not working and we’ll stop sending them.” Notifications follow engagement (“you get notifications for the things you’re engaging with, and for those you’re not engaging with, they drop off”). “These notifications are more about retaining people than reactivating people”; reactivation leaned on email rather than push ([Reach Capital](https://www.reachcapital.com/resources/thought-leadership/product-lessons-from-duolingos-former-chief-product-officer-jorge-mazal/)).

**Evidence.** The same interview is the published source for the stop-when-it-fails rule. Callit should also not borrow Duo’s character-guilt voice. Mazal noted that many Duolingo pushes “come from Duo, Lily and the other characters,” and that “if he wasn’t personified in such a way, I don’t think the company could get away with so much of what it does.” Callit’s tone is typographic and adult, not a mascot.

**Callit version.** See [Return triggers](#return-triggers-what-to-send-and-when) and [Ethical limits](#ethical-limits). Ask for notification permission after the first locked pick, not on first launch. Per-type toggles. Default quiet hours. Stop a given type after seven days of no open if it was a reminder, not a transactional event.

**Maps to:** E13 (analytics events and, when pushes ship, the same event names), D5 (in-app receipts that do not depend on push).

Refs: `research/refs/duolingo-friend-streak-cover.png`, `research/refs/duolingo-leagues-cover.png`.

---

## 2. Kalshi

### 2.1 Live price movement on the market

**What it is.** Markets are priced as tradable yes/no contracts with a visible last/implied number and a tape. Callit’s visual reference is already in `research/refs/kalshi-market-detail.png` and `kalshi-home-desktop.png` (see [inspiration.md](inspiration.md)). The retention mechanic is not the chart itself: it is *your position, moving, while the event is still open*.

**Evidence.** Kalshi’s official notification taxonomy treats price movement as a first-class, user-controllable alert alongside settlement and trade confirmations ([“Manage your Kalshi email notifications,” Oct 12, 2026](https://help.kalshi.com/en/articles/17297679-manage-your-kalshi-email-notifications)). Predictions category: “Price movement, Market settlement, Order auto-cancellation, Taker-side trade confirmation, Maker-side trade confirmation.” Users can set Email, Push, and In-app separately. Heavy traders can raise a size threshold or batch maker-side mail. That is evidence the company expects people to come back when a *held* market moves, and that volume must be throttled.

**Callit version.** On the bet page (D2): outcome tiles with American odds, implied %, a movement arrow, and a short tick tape of pick-flow changes (E6 bounded market-maker; user-set or accepted lines still override any suggested prior — see [reference-odds.md](reference-odds.md) E3 note). Do not push every tick.

- Trigger for a push: the user’s side moved at least 5 percentage points implied, or an accepted E5 line changed the posted number, and the user has “odds moved” on. At most one such push per bet per hour, never during quiet hours.
- Copy: title `Line moved`; body `AJ vs Rishi O/U is 16.5, was 15.5, after 4 picks. Open the tape.`

**Maps to:** E5, E6, D2.

### 2.2 Position, social, and settlement notifications

**What it is.** Official categories also include Social (“Post alerts, Trade alerts, Position alerts, Likes comments & follows, Inner Circle requests, Inner Circle accepted”), Sports (“Major events”), and Promotional topics that are managed on a separate Subscription Preferences page so unsubscribing from marketing does not kill settlement or trade mail. “Pause push notifications” in the app “pauses push notifications only. It doesn’t affect emails.” Some security emails always send ([same Help article](https://help.kalshi.com/en/articles/17297679-manage-your-kalshi-email-notifications)).

**Evidence.** The existence of a split between account-activity and promotional channels, plus per-event toggles and batching, is the published pattern to copy. Kalshi is a real-money DCM; Callit is not. Steal the *control surface*, not the trading urgency or promotional “Breaking events / New markets” firehose.

**Callit version.** Settings groups: Bets (locked, other side taken, line moved, settle reminder), Rivalries (flip, rival streak), Groups (ladder close, chat mention), Marketing (off by default). Transactional bet mail/push stays on its own toggles so a marketing mute cannot silently kill a settlement reminder the user still wants.

**Maps to:** E13 (settings + events), E7, E8.

### 2.3 Settlement as a moment

**What it is.** Settlement is its own notification type (“Market settlement”) in the Predictions category ([same Help article](https://help.kalshi.com/en/articles/17297679-manage-your-kalshi-email-notifications)). On a design level, the market detail resolves to a final number and a won/lost state — the screenshot-able close of the loop.

**Evidence.** Kalshi documents settlement alerts as distinct from trade confirmations and from marketing. That separation is the useful fact: the close of a position is a return trigger people expect, not a promo.

**Callit version.** When a bet resolves (creator confirm or group vote, E8), play the D5 settle animation and write a feed row. Push only to participants and holders.

- Copy, win: title `You took it`; body `Celtics -3.5 vs Jordan. You’re 6-5 in that rivalry. IOU, not real money.`
- Copy, loss: title `Jordan took it`; body `Celtics -3.5 is settled. Record is 5-6. The ledger is updated.`
- Always include the not-real-money clause on any stake that is not bragging rights.

**Maps to:** E8, E7, D5, D6 (result share card).

Refs: `research/refs/kalshi-market-detail.png`, `kalshi-home-desktop.png`, `kalshi-browse-mobile.png`, `kalshi-notification-settings.png`.

---

## 3. Novig

### 3.1 Live prices and a held position

**What it is.** Novig is a sports prediction-market app with contract prices, a portfolio, and the ability to sell a position before the event ends ([Novig Help: “How Selling a Position Works”](https://support.novig.com/en/articles/15948726-how-selling-a-position-works); marketing/odds surface already captured in `research/refs/novig-marketing.png` and `novig-odds-docs.png`).

**Evidence.** Official docs emphasize that in-app scores are “for reference and don’t determine settlement — only the official result from the league or governing body does” ([“How does settlement work?”](https://support.novig.com/en/articles/16194045-how-does-settlement-work)). The retention idea to steal is the *held-position dashboard*: you come back to see the live number, then the official close. Published, company-reported retention rates for Novig were not found in official materials on this date; do not invent them.

**Callit version.** The bet page *is* the position dashboard for everyone who locked a side (D2). Friends cannot “sell” a social bet in v1; they can add a line (E5) or wait for settlement (E8). Live movement is pick-flow (E6), bounded, and never framed as a cash-out.

**Maps to:** E6, D2.

### 3.2 Settlement ritual (automatic vs. social)

**What it is.** Official help: “When the event underlying a contract you hold concludes, the contract settles automatically — no action is required from you.” Payout is $1.00 or $0.00 per contract. Status lives under Portfolio → Settled. “It may take up to 1 hour for a completed event’s results to be reflected.” Over props “may settle before the event is final” ([same settlement article](https://support.novig.com/en/articles/16194045-how-does-settlement-work)).

**Evidence.** The published mechanic is *certainty and a place to look*. Callit usually cannot auto-grade pickup games, chores, or eating bets. Steal the “Settled” tab and the clear post-event clock; replace automatic grading with a settle reminder plus E8 voting.

**Callit version.**

- Trigger: event time has passed, or the bet has a “settle after” timestamp, and it is still open. First reminder 30 minutes after that clock (or the next morning if that would land in quiet hours). Second reminder the next afternoon if still open. No third push; keep an in-app badge instead.
- Copy: title `Time to settle`; body `Last night’s burrito over/under is still open. Confirm the result or start a vote. IOU, not real money.`

I did not find a public Novig Help article that lists push categories the way Kalshi does. Do not claim Novig sends a named “odds moved” or “position settled” push unless Product later confirms it in-app.

**Maps to:** E8, E7 (Settled tab on the ledger), D5.

Refs: `research/refs/novig-marketing.png`, `novig-odds-docs.png`.

---

## 4. Sleeper

### 4.1 League chat, and pushes when you are away

**What it is.** Official blog (Mar 5, 2019): a Slack/Discord-like “Modern League Chat” where “free agent moves as well as league banter all happen within this chat.” Users “can also send photos, conduct polls, and issue challenges directly from the chat.” The chat “is identical on mobile as it is on web, and sends push notifications to your phone when you are away.” Sleeper calls league chat “the single reason that our leagues are considered the most active and fun of all the platforms” ([Sleeper blog](https://sleeper.com/blog/what-features-does-sleeper-have-that-other-platforms-dont-have/); restated in [Support, “What are Sleeper’s unique features?”](https://support.sleeper.com/en/articles/1951583-what-are-sleeper-s-unique-features)).

**Evidence.** The company’s own claim is that chat is the activity differentiator; it is not an independent retention percentage. Official notification architecture is multi-layer: app, channel, topic, and user. Users can mute a channel or toggle types via the bell; topic replies default to “the next 5 replies after your comment”; mentions, reactions, and DMs can be muted; users can be blocked ([“How do notifications work on Sleeper?”](https://support.sleeper.com/en/articles/1876026-how-do-notifications-work-on-sleeper)).

**Callit version.** v1 is not a full Slack clone. Attach a short *group clubhouse* to each group: system rows already in the Venmo-style feed (bets opened, sides taken, settles, ladder close) plus optional one-line trash talk on a bet or a settle. Mentions notify; everything else is in-app unless the user turns on “group chat.”

- Copy, mention: title `Maya mentioned you`; body `In West Campus hoop: “rematch tomorrow, same line.”`
- Copy, first trash-talk on a live bet you’re in (if that type is on): title `Maya on your bet`; body `“Fade me.” Open the clubhouse.`

**Maps to:** E7 (group surface), D4, D8 (icons, not emoji-only reactions as the UI).

### 4.2 Matchup surface (GameDay) and “matchup push”

**What it is.** Official GameDay list: live play-by-play of *your matchup* with contextual fantasy points, contextual box scores, a top-performer dashboard, highlights, and a field UI ([same unique-features articles](https://sleeper.com/blog/what-features-does-sleeper-have-that-other-platforms-dont-have/)). “We’re constantly iterating on the GameDay experience because this is when owners spend the most time looking at the app.”

**Evidence.** That last sentence is the published usage claim: the live matchup is the high-attention surface. I did not find a public Sleeper Help article that names a distinct “matchup reminder” push. Do not invent one. What *is* documented is live matchup context plus chat pushes when you are away. Callit should treat the *bet page* as GameDay for a social bet, and use the “someone took the other side” / “line moved” / settle pushes below, rather than a scheduled “your matchup is today” blast.

**Callit version.** The open bet is the matchup. Picker avatars on each tile, live implied %, and a tick tape (D2, E6). Optional later: a glanceable widget (see Locket).

**Maps to:** D2, E6, E7.

### 4.3 Banter after a scored event

**What it is.** Official Waiver Countdown writeup: after waivers process, “a summary is then displayed immediately in your league chat for all to see. Owners have the opportunity to gloat aloud or voice their regrets” ([same blog](https://sleeper.com/blog/what-features-does-sleeper-have-that-other-platforms-dont-have/)).

**Evidence.** Sleeper explicitly designed a scored moment *plus a chat hook for gloating*. That is the trash-talk loop: a system result, then a place to talk.

**Callit version.** Every settle writes a feed row and leaves a one-line composer open on the bet (“Say one thing.”). Do not auto-post canned taunts. The rivalry-flip share card is the screenshot; the one line is optional.

**Maps to:** E7, E8, D5, D6.

Refs: `research/refs/sleeper-league-chat-2018.png` (this is the league-chat screenshot used on the 2019 official blog), `sleeper-og.png`, `sleeper-fantasy-football.png`.

---

## 5. Venmo

### 5.1 Social feed of transactions

**What it is.** A feed of friend-to-friend transfers with captions. Dollar amounts are omitted on the social feed unless the viewer is a party to the payment; privacy can be set per transaction. This is the surface PayPal CEO Dan Schulman called the “secret sauce.”

**Evidence.** Jillian D’Onfro, reporting Schulman at Business Insider Ignition, Dec 9, 2015: “Venmo users open the app four or five times a week. But they only do transactions a couple of times a week… It’s because everyone is looking at the feed to see, ‘What did you buy?’ … The secret sauce on Venmo is one, the ease of use, but two, that it’s tied into your social network. So that payments becomes a sharing experience.” ([Yahoo Finance reprint of the Silicon Valley Business Journal / Business Insider conference coverage](https://finance.yahoo.com/news/venmos-secret-sauce-keeps-users-190308058.html)). Taylor Soper, Apr 4, 2016, reporting Schulman at Microsoft Envision: the typical user “opens the app four-to-five times per week, but not to make payments.” “They are just seeing what their friends are doing.” Schulman: Venmo “turned it into a social experience” ([GeekWire](https://www.geekwire.com/2016/secrets-venmo-paypal-ceo-dan-schulman-fast-growing-payment-app-millenlas-love/)).

These are 2015–2016 executive quotes, not a 2026 retention study. They are still the best published first-party explanation of why a ledger feed gets opened more often than it is transacted on. That ratio is exactly what Callit wants: more opens than new bets.

**Callit version.** Home is a Venmo-style feed of *locks, takes, line changes, settles, rivalry flips, and badges* among friends (E7). On the social feed, show stake *type* (bragging rights, meal, IOU) and hide amounts; amounts live on the private rivalry ledger. Default visibility is friends, not public-to-the-internet.

- In-app empty state: `When a friend locks a side, it shows up here.`
- Do not push every feed row. The feed is the reason to open the app; push is for rows that need *you*.

**Maps to:** E7, D4, D1 (Venmo ledger + Kalshi sharpness).

### 5.2 Notifications on activity that involves you

**What it is.** Venmo also notifies you when someone requests or sends money — the transactional layer under the feed. The Schulman quotes are about *opening to browse*, not about those payment alerts.

**Evidence.** No official Venmo retention percentage for payment-notification copy was found. Use Kalshi/Sleeper’s lesson: transactional alerts for *your* activity, browse behavior for everyone else’s.

**Callit version.** “Someone took the other side” is the Venmo-request equivalent. “Bet locked” is the receipt. Friends’ unrelated bets stay in the feed, not in the notification shade.

**Maps to:** E7, E13.

Refs: `research/refs/venmo-home.png`, `venmo-redesign-verge-lede.jpg`.

---

## 6. Spotify Wrapped

### 6.1 Annual identity recap

**What it is.** A once-a-year, in-app story of your listening, shipped as a sequence of shareable cards. Spotify “introduced the Wrapped concept as it’s known today in 2015.” 2025 stories include returning classics (minutes, top songs/artists/genres/podcasts) and new identity layers (Listening Age, Clubs, Fan Leaderboard, Listening Archive). Eligibility: “streamed at least 30 songs for more than 30 seconds each, and listened to at least five different artists this year.” Private Mode and excluded playlists do not count ([Spotify Newsroom, Dec 3, 2025, user experience](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/)).

**Evidence of engagement.** Official Q4 2025 earnings (Feb 10, 2026): “At the end of the campaign, Wrapped had more than 300 million engaged users and more than 630 million shares on social media globally in 56 languages.” The same release called it “Our 11th annual Wrapped” and “Celebrating Our Biggest. Wrapped. Ever.” ([Spotify Newsroom, Q4 2025 earnings](https://newsroom.spotify.com/2026-02-10/spotify-q4-2025-earnings/)). That is first-party campaign reach and share volume, not a DAU/MAU lift figure. Still the cleanest published proof that a personal-identity recap plus share cards can move cultural conversation.

**Callit version (E11 is P2).** Design the data model now so a year-end, and a lighter weekly/group, recap can render without a rewrite: bets locked, win rate, biggest upset, most-faded rival, longest streak, favorite stake type, group ladder winner. Eligibility floor: at least five settled bets in the period, so empty recaps never ship. Clubs-style labels only if they are earned from real counts (“Fade merchant,” “Dog of the week”), never generic AI poetry.

**Maps to:** E11, D6, E9 (the counters Wrapped will read), E13 (`bet_created`, `bet_shared`, `pick_locked`, `bet_settled`).

### 6.2 Share mechanics

**What it is.** Official UX article: “As you explore your Wrapped, you’ll see share cards for your data stories. Simply click ‘share’ to send them directly to your friends using Spotify Messages, or post them to your favorite social channels.” 2025 also added Wrapped Party, a live in-app session with friends, plus a Home-feed hub so people can replay stories without restarting ([same UX article](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/)).

**Evidence.** The 630 million share figure above is the outcome metric. The mechanic is: a designed card, an explicit share action, and a replay hub — not a forced post.

**Callit version.** Every screenshot moment in the North Star already has a card: lock-in, result, rivalry flip, and (later) Wrapped. Share is a button, never an automatic post to a public grid. OG images must work in iMessage and iOS share sheet (D6). Weekly group-ladder cards can ship in v1 even if annual Wrapped waits for E11.

- Lock card eyebrow: `Locked in`
- Body line: `You took Celtics -3.5 vs Jordan. Bragging rights.`
- Rivalry card eyebrow: `The record flipped`
- Body line: `You 6, Maya 5. 11 bets.`

**Maps to:** D6, D2, D4, E11.

Refs: `research/refs/spotify-wrapped-2025-ux-header.png`, `spotify-q4-2025-earnings-header.png`.

---

## 7. BeReal and Locket (useful, used narrowly)

### 7.1 BeReal: one shared daily cue, and a hard stop at night

**What it is.** Official help: “Every day, everyone in your time zone receives a notification at the same time (before you ask, we truly do not know when it’s sent). You have 2 minutes to open the app and take your BeReal.” Late posts are marked late. “You can’t view your friends’ BeReal or the Friends of Friends feed until you’ve posted yours.” A second article adds: “Everyone in your time zone (don’t worry, we won’t crash your beauty sleep in the middle of the night) receives the notification at the same time,” and “There will ever only be one Time To BeReal notification” per day (distinct from Group BeReal) ([Help: Time to BeReal](https://help.bereal.com/hc/en-us/articles/7350386715165--Time-to-BeReal); [Help: Time to BeReal Notification](https://help.bereal.com/hc/en-us/articles/15416869159197--Time-to-BeReal-Notification)).

**Evidence.** The official product is a *single, synchronized, time-boxed* cue plus reciprocity (post before you consume). I am not citing a company retention percentage here; the useful, sourced facts are the one-notification cap and the explicit night-time limit.

**Callit version.** Steal the cap and the night-time respect. Do **not** steal the two-minute window or “you can’t see the feed until you bet” reciprocity — that is coercive in a betting context and fights the ethical bar.

- Hard rule: at most one *engagement* (streak / “come back”) push per user per local day. Transactional pushes (other side taken, settle reminder) may also fire, but see the budget in [Return triggers](#return-triggers-what-to-send-and-when).
- Quiet hours default, user-editable, and no “Time to Callit” blast in the night window.

**Maps to:** E13, D5.

### 7.2 Locket: home-screen presence instead of more push

**What it is.** Locket lets friends share photos that appear in a home-screen widget. TechCrunch (Sarah Perez, Nov 3, 2025), quoting CEO Matt Moss: the original loop was “Instead of updates sent via push notifications, the app’s widget would update to show your friends’ newly posted photos,” which “would drive engagement back in the app.” Rollcall uses Live Activities so “Every Sunday, we’ll take over your Lock Screen.” Moss: “The Live Activity pulls people in a lot more.” ([TechCrunch](https://techcrunch.com/2025/11/03/lockets-social-app-is-picking-up-steam-with-gen-alpha/)).

**Evidence, with attribution.** In the same article: Appfigures *estimates* “north of 91 million lifetime installs across iOS and Android.” Locket said Rollcall’s first week drove “over a million shares,” and Moss said “well over 25% of the app’s active users are now posting a Rollcall every week.” Installs are a third-party estimate; share and posting figures are company-provided via TechCrunch, not an audited retention study.

**Callit version.** Defer the widget and Live Activity to after v1. Design D4 rivalry numerals and D2 prices so a later widget can show `vs Maya 6-5` or an open line without a new layout language. v1 return path is the feed plus the six transactional pushes below, not a lock-screen takeover.

**Maps to:** D4 / D2 (widget-ready numbers), later E13.

Refs: `research/refs/locket-widget-techcrunch.webp` (TechCrunch lede; served as WebP).

---

## Return triggers: what to send and when

Permission is requested after the first successful `pick_locked` (E13), with one honest sentence: `Get a ping when someone takes the other side, the line moves, or it’s time to settle.` No pre-checked marketing box. Each type below is its own toggle. Default quiet hours: 22:00–08:00 in the user’s timezone (BeReal’s “beauty sleep” idea; user-changeable, like Duolingo’s reminder time). Honor OS Focus / Do Not Disturb. Interruption level stays *active* or *passive* for these; never mark rivalry or marketing as Time Sensitive ([Apple, UNNotificationInterruptionLevel](https://developer.apple.com/documentation/usernotifications/unnotificationinterruptionlevel)).

Daily budget: at most two pushes to a given user, and at most one of them may be an engagement nudge (streak at risk, rival-streak nudge, or weekly ladder close). Transactional events (the first four rows) can use the second slot. If the budget is spent, write an in-app badge and stop. No third “just checking” ping.

All copy below is typographic, names the other person, and appends `IOU, not real money` when the stake is money or a meal. Bragging-rights bets omit that clause.

| Trigger | When it fires | Default on? | Title | Body pattern | Maps to |
| --- | --- | --- | --- | --- | --- |
| Bet locked | You lock a side, as a receipt. Skip if the user is still in the app (in-app D5 confirmation is enough). | On | `Locked in` | `You’re on Celtics -3.5 vs Jordan. Bragging rights. The line is set.` | E13 `pick_locked`, D2, D5, D6 |
| Someone took the other side | A friend locks the opposite outcome on a bet you are already on, or the first counterparty joins a bet you created. | On | `Jordan took the other side` | `Your Celtics -3.5 is live. Two sides, one ledger.` | E7, D2 |
| Odds moved | Implied probability on your side moved ≥ 5 points, or an accepted E5 line changed the posted number. At most once per bet per hour. Not for user-set lines the user themselves just typed. | Off until the user has been in at least one moved market, then prompt once | `Line moved` | `AJ vs Rishi O/U is 16.5, was 15.5, after 4 picks. Open the tape.` | E5, E6, D2 |
| Settle reminder | Event time or “settle after” has passed and the bet is still open. First ping 30 minutes later, or 08:30 local if that would hit quiet hours. One follow-up the next afternoon. Then badge only. | On for bets that need a human settle or vote | `Time to settle` | `Last night’s burrito over/under is still open. Confirm the result or start a vote. IOU, not real money.` | E8, D5 |
| Rivalry flip | A just-settled bet changes who leads the head-to-head record. | On | `The record flipped` | `You’re now 6-5 vs Maya. That’s the headline.` | E7, D4, D5, D6 |
| Streak at risk | Local 20:00, or two hours before quiet hours if that is sooner; user has an active streak and has not taken a meaningful action today. Once per day. Stop this type after seven ignored streak pings. | On once the user has a 3-day streak; off until then | `Streak on the line` | `7-day Callit streak. One pick or a settle keeps it.` | E9, D5 |

Related, not in the v1 default set: rival-streak nudge (section 1.3, off until both opt in); weekly ladder close (section 1.4, opt-in with the group); chat mention (section 4.1). No “we miss you,” no promotional “new markets,” no sportsbook-odds spam, no late-night streak guilt.

---

## Ethical limits

These limits are product rules, not legal advice. They sit on top of [legal-notes.md](legal-notes.md) (18+ if IOUs ship, footer, onboarding acknowledgement, no payments or sweepstakes, no sportsbook links).

1. **Not-real-money framing, always.** Bragging rights is the default. Money and meal stakes stay labeled “IOU, not real money” on the bet page, the feed (type only, no amounts), settle copy, and share cards (decisions log). Never use cash-out, “your money is moving,” or sportsbook jargon in pushes.
2. **No dark patterns.** The FTC staff report *Bringing Dark Patterns to Light* (September 2022) flags “nagging” — repeated, disruptive prompts that wear people down — as a deceptive design practice ([FTC report PDF](https://www.ftc.gov/system/files/ftc_gov/pdf/P214800%20Dark%20Patterns%20Report%209.14.2022%20-%20FINAL.pdf)). Callit will not re-prompt notification permission after a denial in the same session, will not hide type-level offs, will not use countdown fake urgency, and will not require a bet or a post before the friend feed is visible (this is why BeReal reciprocity is not copied).
3. **Protect the channel.** Follow Duolingo’s published stop rule: if a reminder type is ignored for a week, stop sending it ([Reach Capital / Mazal](https://www.reachcapital.com/resources/thought-leadership/product-lessons-from-duolingos-former-chief-product-officer-jorge-mazal/)). Transactional types stay until the underlying bet resolves. Marketing stays off unless the user turns it on.
4. **Respect quiet hours and OS Focus.** Default 22:00–08:00 local; user-editable. BeReal’s official help already promises not to “crash your beauty sleep in the middle of the night” ([BeReal Help](https://help.bereal.com/hc/en-us/articles/15416869159197--Time-to-BeReal-Notification)). Settle reminders slip to 08:30 rather than firing at 01:00. No Time Sensitive bit on vanity events.
5. **No mascot guilt, no paid streak anxiety.** Do not impersonate a friend. Do not sell streak freezes or repairs. Loss aversion is already in “streak on the line”; that is enough, once a day, and only after a 3-day streak exists.
6. **Age and harm.** 18+ if IOUs ship. Streaks and leagues must remain skippable (Duolingo lets users disable leaderboards; Callit group ladders and rival streaks are opt-in or easy off). This is a friends-betting product, not a compulsion engine for solo play against the house.
7. **Share is explicit.** Wrapped-style cards post only when the user taps Share (Spotify’s documented share button, not an automatic wall).

---

## Prioritized top 10 to steal for v1

Ranked by expected return-loop impact, evidence quality, and what the current E/D backlog can actually ship. Deferred work is listed after the ten.

1. **Venmo-style friend feed as Home** — locks, takes, settles, flips. Evidence: Schulman’s 4–5 opens vs. a couple of transactions. **E7, D4, D1.**
2. **Rivalry ledger with a flip moment and share card** — the headline number plus D5/D6 ritual. Evidence: North Star “moments worth screenshotting”; Sleeper’s “gloat” hook after a scored event. **E7, D4, D5, D6.**
3. **Bet page as a live market** — price, implied %, movement arrow, picker avatars, tick tape. Evidence: Kalshi price-movement alerts exist as a first-class type; Sleeper GameDay is “when owners spend the most time looking at the app.” **E6, D2.**
4. **Lock-in ritual + “bet locked” / “someone took the other side” pushes** — the two-sided social contract. Evidence: every Callit bet is supposed to pull in a friend (Product goal 2); Kalshi trade confirmations and Sleeper away-from-app chat pushes are the analogous receipts. **E13, D2, D5, D6.**
5. **Settlement ritual + settle reminder** — close the loop or the ledger rots. Evidence: Kalshi “Market settlement” as its own type; Novig’s automatic close and Settled tab (Callit substitutes E8 voting). **E8, E7, D5.**
6. **Meaningful-action streak + once-daily at-risk push** — only after day 3, with a stop rule. Evidence: 10M+ one-year streaks and 34.7% DAU/MAU (Q4FY24); 84% CURR (Q2FY26); Mazal 4.5x DAU story includes streak work. **E9, D5.**
7. **Per-type notification controls, quiet hours, post-value permission** — the thing that keeps #4–#6 from destroying the channel. Evidence: Kalshi’s category matrix and marketing/activity split; Sleeper’s multi-layer mute; Duolingo/Mazal stop rule; BeReal night limit; FTC nagging guidance. **E13.**
8. **Group clubhouse (feed + one-line banter), not a full chat app** — system rows first, optional trash talk after a settle. Evidence: Sleeper’s own “single reason” claim for league chat; Mazal’s finding that stranger “clubs… died off very quickly.” **E7, D4.**
9. **Share cards for lock, result, and rivalry (weekly group ladder card too)** — marketing that users do for you. Evidence: Spotify’s 300M engaged users and 630M shares on Wrapped 2025 (official earnings). Annual Wrapped can wait; the card system cannot. **D6, E7, E9.**
10. **Rival / Friend streak, opt-in** — social commitment on an existing rivalry. Evidence: official +22% daily-lesson likelihood; one-third of DAUs (Q4FY24). **E7, E9, D4.**

**Explicitly not v1:** global anonymous leagues and Diamond-style promotion (use the friend-group Sunday ladder only); annual Wrapped (E11 P2, but log the counters now); BeReal two-minute windows or feed gating; Locket widgets / Live Activities (keep the numerals widget-ready); a streak-freeze shop; promotional “new bet for you” pushes (E10 suggestions stay in-app); any sportsbook outbound link.

---

## Screenshot index

Public images saved for internal research. Source URL is the page or asset they were taken from. Do not redistribute in the app or in marketing without a fresh license check.

| File | What it shows | Source |
| --- | --- | --- |
| `refs/duolingo-friend-streak-cover.png` | Official Friend Streak blog cover | [blog.duolingo.com/friend-streak](https://blog.duolingo.com/friend-streak/) (asset: `cover_FriendStreak.png`) |
| `refs/duolingo-leagues-cover.png` | Official Leaderboards / Leagues blog cover | [blog.duolingo.com/duolingo-leagues-leaderboards](https://blog.duolingo.com/duolingo-leagues-leaderboards/) (asset: `cover_howLeaderboardsWork.png`) |
| `refs/kalshi-home-desktop.png` | Kalshi home, numbers-first markets | Already in refs; public Kalshi marketing/product UI |
| `refs/kalshi-browse-mobile.png` | Kalshi browse on mobile | Already in refs |
| `refs/kalshi-market-detail.png` | Kalshi market detail (price, tape) | Already in refs |
| `refs/kalshi-notification-settings.png` | Official notification-settings illustration from Kalshi Help | [Manage your Kalshi email notifications](https://help.kalshi.com/en/articles/17297679-manage-your-kalshi-email-notifications) |
| `refs/novig-marketing.png` | Novig marketing / live-market surface | Already in refs; public Novig marketing |
| `refs/novig-odds-docs.png` | Novig odds documentation surface | Already in refs |
| `refs/sleeper-league-chat-2018.png` | League chat screenshot used on Sleeper’s official features blog | [Sleeper blog, Mar 5, 2019](https://sleeper.com/blog/what-features-does-sleeper-have-that-other-platforms-dont-have/) |
| `refs/sleeper-og.png` | Sleeper official OG / marketing | Already in refs |
| `refs/sleeper-fantasy-football.png` | Sleeper fantasy-football marketing | Already in refs |
| `refs/venmo-home.png` | Venmo home / feed surface | Already in refs |
| `refs/venmo-redesign-verge-lede.jpg` | Venmo redesign press photography | Already in refs |
| `refs/spotify-wrapped-2025-ux-header.png` | Official 2025 Wrapped user-experience newsroom header | [Newsroom, Dec 3, 2025](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/) |
| `refs/spotify-q4-2025-earnings-header.png` | Official Q4 2025 earnings newsroom header (Wrapped 300M / 630M cited on this page) | [Newsroom, Feb 10, 2026](https://newsroom.spotify.com/2026-02-10/spotify-q4-2025-earnings/) |
| `refs/locket-widget-techcrunch.webp` | Locket widget photography, TechCrunch lede (WebP) | [TechCrunch, Nov 3, 2025](https://techcrunch.com/2025/11/03/lockets-social-app-is-picking-up-steam-with-gen-alpha/) |

No comparable public BeReal in-product screenshot was saved; official behavior is cited from BeReal Help instead of a guessed UI capture.

---

## Also updated in this pass

[reference-odds.md](reference-odds.md) E3 note and TL;DR now match the Product decisions log: user-set or accepted lines override everything; otherwise 24h cache → The Odds API for real sports → cheapest OpenAI model (parse and estimate) → math engine as the floor.
