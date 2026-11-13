# Callit inspiration patterns

Research date: Friday, November 13, 2026 (America/New_York).  
Sources are cited in place. Do not treat this as a license to copy trademarks, assets, or copyrighted art — steal *mechanics and layout logic*, not logos or visual clones.

North Star must-haves this file maps to: (1) dead-easy bet creation, (2–3) AI / live odds and user-added lines, (4) share cards, (5) friends pick sides + stakes, (6) active ledgers + rivalry, (7) groups / leaderboards, (8) badges, (9) Wrapped recap, (10) game feel.  
Design tone: Kalshi / Novig market-style + Venmo social ledger. Dark, sharp, numbers-first. No generic gradients, purple-blob heroes, emoji soup, or cookie-cutter cards.

Teammate tags: **Callit Design** owns visual system, motion, typography, and share artifacts. **Callit Product** owns rules, loops, information architecture, and when a pattern appears.

---

## 1. Kalshi — market-style numbers first

Official product: [kalshi.com](https://kalshi.com/). Independent design-system capture: [Kalshi DESIGN.md (getdesign.md)](https://getdesign.md/design-md/kalshi). App UX summaries: [Betting.net Kalshi app review (2026)](https://www.betting.net/reviews/kalshi/app/), [PokerNews Kalshi review (2026)](https://www.pokernews.com/prediction-markets/kalshi/), [Deadspin Kalshi app review](https://deadspin.com/prediction-markets/kalshi/app/).

### 1.1 Dark, dense marketplace home (no marketing hero)

- **What it is.** Kalshi’s home is a dark dashboard: green wordmark on a cool near-black canvas (`#0a0c0f` / `#28cc95` in the design-system capture), category tabs (trending, sports, culture, etc.), a search field (“Trade on anything”), and a feed of market cards — “with no marketing headline at all.” Mobile uses a dark scheme so prices pop; desktop is more brokerage-like. See [getdesign.md](https://getdesign.md/design-md/kalshi) and [Betting.net](https://www.betting.net/reviews/kalshi/app/).
- **Why it works.** The product *is* the markets. Users arrive to trade, not to be pitched. Density plus typographic hierarchy makes probability the hero.
- **How Callit should use it.** Home/feed should open on live bets, not a gradient splash. Category chips for Sports / Games / Life / Groups. Search is “Bet on anything.” Featured bet card: question, two (or N) outcome rows, American odds + implied %, a thin sparkline, volume/picks footer. No hero illustration, no AI-blob background.
- **Teammate:** Callit Design (canvas, type, card anatomy). Callit Product (default home IA: feed of *your* bets and friends, not a public global casino lobby).
- **Maps to:** (4) shareable cards, (6) feed, (10) sharp game feel.

### 1.2 Binary (and multi-outcome) contract tile: chance % + Yes/No prices

- **What it is.** Most Kalshi contracts are a clear yes/no question with prices between $0.01 and $0.99 that *are* the implied probability. Detail pages show a chance percentage plus Yes/No price buttons, a chart, and a sticky trade ticket. Multi-candidate races add a multi-line price chart with time-range toggles. See [PokerNews](https://www.pokernews.com/prediction-markets/kalshi/), [Deadspin](https://deadspin.com/prediction-markets/kalshi/app/), [getdesign.md](https://getdesign.md/design-md/kalshi).
- **Why it works.** One number, one decision. Users do not have to decode a sportsbook parlay ticket to act.
- **How Callit should use it.** Every market is a sharp tile: line in condensed type, two big outcome buttons with American odds *and* implied %, tiny “why this line” under the fold. Multi-way (Catan 4-player, group eating race) stacks N rows with a bar, not a pie chart. Live-odds sparkline sits in the tile, not a separate analytics page.
- **Teammate:** Callit Design (tile, type, button hit targets). Callit Product (always show both American odds and %, default to moneyline + one O/U).
- **Maps to:** (1) easy creation output, (3) live odds, (5) pick a side.

### 1.3 Visible settlement rules on the market itself

- **What it is.** Each Kalshi contract includes detailed resolution rules and sources, in a collapsible “market rules” block of plain text — not buried in a legal footer. See [PokerNews](https://www.pokernews.com/prediction-markets/kalshi/) and [getdesign.md](https://getdesign.md/design-md/kalshi).
- **Why it works.** Disputes die when the rule is next to the bet.
- **How Callit should use it.** Every bet has a one-screen “How this settles” block generated with the lines (who decides, what counts, deadline, photo/score evidence). Creator-settle and group-vote modes both show this block before anyone locks a pick.
- **Teammate:** Callit Product (rule fields in the create flow). Callit Design (plain-text rules, not a modal wall of terms).
- **Maps to:** (1) creation, settlement trust, (5) stakes.

---

## 2. Novig — social sports trading, set-your-own line, transparent book

Official context and reviews: [SportsLine Novig promo / app walkthrough](https://www.sportsline.com/prediction/novig-promo-code/), [Action Network Novig review (2026)](https://www.actionnetwork.com/prediction-markets/novig), [Predictions Market Fans on Parlay Huddles](https://predictionsmarketfans.com/research/novig-expands-sports-trading-new-features), early product design notes by [Francesca Consagra](https://www.francescaconsagra.work/novig).

### 2.1 Trade slip that immediately states payout, with the book visible

- **What it is.** Tap a market, the choice drops into a trade slip; amount in, payout out, large confirm button. Novig puts the order book in the slip *by default* (SportsLine calls this best-in-class vs Kalshi/Polymarket extra clicks). Users can also set their own lines if someone will take the other side. See [SportsLine](https://www.sportsline.com/prediction/novig-promo-code/) and user comments in the [Action Network review](https://www.actionnetwork.com/prediction-markets/novig).
- **Why it works.** Transparency (“how much size at this price”) plus instant payout math removes the “am I getting juiced?” hesitation.
- **How Callit should use it.** Picking a side opens a compact slip: stake (meal / cents / tracked IOU / bragging), implied payout or “what you owe if you lose,” and a single confirm. If a friend proposes a custom line, show it as a distinct offer on the same bet, not a new thread. For live odds, a tiny depth cue is enough (“3 friends on AJ, 1 on Rishi”) — not a fake institutional order book.
- **Teammate:** Callit Design (slip, typography of payout). Callit Product (custom-line propose + approve / open-mode auto-add).
- **Maps to:** (3) live / user-added lines, (5) stakes.

### 2.2 Social ranks + “huddles,” not a lonely ticket

- **What it is.** A Social tab with leaderboards (profit, points, volume, biggest wins) filterable by period and league, plus Huddles / Parlay Huddles where people tail a featured parlay together. Privacy opt-out of ranks exists; points are a monthly reset rewards layer with no cash value. See [SportsLine](https://www.sportsline.com/prediction/novig-promo-code/), [Action Network](https://www.actionnetwork.com/prediction-markets/novig), [PMF on Huddles](https://predictionsmarketfans.com/research/novig-expands-sports-trading-new-features).
- **Why it works.** Sports fandom is communal; a solitary ticket is a commodity. Leaderboards make skill visible; huddles make watching a shared event.
- **How Callit should use it.** Group leaderboards (wins, win %, streak, net meals/IOUs) are first-class, scoped to the group, not a global shark pool. A “watch this bet together” state on game night (live picks + commentary) is the huddle analogue. Opt-out of appearing on any board that includes people outside the group.
- **Teammate:** Callit Product (board metrics, privacy). Callit Design (rank rows that look like a market tape, not a gamified trophy dump).
- **Maps to:** (7) groups / leaderboards, (6) rivalries, (10) game feel.

---

## 3. Venmo — activity feed as the social ledger

Sources: [Venmo privacy / feed rules (official help)](https://help.venmo.com/cs/articles/manage-your-venmo-privacy-settings-vhel351), [Usability Geek Venmo UX case study](https://usabilitygeek.com/ux-case-study-venmo-app/), [Page Flows: Venmo iOS activity feed](https://pageflows.com/post/ios/activity-feed/venmo/), [microinteraction analysis](https://blessingokpala.substack.com/p/microinteractions-that-matter-what).

### 3.1 Transactions as a social feed, not a bank statement

- **What it is.** Venmo’s home is a stream of payments: participants, a required contextual note, timestamp, likes/comments. Dollar amounts are hidden from non-participants; involved parties see green/red amounts. Feeds filter to Me / Friends / Public; Groups activity is visible to group members regardless of privacy. See [official help](https://help.venmo.com/cs/articles/manage-your-venmo-privacy-settings-vhel351) and [Usability Geek](https://usabilitygeek.com/ux-case-study-venmo-app/).
- **Why it works.** The feed turns a utility into a habit. Context (the note) is the content; money is private by default among strangers and visible to the parties who need it.
- **How Callit should use it.** The hero surface is an activity feed of *bets and ledger events*: “Akhil took AJ −120 vs Rishi, dinner on the loser,” “settled — Akhil +1,” “badge unlocked.” Money/meal amounts visible only to participants and the relevant group; public/share links never show dollar amounts unless the creator opts in. Filters: Me / Friends / Group. A note or one-line trash-talk field is required on create (this is the share-card headline). Reactions and comments are optional, small, and typographic — not a sticker pack.
- **Teammate:** Callit Design (feed row anatomy, privacy of amounts). Callit Product (privacy defaults, group visibility, “mark as paid / settled up”).
- **Maps to:** (6) active ledgers, (5) stakes, (4) sharing.

### 3.2 Rivalry / “top people” as the first social unit

- **What it is.** Venmo speeds sends with a “top people” list from frequent counterparties and a clear Me vs others distinction. The UX case study notes that “my payments” is the actually useful ledger; the public stranger feed is weaker. See [Usability Geek](https://usabilitygeek.com/ux-case-study-venmo-app/).
- **Why it works.** Most value is 1:1 recurring relationships (roommates, best friend), not a global social graph.
- **How Callit should use it.** Rivalry ledgers are the Venmo “top people” analogue and a North Star hero: a page per friend with all-time record, net meals/cents/IOUs, last 10, current streak, and a one-tap “rematch.” Do not build a public discovery feed of strangers’ bets in v1.
- **Teammate:** Callit Product (rivalry stats, rematch). Callit Design (1v1 ledger that feels like a scoreboard, numbers first).
- **Maps to:** (6) rivalry ledger, (7) groups as a later concentric circle.

---

## 4. Spotify Wrapped — story recap + share cards as marketing

Official: [2025 Wrapped user experience (Spotify Newsroom, Dec 3, 2025)](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/), [2025 Wrapped campaign / “visual mixtape”](https://newsroom.spotify.com/2025-12-03/wrapped-marketing-campaign/), [Spotify case study — Wrapped Party](https://ourcasestudy.byspotify.com/2025wrapped), motion system: [Rive on Wrapped 2025](https://rive.app/blog/spotify-used-rive-for-spotify-wrapped-2025). Design lessons (secondary): [UX Playbook](https://uxplaybook.org/articles/spotify-wrapped-ux-design-lessons).

### 4.1 Card-by-card story, designed as a share artifact first

- **What it is.** Wrapped is a paced, swipeable sequence of data stories (minutes, top artists, clubs, sprints), each with a share card meant to travel on Stories. 2025 was framed as a “visual mixtape”: reduced palette, bold type/images, reusable animated components that survive variable text and localization. Users share from in-experience, including to friends. See [Newsroom UX](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/), [campaign](https://newsroom.spotify.com/2025-12-03/wrapped-marketing-campaign/), [Rive](https://rive.app/blog/spotify-used-rive-for-spotify-wrapped-2025).
- **Why it works.** Data becomes social currency only when it is packaged as a beautiful, screenshot-ready object and revealed with anticipation — not dumped as a stats table.
- **How Callit should use it.** “Callit Wrapped” (year, season, or any date range; also per-group) is a 6–8 card story, not a dashboard: total bets, win %, biggest upset, nemesis, favorite category, best streak, badge wall, one “unhinged bet of the year.” Each card is a 9:16 OG image with condensed type, a single huge number, and almost no chrome. Brand the cards in Callit’s dark/sharp system — do **not** copy Wrapped’s doodle/mixtape textures or gradients (that would be the AI-slop / trend-chasing we are avoiding). Build the share card first, then the in-app story around it.
- **Teammate:** Callit Design (card system, motion, OG images). Callit Product (which stats, period picker, group vs personal).
- **Maps to:** (9) Wrapped, (4) sharing as the marketing engine, (8) badges.

### 4.2 Multiplayer recap (Wrapped Party)

- **What it is.** 2025 introduced Wrapped Party: invite up to nine friends, compare listening live, with leaderboards and awards. See [Spotify case study](https://ourcasestudy.byspotify.com/2025wrapped).
- **Why it works.** Recaps spread when they are a group event, not a solo screenshot.
- **How Callit should use it.** A group can play its Wrapped together: head-to-head nemesis cards, “who created the most bets,” “who never settled up.” This is a December / end-of-season ritual, not a weekly nag.
- **Teammate:** Callit Product (party flow). Callit Design (shared stage, not nine overlapping modals).
- **Maps to:** (7) groups, (9) Wrapped, (6) rivalries.

---

## 5. Duolingo — streaks, leagues, badges (habit, not candy)

Official: [How Duolingo Leaderboards and Leagues Work](https://blog.duolingo.com/duolingo-leagues-leaderboards/), [How we built Friend Streak](https://blog.duolingo.com/product-lessons-friend-streak/). Product history: [Lenny’s Newsletter interview with Jorge Mazal](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth). Secondary teardown: [Quaranta on Duolingo gamification](https://davquar.it/post/hci/duolingo-gamification/).

### 5.1 Streaks with loss aversion, plus a friend streak

- **What it is.** A streak is consecutive days of completing the core action (one lesson). Optimizations that moved retention: late “streak saver” notifications, calendars, freezes, weekly celebration images you can share. Friend Streak lets you share a streak with up to five friends; learners with at least one were 22% more likely to complete a daily lesson (Duolingo’s published figure). See [Mazal / Lenny](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth) and [Friend Streak post](https://blog.duolingo.com/product-lessons-friend-streak/).
- **Why it works.** The cost of breaking a long streak grows over time. Accountability to a friend is stronger than a private counter.
- **How Callit should use it.** Streak = consecutive days with a *meaningful* action: creating, picking, or settling a bet — not a hollow open-the-app check-in. Show the number in the header in sharp type. Optional Friend / Rival streak: “you and TJ both locked a pick today.” Notifications should be late and rare, not spammy. No cartoon owl, no freeze-item shop — that would fight the market tone.
- **Teammate:** Callit Product (what counts, friend-streak rules). Callit Design (header pill, a severe “streak broken” state).
- **Maps to:** (8) badges / habit, (10) come back, (6) rivalries.

### 5.2 Weekly leagues with promotion and relegation

- **What it is.** Users are auto-opted into a weekly league, matched with similar recent engagement and timezone, and rise or fall through a ladder of leagues (today, 10 leagues up to Diamond, plus occasional Diamond Tournament). The mechanic was adapted from FarmVille 2 but *without* extra chores — you climb by doing the normal activity. See [Duolingo blog](https://blog.duolingo.com/duolingo-leagues-leaderboards/) and [Mazal](https://www.lennysnewsletter.com/p/how-duolingo-reignited-user-growth).
- **Why it works.** A weekly reset gives a fair fight; promotion/relegation creates long-term progress beyond “I won this week.”
- **How Callit should use it.** Skip global stranger leagues in v1 (the friend graph is small). Use the *shape* inside a group: a weekly group ladder (wins or units) that resets Sunday in the group’s timezone, with last week’s champ carrying a badge. That is leagues without a fake global rating.
- **Teammate:** Callit Product.
- **Maps to:** (7) group leaderboards, (8) badges.

### 5.3 Named achievements, not a badge salad

- **What it is.** Duolingo awards named milestones (weekly streak art, monthly-challenge badges, league achievements for 1st / top-3 / promotion). See [Quaranta](https://davquar.it/post/hci/duolingo-gamification/) and the [leagues blog](https://blog.duolingo.com/duolingo-leagues-leaderboards/).
- **Why it works.** A few named, brag-worthy objects beat a grid of 80 grey icons.
- **How Callit should use it.** Ship a short, sharp set: First Bet, Hot Streak 3/5/10, Underdog (+300 or longer), Rivalry King, Group Champ, Settle-up Saint, Creator milestones, Night Owl. Unlock as a full-screen typographic moment + optional share card. Display as a tight metal/stamp row on the profile — no emoji soup.
- **Teammate:** Callit Design (badge marks). Callit Product (rules, unlock events).
- **Maps to:** (8) badges, (4) share, (9) Wrapped inclusion.

---

## 6. Additional game / social UIs

### 6.1 Sleeper — chat-native league clubhouse

Sources: [Sleeper official redesign post](https://sleeper.com/blog/sleepers-app-redesign-whats-new/), [Bona Park: Sleeper communication UX](https://www.bona-park.com/uxui/sleeper), [Sheng Liang redesign case](http://syliang.com/case-studies/sleeper-redesign.html).

- **What it is.** Sleeper treats the league as a clubhouse: a unified message center (DMs, league chat, mentions, unread badges), bottom tabs that keep social, scores, and tools equally reachable, and conversation around a shared roster / live game. See [Bona Park](https://www.bona-park.com/uxui/sleeper) and the [official redesign notes](https://sleeper.com/blog/sleepers-app-redesign-whats-new/).
- **Why it works.** Fantasy retention is the group chat. The product lives where the trash talk already is.
- **How Callit should use it.** Each group and each live bet gets a thin, chat-like timeline (picks, line changes, settle votes, reactions) — not a full Slack. Mentions and unreads belong in one inbox. Do not bury the group inside a generic “activity” tab.
- **Teammate:** Callit Product (inbox IA). Callit Design (compact timeline on the bet page).
- **Maps to:** (7) groups, (6) feed, (10) game feel.

### 6.2 Underdog — pick cards and a persistent slip

Sources: [David Gamboa on Underdog’s brand](https://www.gambi.art/creative-direction/underdog), [PicksAndParlays Underdog review](https://picksandparlays.net/reviews/underdog), [Madeline Jimenez product work](https://www.madelinejimenez.com/underdog-fantasy/).

- **What it is.** Underdog Pick’em is a lobby of higher/lower player-prop cards with sport filters and a persistent slip (picks, entry, multiplier, payout). The visual brand is bold, high-contrast, sports-forward rather than generic fintech. See [Gamboa](https://www.gambi.art/creative-direction/underdog) and [PicksAndParlays](https://picksandparlays.net/reviews/underdog).
- **Why it works.** One card = one decision. The slip makes commitment visible without leaving the lobby.
- **How Callit should use it.** Pickup / prop templates (O/U 15.5 threes, first-to-5, burrito speed) should feel like Underdog pick cards: one line, two fat buttons, slip that accumulates legs if someone builds a “night card.” Keep Callit’s type sharper and more market-like than Underdog’s louder brand, but steal the card+slip loop.
- **Teammate:** Callit Design (prop card + slip). Callit Product (multi-leg night card, later).
- **Maps to:** (1) easy creation, (5) pick sides, (10) game feel.

### 6.3 Clash Royale — short sessions, clan identity, paced rewards

Sources: [Game Developer: Breaking down Clash Royale](https://www.gamedeveloper.com/design/breaking-down-supercell-s-next-hit-clash-royale), [Deconstructing Clash Royale](https://www.gamedeveloper.com/business/deconstructing-clash-royale), [Clash Royale clan score (official support)](https://support.clashroyale.com/hc/en-us/articles/49484906189083-Clan-Score), [The Rookies: UX in Clash Royale](https://www.therookies.co/blog/education/game-design-ux-best-practices-detailed-breakdown-of-clash-royale).

- **What it is.** Matches are short; core actions sit in the lower third for one-hand play; clans have chat, donations, and a shared clan score so individual trophies feed a group rank. Chests and crown chests pace rewards without blocking play. See the [Game Developer design piece](https://www.gamedeveloper.com/design/breaking-down-supercell-s-next-hit-clash-royale) and [clan score docs](https://support.clashroyale.com/hc/en-us/articles/49484906189083-Clan-Score).
- **Why it works.** You can finish a loop in a minute, and your performance still matters to a small tribe.
- **How Callit should use it.** Creating or picking a bet must be a one-thumb, sub-30-second loop (big lower-screen actions). Groups are “clans”: a shared score, a chat/timeline, a weekly chest-like reward that is just a badge or Wrapped teaser — never a pay shop. Animations on settle and badge unlock should feel like a match-end, not a Lottie confetti bomb.
- **Teammate:** Callit Design (thumb-zone, settle/badge motion). Callit Product (group score formula).
- **Maps to:** (7) groups, (8) badges, (10) 3D/animation game feel — use motion on numbers and figures, not decorative 3D junk.

### 6.4 BeReal — authenticity, a daily cue, late posts are labeled

Sources: [BeReal CHI 2024 paper](https://dl.acm.org/doi/full/10.1145/3613904.3642690), [“Sharing, Not Showing Off” (arXiv)](https://arxiv.org/html/2408.02883v1).

- **What it is.** A once-a-day random prompt; two minutes to post front+back camera; you generally post before you browse; late posts are marked; the feed is unpolished and ephemeral. See the [CHI paper](https://dl.acm.org/doi/full/10.1145/3613904.3642690) and [arXiv analysis](https://arxiv.org/html/2408.02883v1).
- **Why it works.** Constraint creates honesty and a reason to open the app *today*. The label on late posts protects the ritual.
- **How Callit should use it.** Optional daily “Call of the Day” for a group (one prompt, 2-hour window) — e.g. tonight’s pickup line, or “who does the dishes.” Late picks are marked `late` and may be locked out of the streak. Do not copy the dual-camera UI. This is a habit hook, not the whole product.
- **Teammate:** Callit Product (prompt + late rule). Callit Design (late badge, countdown — typographic, not neon).
- **Maps to:** (1) easy creation, (10) come back, (7) groups.

---

## 7. Priority build order (for both teammates)

1. **Bet tile + pick slip + settlement rules** (Kalshi + Novig) — Design + Product. Unlocks must-haves 1, 3, 5.
2. **Friends-only feed + rivalry ledger** (Venmo) — Design + Product. Unlocks must-have 6. Privacy of amounts is not optional.
3. **Share / OG bet cards** (Wrapped thinking, applied to every bet, not just year-end) — Design. Unlocks must-have 4 (marketing engine).
4. **Group clubhouse + weekly board** (Sleeper + Duolingo-shaped ladder) — Product, then Design. Unlocks must-have 7.
5. **Streaks, short badge set, Friend/Rival streak** (Duolingo, BeReal late label) — Product + Design. Unlocks must-haves 8, 10.
6. **Callit Wrapped story + group party** (Spotify) — Design leads cards; Product defines stats. Unlocks must-have 9.
7. **Game feel pass** (Clash Royale session length + match-end motion; Underdog prop cards) — Design, after the information design is sharp.

If a pattern fights the tone (pastel gamification, emoji confetti, public stranger feeds, fake order books), drop it.
