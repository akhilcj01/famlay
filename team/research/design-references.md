# Callit design references

Research date: Friday, November 13, 2026 (America/New_York).  
Prepared for Callit Design. Steal *layout logic, information hierarchy, and interaction mechanics* — not logos, mascots, trademarks, or a visual clone of any product.

**New product metaphor:** a season-long fantasy-style ledger with each friend (and each group), not a public casino lobby.  
**Hard constraints:** zero emojis in the UI system; zero AI slop (no generic gradients, purple-blob heroes, cookie-cutter cards, canned “listening” animations, or emoji soup). Concrete patterns beat adjectives.

North Star this file serves: easy bet creation, live / user-added lines, share loops, friends picking sides, **active ledgers and rivalries as the hero**, group leaderboards, badges, personalization / Wrapped, and a dark, sharp, numbers-first feel (Kalshi / Novig + Venmo).

Prices, scores, volumes, and records in screenshots are from the capture moment and will change. They are layout evidence, not facts to reproduce.

---

## 1. Fantasy league home, matchup, standings, and head-to-head

The season-long 1v1 (and group) ledger should feel like a fantasy football clubhouse: a league you live in all year, not a one-off slip.

### 1.1 League / home: stacked matchup previews, not a marketing hero

**Pattern.** Yahoo Fantasy’s 2025 home refresh puts *more matchups on screen at once* (Yahoo says up to 50% more in view), tightens padding, and makes the whole matchup preview tappable. A later official walkthrough of the same home pattern shows, on one phone screen: sport filters (All / Football / Basketball / Baseball); a stack of league cards; each card with league name, a “My team” affordance, two team names, **large live scores**, smaller projected totals under the avatars, and a win-probability bar (“88% Win / 12%,” or a “SAFE” state). Bottom nav is Home / News / Scores.

ESPN’s official 2025 app refresh does the same job a different way: the home screen opens on *your* current matchup, with “My Team” and “Matchup” as the two primary actions, plus a weekly rankings module for the starting lineup.

Sleeper’s official positioning is that the product is a social clubhouse first: in-app league chat (reactions, GIFs, trash talk) is the feature they lead with on the Fantasy Football marketing page, next to a phone mock of a live matchup with chat bubbles over it.

**Why it works.** Fantasy retention is “how am I doing against the people I care about, this week and this season.” Home is a scoreboard of relationships, not a storefront.

**How Callit should adopt it.** Home is a stack of *friend ledgers* and *group ledgers*, not a global market feed. Each row/card: two names (or a group name), season record (`W-L-T`), the current open bet or “this week’s” net as the large score, a smaller projection or implied-probability line, and a thin status bar (ahead / behind / settled). Tapping the card opens that rivalry or group. A typographic “My ledger” control can jump to the user’s own profile. No hero illustration, no emoji avatars as the system (initials or tasteful 3D figures later). Keep density high and padding tight, as Yahoo explicitly did in 2025.

**Sources.** [Yahoo Fantasy app refresh (Aug 21, 2025)](https://sports.yahoo.com/fantasy/article/yahoo-fantasy-app-gets-a-refresh-just-in-time-for-the-season-125513277.html); [ESPN Fantasy Football 2025 press release (Aug 7, 2025)](https://espnpressroom.com/press-release/espn-fantasy-football-30th-anniversary-new-design-new-features-all-new-fantasy-app-for-2025/); [Enter The Net ESPN app walkthrough (Sep 3, 2025)](https://enterthenet.com/essay/espn-fantasy-football-poking-around-the-app/); [Sleeper Fantasy Football](https://sleeper.com/fantasy-football/).

![Yahoo Fantasy home: stacked league matchup previews with live scores, projections, and win-probability bars. Official product shot from Yahoo’s Aug 21, 2025 refresh article (Photo: Taylar Sievert / Yahoo Sports).](refs/yahoo-fantasy-home-matchups.png)

*Source: official image in [Yahoo’s 2025 refresh article](https://sports.yahoo.com/fantasy/article/yahoo-fantasy-app-gets-a-refresh-just-in-time-for-the-season-125513277.html), downloaded from Yahoo’s creatr CDN.*

![Sleeper Fantasy Football marketing: in-app chat positioned as the differentiator, with a live matchup phone mock and trash-talk bubbles.](refs/sleeper-fantasy-football.png)

*Source: headless capture of [sleeper.com/fantasy-football/](https://sleeper.com/fantasy-football/), November 13, 2026.*

---

### 1.2 Matchup: pinned score, side-by-side lines, projections vs actual, swipe to the rest of the league

**Pattern (Yahoo, current).** The Matchup tab uses a four-tab local nav (Team / Matchup / Players / League). A *pinned header* holds both sides’ names, avatars, large live totals, smaller projected totals, and a split win-probability bar. Adjacent matchups peek off the left and right edges of that header so you can swipe without leaving the page — Yahoo’s official Aug 28, 2026 note calls this out and says the order mirrors the Fantasy Feed carousel. Below: a week pager, “All Matchups,” and a side-by-side roster. Each player row is `name + actual (bold) + projection (smaller)` on one side, position in the center, opponent and game state on the other (`Final (W)`, `Q2 10:15`, kickoff time). The leading side of a player pairing can be washed in a quiet green. Official Yahoo Help also lists: previous/future weeks, actual and projected points, side-by-side rosters, and picking a winner for each league matchup (an intra-league game).

**Pattern (ESPN, official 2025).** “Updated Matchup View” gives a quick view of *all* league matchups, swipe from matchup to matchup for detailed scoring, and scroll player scores *while the game score stays pinned at the top*. “Live In-Game Projections” update on both the matchup and roster screens as the real games unfold. Enter The Net’s 2025 walkthrough adds: starters shown alongside the opponent’s, live fantasy points, which players are on the field / in the red zone, and left/right scroll to other league games.

**Pattern (Sleeper).** Official feature writing describes GameDay as the moment owners stare at the app: “fastest scores,” live play-by-play *with contextual fantasy points*, box scores already converted to the league’s scoring, and a field UI for how far a player is from the end zone. Community feedback (not a shipped Sleeper screenshot) repeatedly asks for a denser “player | score || score | player” table and for swiping between matchups — Yahoo and ESPN already shipped the swipe.

**Why it works.** The header answers “who is winning *right now*.” The rows answer “why.” Swiping treats the whole league as one Sunday, which is how trash talk actually happens.

**How Callit should adopt it.** Every friend ledger and every group week gets a Matchup screen:

1. **Pinned header** that never scrolls away: two names, season record, current open-bet net or live total, implied win % or a simple ahead/behind bar, and peeks of the previous/next friend or group matchup.
2. **Rows are bets, not roster spots.** Left side / right side / the line. Show the user’s pick, the live or settled result, and the original line/odds. Use tabular numerals. A quiet fill can mark the side that’s winning, not a neon glow.
3. **Actual vs projection (or implied).** Yahoo’s pairing of a large actual and a smaller projection is the model. For an open Callit bet, actual = current score or live probability; projection = the posted line or AI odds. When a number is beating or trailing its line, a single typographic color shift (up/down) is enough.
4. **Week / season pager** on the same screen (Yahoo’s “Week 12” control). The metaphor is a season, so history is one swipe away, not a buried settings page.
5. Do not add a mid-page ad unit the way the Yahoo pre-game matchup photo does.

**Sources.** [Yahoo Help: Matchup tab (SLN26266)](https://help.yahoo.com/kb/SLN26266.html); [Yahoo: swipe between matchups (Aug 28, 2026)](https://sports.yahoo.com/fantasy/article/swipe-between-matchups-and-keep-tabs-on-your-whole-league-at-once-125600856.html); [ESPN 2025 press release](https://espnpressroom.com/press-release/espn-fantasy-football-30th-anniversary-new-design-new-features-all-new-fantasy-app-for-2025/); [Enter The Net](https://enterthenet.com/essay/espn-fantasy-football-poking-around-the-app/); [Sleeper: features vs other platforms](https://sleeper.com/blog/what-features-does-sleeper-have-that-other-platforms-dont-have/).

![Yahoo Fantasy Matchup tab: pinned scores with adjacent-matchup peeks, win-probability bar, and side-by-side actual vs projected player rows. Official UI from Yahoo’s swipeable-matchups article.](refs/yahoo-fantasy-swipe-matchups-ui.png)

*Source: official UI image `19-swipeable-matchups-1_1608.png` from [Yahoo’s Aug 28, 2026 article](https://sports.yahoo.com/fantasy/article/swipe-between-matchups-and-keep-tabs-on-your-whole-league-at-once-125600856.html).*

![Yahoo Fantasy Team tab: starters grouped at the top; each row is position, player, opponent/kickoff, and a Points / Proj (Min–Max) column. Official product shot from the Aug 21, 2025 refresh (Photo: Marvin Williams / Yahoo Sports).](refs/yahoo-fantasy-team-starters.png)

*Source: official image in [Yahoo’s 2025 refresh article](https://sports.yahoo.com/fantasy/article/yahoo-fantasy-app-gets-a-refresh-just-in-time-for-the-season-125513277.html).*

**Note on ESPN screenshots.** ESPN’s Aug 7, 2025 press kit publishes marketing key art, not a UI capture of the new matchup view. Do not treat `refs/espn-fantasy-2025-key-art.png` as a screen to copy; use the written patterns above.

---

### 1.3 Standings: a dense table of record, points, and streak

**Pattern.** A public Yahoo H2H league home ([The Gridiron, week 10, 2026 season](https://football.fantasysports.yahoo.com/f1/2068?lhst=stand)) shows two stacked blocks:

- **Matchups list.** Each pairing is: team name, `W-L-T` and place (`7-2-0 | 1st`) under the name, avatar, **large actual score**, **smaller projected score** (green when the live total is outpacing the projection, red italic when it is behind), and `vs`. Week pager at the right. A “Biggest Blowout of the Week” rail sits beside it.
- **Standings table** immediately below, with tabs for Standings / Schedule / Playoffs / Ratings & Levels / All Time. Columns, in order: **Rank, Team, W-L-T, PF, PA, Streak, Waiver, Moves.** Streaks are typographic (`W-2`, `L-1`), not flame icons. The page text captured on November 13, 2026 listed, for example, HTTR at `7-2-0`, PF `1241.26`, PA `1076.94`, streak `W-2`. Last standings update on that page: Thursday, November 12, 2026, 2:56 AM ET (America/New_York). Yahoo’s earlier season-end view of the same league also marked clinched playoff spots with an asterisk on the rank.

ESPN’s official help and 2010s “Fantasy Football 101” still describe league home as the place you find standings, schedule, and a recap / message board; the 2025 League tab (per Enter The Net and the 2025 tutorial) holds scoreboard, standings, schedule, playoff bracket, message board, recent activity, and league history.

**Why it works.** Rank without a record is trivia. `W-L-T + PF/PA + streak` tells you who is hot, who is lucky, and who you still have to beat. All-time and schedule tabs make the *season* (and the league’s history) first-class.

**How Callit should adopt it.** Every group gets this exact table shape, with typographic streaks and tabular numerals:

| Rank | Friend | W-L-T | Units / pts for | Units / pts against | Streak |
|------|--------|-------|-----------------|---------------------|--------|

A 1v1 rivalry page uses the same numbers as a header (`Akhil 7-3-0 vs TJ`, streak `W-3`), not a cartoon trophy. Offer **Season** and **All-time** toggles (Yahoo’s “All Time” tab). Do not invent flame or emoji streak badges.

**Sources.** Live public page [football.fantasysports.yahoo.com/f1/2068?lhst=stand](https://football.fantasysports.yahoo.com/f1/2068?lhst=stand) (captured Nov 13, 2026); [ESPN: change schedule / H2H matchups](https://support.espn.com/hc/en-us/articles/360000088771-Change-League-Schedule-and-or-Head-to-Head-Matchups-LM-Leagues); [Enter The Net](https://enterthenet.com/essay/espn-fantasy-football-poking-around-the-app/).

![Public Yahoo Fantasy league home: week matchups (actual over projection, record and place under each name) and the standings table (Rank, W-L-T, PF, PA, Streak, Waiver, Moves).](refs/yahoo-fantasy-public-standings-table.png)

*Source: headless capture of the public Gridiron league page, November 13, 2026. Layout only; do not copy team names or marks into the product.*

---

### 1.4 Head-to-head history, trash talk, and the clubhouse

**Pattern (Sleeper, official).** Sleeper’s own support piece on switching from ESPN/Yahoo says the product “is built like a messenger app” and that “modern league chat is critical to running a league, including organizing the draft, staying informed with leaguemates, making trades, and trash talking.” League chat surfaces adds/drops/waivers, weekly reports, commissioner rule changes, photos, polls, and is synced on mobile and web. The Fantasy Football page calls in-app chat “the one and only of its kind.” A product-design case on the Message Center (by a Sleeper product designer) describes a unified hub for DMs + notifications, unread badges, **league-of-origin labels** so a message is never orphaned from its league, a Mentions page, and swipe-to-reply. Official 2023 redesign notes added a dedicated Scores tab so users can “jump between live stats and scores across all games and your fantasy players.”

An official March 2019 Sleeper blog post published a league-chat screenshot (2018 season UI): left rail of leagues and DMs, a playoff bracket with actual-over-projection scores in the center, and a chat column where waiver moves appear *in the same stream* as trash talk. That UI is dated; the pattern (clubhouse + scores + chat in one place) is not.

**Pattern (ESPN).** League home historically reserved space for an LM note, recent activity, league chat / smack talk, and optional weekly recaps ([ESPN Fantasy Football 101](https://www.espn.com/espn/print?id=19541264)). The 2025 app adds a league chat / DMs entry on the team surface (2025 tutorial).

**Pattern (Yahoo).** Chat sits as an icon in the matchup/team header (visible on the official Team and Matchup shots above). It is present, but it is not the product the way it is on Sleeper.

**Pattern that is *not* shipped, but is the right Callit instinct.** A July 2025 r/SleeperApp concept asked for a matchup-history toggle showing *current-season and all-time records against this opponent* on the matchup screen itself. Commenters said it would make trash talk sharper in long-running home leagues. That is exactly the Callit rivalry ledger. Do not present the Reddit mock as official Sleeper UI.

**Why it works.** The season is a story you tell with the same eight or twelve people. Chat fails if it is a generic Activity tab. H2H history fails if it is buried in settings.

**How Callit should adopt it.** Each friend ledger and each group is a clubhouse:

- A thin timeline on the ledger: picks, line changes, settle votes, typographic reactions. Mentions and unreads live in one inbox, each row labeled with the group or friend it came from (Sleeper Message Center).
- **H2H history is on the matchup header, not in a settings graveyard:** season record, all-time record, current streak, last five results. This *is* the north-star rivalry ledger.
- Trash talk is allowed; the visual system is not emoji-led. Prefer short typographic reactions and a small Phosphor set (see §5). Do not ship a GIF keyboard as a default chrome element.
- Weekly “report” moments (Sleeper’s weekly league reports that land in chat) can double as share cards.

**Sources.** [Sleeper: why switch](https://support.sleeper.com/en/articles/1876048-why-you-should-switch-to-sleeper); [Sleeper features post, incl. 2018 chat screenshot](https://sleeper.com/blog/what-features-does-sleeper-have-that-other-platforms-dont-have/); [Sleeper 2023 redesign](https://sleeper.com/blog/sleepers-app-redesign-whats-new/); [Bona Park: Sleeper Message Center](https://www.bona-park.com/uxui/sleeper); [r/SleeperApp matchup-history concept (Jul 24, 2025) — community mock, not official UI](https://www.reddit.com/r/SleeperApp/comments/1m89hbs/concepts_matchup_history_stats_matchup_screen_ui/).

![Historical official Sleeper screenshot (2018 season, published on Sleeper’s March 2019 features blog): league rail, bracket with actual-over-projection scores, and chat/waiver stream in one clubhouse.](refs/sleeper-league-chat-2018.png)

*Source: [Sleeper blog, March 5, 2019](https://sleeper.com/blog/what-features-does-sleeper-have-that-other-platforms-dont-have/). Dated UI — use the *structure*, not the 2018 chrome or the GIF in the thread.*

---

## 2. Kalshi and Novig: market and odds-board UI

### 2.1 Market cards and Yes / No price buttons (Kalshi)

**Pattern.** Kalshi’s public home is a dark, dense marketplace: green wordmark, category tabs, a search field that says **“Trade on anything,”** and no marketing headline. Featured modules pair a question with a **multi-line price chart** and outcome percentages. The browse grid is the component to copy: each card is a question, two (or more) outcome rows, a thin probability bar, a payout multiple (e.g. `3.66x`) and/or a **green-outlined percentage pill**, and a volume footer. Live events get a small red LIVE tag.

A public market detail (example captured Nov 13, 2026: [Who will be the next CEO of NVIDIA?](https://kalshi.com/markets/kxnvdaceo/next-nvidia-ceo/kxnvdaceo-29jan)) is a two-column layout:

- Left: rules banner, large condensed title, colored legend (`Ian Buck 31%`), a **multi-line odds-movement chart** with range toggles (`1D / 1W / 1M / ALL`), volume, then an outcome table. Each outcome row: identity, **Chance %** with a tiny up/down tick, and two pills — **Yes 31¢** (green outline/fill) and **No 70¢** (red/gray outline).
- Right, sticky trade ticket: Buy / Sell, selected outcome, **YES / NO price pills**, a dollars input, odds, implied chance, max payout, and a single primary CTA.

Kalshi’s own brand kit states that **Kalshi Sans** is the primary typeface, in three widths (standard, Condensed, XCondensed) and five weights (Light to Bold). “Use the standard width for most text; reserve Condensed and XCondensed for tight spaces such as data tables, tags, or dense UI labels. Never substitute a system font.” It is **proprietary and not publicly available.** Official core brand colors on the same kit include white `#FFFFFF`, light gray `#F5F7F4`, dark-mode green `#00DD94`, light-mode green `#00B67A`, dark green `#014737`, and a near-black `#050D0A`. An independent design-system capture of the live product also records a cool near-black canvas around `#0a0c0f` and a product green around `#28cc95`, with yes/no action colors in the same family as the green and a red in the `#d91616` / `#ff4d6a` range — useful as *observed product tokens*, not as a license to copy the brand.

**Why it works.** One question, one number, two actions. Probability *is* the typography. Condensed type lets a data-dense board stay calm.

**How Callit should adopt it.** Every bet is a Kalshi-style tile and a Kalshi-style detail page. Outcome buttons always show **American odds and implied %** (Callit is a friends book, not a CFTC contract — do not copy the ¢ contract language blindly, but keep the two-button clarity). Multi-way bets (Catan, group eating race) stack N rows with a bar, not a pie. A sparkline lives *on the tile*. The sticky ticket is how a friend adds or takes a line. Search placeholder: “Bet on anything.” Do **not** ship Kalshi Sans; see the type recommendation in §5. Do not copy the wordmark, green as a trademark, or “Trade on anything” verbatim.

**Sources.** [kalshi.com](https://kalshi.com/) and [kalshi.com/browse](https://kalshi.com/browse); [Kalshi Brand Kit](https://kalshi.com/brandkit) (fonts and official palette); [Kalshi DESIGN.md capture (getdesign.md)](https://getdesign.md/design-md/kalshi); [Betting.net Kalshi app review (2026)](https://www.betting.net/reviews/kalshi/app/).

![Kalshi home: dark dense marketplace, “Trade on anything” search, featured chart, category tabs. Headless capture, Nov 13, 2026.](refs/kalshi-home-desktop.png)

![Kalshi browse grid: question, two outcome rows, probability bar, percentage pills, volume. Desktop capture, Nov 13, 2026.](refs/kalshi-browse-desktop.png)

![Same browse grid at 390×844. Note the lower tab bar (Predict / Live / Search / Social) and how the percentage pills stay the hero.](refs/kalshi-browse-mobile.png)

![Kalshi market detail: multi-line odds chart, Yes/No cent buttons, sticky ticket with YES/NO pills, chance %, and rules banner. Public page, Nov 13, 2026. Do not copy market prices or marks into the product.](refs/kalshi-market-detail.png)

![Kalshi Brand Kit typography section: Kalshi Sans in standard, Condensed, and XCondensed. Proprietary — inspiration only.](refs/kalshi-brandkit-typography.png)

*All Kalshi frames: headless captures of public pages on November 13, 2026, plus the official [Brand Kit](https://kalshi.com/brandkit).*

---

### 2.2 Price ladders and “make or take” (Novig)

**Pattern.** Novig is a peer-to-peer exchange. Official affiliate docs describe an **order-book odds screen**: each outcome has a ladder of resting bids, **best price first**, depth 1–20. A price is a **probability written as a decimal** (e.g. `0.665`). The price you *show* for one outcome is `1 - best bid on the other side`, with size in contracts. Last trades are a separate list (newest first). Live updates go over a websocket. Reviews of the product UI describe an exchange-style board with back/lay (take or make), stake entry, and a ticket that shows profit / liability.

Novig’s public marketing site (`novig.us` / `novig.com`) was behind a bot-captcha from this environment on Nov 13, 2026, and a previously published brand-guidelines host (`novigbrandguidelines.vercel.app`) returned `DEPLOYMENT_PAUSED`. So font and color notes below are labeled by source strength:

- An unofficial site extraction of `novig.us` recorded a **dark canvas `#050505`**, primary `#7ACFFF`, accent `#CEFF80`, **Inter for body**, and **Monument Extended for headings**. Treat this as observed marketing, not an official kit, and do not ship Monument Extended / ABC Monument Grotesk without a Dinamo license ([ABC Monument Grotesk](https://abcdinamo.com/typefaces/monument-grotesk) is a commercial typeface).
- A Novig Webflow CDN marketing still (`NovigInLine`) is saved in `refs/novig-marketing.png`.

**Why it works.** User-added lines only make sense if you can *see* the other prices and sizes. A ladder is more honest than a single “the odds are X” number.

**How Callit should adopt it.** On a bet detail, under the Yes/No (or two-sided) buttons, show a compact **friends ladder**: each custom line a friend has posted, best first, with size (or “how many friends are on this number”). Default action is *take* a friend’s line; an advanced control *makes* a new line (north star: users can add their own lines/odds). Do not fake a public order book or a betting-exchange depth chart for a six-person group — three to seven typographic rows are enough. Use tabular decimals and American odds side by side.

**Sources.** [Novig docs: Odds Screens](https://docs.novig.com/affiliates/odds-screens) (official, verified); [NoVig Exchange Review (2025)](https://bestforguide.com/novig-exchange-review-2025-peer-to-peer-betting-tighter-prices-low-fees/) (secondary UX description); [CharacterQuilt Novig extraction](https://www.characterquilt.com/branding/novig) (unofficial snapshot of `novig.us`).

![Novig official docs: order book as a probability ladder, best price first, “price to show = 1 − best bid on the other outcome.”](refs/novig-odds-docs.png)

*Source: headless capture of [docs.novig.com/affiliates/odds-screens](https://docs.novig.com/affiliates/odds-screens), November 13, 2026.*

![Novig marketing still from Novig’s own Webflow CDN (used here as a color/type mood reference, not a UI spec).](refs/novig-marketing.png)

*Source: `https://cdn.prod.website-files.com/642ae772b9f3360398a9d449/68a6927d89668d6f8832a00e_NovigInLine%20(5).png`.*

---

## 3. Voice-first entry: “What’s the line today?”

Build four explicit states — **idle, listening, thinking, responding** — even when a source product does not name them that way. Official docs often under-specify the visuals; the rules below only use what can be cited, then map them onto Callit.

### 3.1 What the source products actually do

**ChatGPT Voice (official).** OpenAI’s product page and help center: start from a **voice icon** in the lower right; pick a voice; start talking; **you can interrupt anytime**; “see the full transcript by tapping the orb,” then tap again to return to a simpler view. Live voice “can listen and speak at the same time.” The official marketing frame is a single soft **orb** on a dark phone screen. TechCrunch, reporting the September 24, 2024 rollout (image credited to OpenAI), says Advanced Voice Mode is “represented by a **blue animated sphere**,” replacing earlier animated black dots. OpenAI’s help center does **not** publish a named palette of idle / listening / thinking / responding orb states. An independent interaction analysis ([Interface Lineage](https://interfacelineage.com/chatgpt-advanced-voice-mode)) argues the orb is an **amplitude-driven form for both listening and speaking**, so interruption is visible as the pulse shifts from model output back to the user’s voice — useful as analysis, not as an official spec.

**Siri.** Apple’s current HIG page is mostly App Intents and response-content guidance ([Siri HIG](https://developer.apple.com/design/human-interface-guidelines/siri), markdown also at [siri.md](https://developer.apple.com/design/human-interface-guidelines/siri.md)). It does not, in the current text, define a four-state waveform. What *is* documented elsewhere: on iPhone (and, since watchOS 5, Apple Watch Series 4) the Siri waveform “does reflect the actual speech input; the waves bounce around a lot when speaking, and die away when the user takes a breath.” A canned, unsynchronized loop is called out as a poor experience ([9to5Mac, Sep 21, 2018](https://9to5mac.com/2018/09/21/siri-waveform-apple-watch-series-4/)). At WWDC 2024, Siri’s visual refresh is a **glowing light that wraps around the edges of the screen** when the assistant is active ([TechCrunch, Jun 10, 2024](https://techcrunch.com/2024/06/10/apple-gives-siri-a-makeover/), image credited to Apple; also described in Apple’s September 2024 Apple Intelligence materials).

**Rabbit R1 (official + first-hand).** Official support: the side **push-to-talk button** is “the main way to interact.” Press and hold to talk; press once to sleep/wake; you can press and hold while asleep and “it will start listening.” The Verge’s hands-on (Apr 24, 2024): idle shows **the time and a bouncing rabbit-head logo**; when you press and hold the side button, “the time and battery fade away, and the rabbit’s ears perk up like it’s listening.” The review also notes that a visible screen makes model delay feel shorter than a screen-less pin, and that answers are mostly a line or two of text.

**Humane Ai Pin.** TechCrunch’s in-person briefing (Nov 9, 2023): the product is **voice-first**; the palm laser projection is “regarded as a secondary feature.” Tap the touchpad and the camera looks for a hand; once spotted, it projects. On-palm UI is high-contrast text, with pinch-to-scroll and tap-to-accept (as demonstrated in a TED talk described in the same piece). Official Humane support articles for the Trust Light returned errors from this environment, so **this file does not assert Trust Light colors**. Do not invent them.

**A rule that applies to all of them.** If the “listening” visual is not bound to the real signal, it is a lie. A designer write-up that should be treated as a requirement: distinguish *not capturing*, *capturing but receiving nothing*, and *capturing you*; bind the visual to the audio buffer; if the level stays at zero, say so in words (“Not hearing anything — is your mic muted?”); always show a way to stop ([Zapadenko, “Show the machine listening”](https://www.product.inc/aiux/show-the-machine-listening)).

**Sources.** [ChatGPT Voice](https://chatgpt.com/features/voice/); [OpenAI Help: ChatGPT Voice](https://help.openai.com/en/articles/20001274-chatgpt-voice); [TechCrunch AVM rollout (Sep 24, 2024)](https://techcrunch.com/2024/09/24/openai-rolls-out-advanced-voice-mode-with-more-voices-and-a-new-look/); [Apple Siri HIG](https://developer.apple.com/design/human-interface-guidelines/siri); [9to5Mac on amplitude waveforms](https://9to5mac.com/2018/09/21/siri-waveform-apple-watch-series-4/); [TechCrunch: Siri edge glow](https://techcrunch.com/2024/06/10/apple-gives-siri-a-makeover/); [Rabbit: how to interact with r1](https://www.rabbit.tech/support/article/use-rabbit-r1); [The Verge R1 hands-on](https://www.theverge.com/24138746/rabbit-r1-hands-on-ai-gadget-chatgpt); [TechCrunch: Humane Ai Pin](https://techcrunch.com/2023/11/09/humanes-ai-pin-up-close/).

![Official ChatGPT Voice marketing: dark canvas, typographic headline, a single orb on the phone — not a purple-blob hero.](refs/chatgpt-voice-features.png)

*Source: headless capture of [chatgpt.com/features/voice/](https://chatgpt.com/features/voice/), November 13, 2026.*

![ChatGPT Advanced Voice Mode orb, as published by TechCrunch from OpenAI material (Sep 24, 2024).](refs/chatgpt-voice-techcrunch.jpg)

*Source: [TechCrunch](https://techcrunch.com/2024/09/24/openai-rolls-out-advanced-voice-mode-with-more-voices-and-a-new-look/), image credits OpenAI (edited by TechCrunch).*

![Siri’s 2024 edge-glow, from Apple’s WWDC imagery as published by TechCrunch (Jun 10, 2024).](refs/apple-siri-wwdc2024-techcrunch.jpg)

*Source: [TechCrunch](https://techcrunch.com/2024/06/10/apple-gives-siri-a-makeover/), image credits Apple.*

![Rabbit R1 hardware (Teenage Engineering). Idle/listening states are described in The Verge hands-on: time + rabbit mark at rest; ears perk while the PTT button is held.](refs/rabbit-r1-verge-hands-on.jpg)

*Source: [The Verge, Apr 24, 2024](https://www.theverge.com/24138746/rabbit-r1-hands-on-ai-gadget-chatgpt), photo David Pierce / The Verge.*

---

### 3.2 How Callit should adopt it — the hero “What’s the line today?” control

Place one hero control on Home and on a friend/group ledger. The label is typographic and always visible: **What’s the line today?** A Phosphor microphone (regular weight) sits beside the words. No emoji, no gradient orb, no bouncing dots as the only state.

| State | Visual | Behavior |
| --- | --- | --- |
| **Idle** | Sharp pill or compact disc on the dark canvas. Label at full contrast. Quiet. | Tap to start, or press-and-hold (Rabbit’s PTT is the more reliable pattern in a noisy bar or pickup game). |
| **Listening** | A tight waveform or amplitude ring **bound to the live mic buffer**. It moves when the user speaks and goes flat when they pause. | If amplitude stays at zero for ~1 second, replace the label with “Not hearing anything — is your mic muted?” (Zapadenko). Never run a canned loop. |
| **Thinking** | The waveform collapses to a slow, low-amplitude pulse. Label becomes “Getting the line…”. | This is a distinct third state, not a spinner and not a fake waveform. The cheapest-OpenAI-model call (or math fallback) happens here. |
| **Responding** | The *product* is the response: a Kalshi-style market tile appears (question, two sides, American odds + implied %, optional sparkline). If TTS is on, the same control pulses with **output** amplitude and can be interrupted (ChatGPT). | A one-line caption under the tile is the transcript of what they said (“Akhil 8/20 threes vs Rishi…”). Tapping the control toggles the transcript, as ChatGPT’s orb does. A visible stop control is always present. |

Optional, iOS only: a thin screen-edge listen chrome in the spirit of Siri 2024 — do not turn that glow into the brand. The tile that comes back is the brand.

---

## 4. Venmo and Splitwise ledger feeds

### 4.1 Venmo: social payment row, hidden amounts, privacy before send

**Pattern (official Venmo Help).** A payment has participants, a note, names, and a timestamp. **Dollar amounts are hidden in the feed.** All participants can always see the amount, note, names, and timestamp; only the sender sees the payment method. Privacy is **Public / Friends only / Private**, and Venmo “will always use the more restrictive setting selected between payment partners.” Group activity is visible to group members regardless of personal defaults. Friends can comment on a payment.

**Pattern (May 11, 2026 redesign, The Verge reporting Venmo).** New-user default becomes **friends-only**, not public. The send flow “will also show if that post is private, visible just to friends, or is visible publicly before you make the transaction.” The feed is the first redesigned surface; later surfaces are named Send, Money, and Rewards. Venmo’s GM describes the historical product as “the place where you split a bill after a real-life shared experience happened.”

**Why it works.** The feed is a social story of *who paid whom, and why*. Hiding amounts in the public/friends feed, and showing the privacy state *before* send, is what makes a social ledger feel safe enough to use.

**How Callit should adopt it.** The activity feed is a Venmo-like row:

`avatars of both sides · typographic note (“O/U 15.5 threes”) · timestamp · privacy/scope mark · typographic reactions`

- **Stakes in money, meals, or cents are visible only to participants.** Friends-of-friends see the bet and the winner, not the amount — same rule as Venmo’s hidden-dollar feed. This is not optional (north star + inspiration research).
- The compose/settle sheet shows the audience (just us / this group / share card) *before* confirm, as in the 2026 Venmo send flow.
- Do not build a public stranger feed.

**Sources.** [Venmo Help: privacy settings](https://help.venmo.com/cs/articles/manage-your-venmo-privacy-settings-vhel351); [The Verge: Venmo redesign and friends-default, May 11, 2026](https://www.theverge.com/tech/927503/venmo-app-redesign-privacy-posts).

![Venmo marketing homepage (public). The in-app feed is behind login and was not captured; use the official Help anatomy above.](refs/venmo-home.png)

*Source: headless capture of [venmo.com](https://venmo.com/), November 13, 2026.*

---

### 4.2 Splitwise: balances, Settle up, append-only activity

**Pattern (official Splitwise Help).** Splitwise is a running ledger: add an expense (amount, who paid, date, equal split by default, or by amount/percent/shares); **everyone’s balances update automatically**; **Settle up** records a payment made outside the app, or (in supported countries) sends money. Groups are for ongoing sets of people (apartment, trip); one-off expenses can live outside a group. **Activity** (mobile tab, or “Recent activity” on web) is a history of changes to groups, friends, expenses, and payments. It **cannot be cleared**; the mobile list shows the **100 most recent actions**. “Simplify Debts” can reshuffle who pays whom without changing anyone’s overall balance — which is why a person can be surprised by *who* they owe even when the total is right. Printable summaries and spreadsheet exports treat each transaction as a row that impacts each person’s balance.

**Why it works.** Two layers: a **balance** (the number you feel) and an **activity log** (why the number moved). Settle up is a first-class, one-tap close.

**How Callit should adopt it.** Each friend ledger and each group has:

1. A hero balance: “Akhil is up 7–3, +$42 / two dinners” (or bragging rights only).
2. A **Settle up** action that records the settlement (Callit is not building payments now — record it the way Splitwise records an outside payment).
3. An append-only Activity list: bet created, line added, pick made, live move, settle vote, settlement recorded. Do not let anyone silently wipe history.
4. Optional “simplify” later for group settlements; if you add it, say so in the UI, because it changes *who* pays.

**Sources.** [How do I use Splitwise?](https://kb.splitwise.com/getting-started/how-do-i-use-splitwise); [Recent activity](https://kb.splitwise.com/account-issues/where-can-i-view-a-history-of-recent-changes-to-my-account); [Double-check balances / Simplify Debts](https://kb.splitwise.com/balances-and-expenses/how-can-i-double-check-my-balances); [Undo a settle up](https://kb.splitwise.com/balances-and-expenses/i-accidentally-settled-up-how-can-i-undo-this).

![Splitwise public homepage: “Track balances” and “Organize expenses” as the two product promises. In-app Activity / Settle up screens are behind login and were not captured.](refs/splitwise-home.png)

*Source: headless capture of [splitwise.com](https://www.splitwise.com/), November 13, 2026.*

---

## 5. Premium, no-emoji icon and type systems

### 5.1 What the reference products actually use

| Product | Type (as documented) | Notes |
| --- | --- | --- |
| Kalshi | **Kalshi Sans** (standard, Condensed, XCondensed; Light–Bold) | Official brand kit. Proprietary; partners only. Condensed reserved for tables, tags, dense labels. |
| Novig (marketing site, unofficial extraction) | **Inter** body, **Monument Extended** headings | Not an official kit. Monument / ABC Monument Grotesk is commercial ([Dinamo](https://abcdinamo.com/typefaces/monument-grotesk)). |
| ChatGPT Voice marketing | A grotesque close to Inter / Söhne in spirit; not officially named on the Voice page | Don’t guess a license. |
| Phosphor’s own site | Manrope + IBM Plex Mono (credited in the footer) | Icon foundry, not a sports app. |

Commercial families that *look* like the sharp, numbers-first brief, but **cannot ship without a paid license**:

- [GT America (Grilli Type)](https://www.grillitype.com/typeface/gt-america)
- [Söhne (Klim Type Foundry)](https://klim.co.nz/fonts/soehne/)
- [ABC Monument Grotesk (Dinamo)](https://abcdinamo.com/typefaces/monument-grotesk)
- Kalshi Sans (Kalshi Brand Kit — not for download)

Do not spend money or start a trial to get these unless Akhil explicitly approves a license. They are references for *color of voice* (American gothic / grotesque, tight tracking on headlines, calm body, exceptional figures).

**Icons used in this class of product.** Apple’s [SF Symbols](https://developer.apple.com/sf-symbols/) are the quality bar for weight, optical alignment, and typographic integration — but the license restricts use to **apps running on Apple platforms** (and Apple-platform mockups). They must not be shipped in the Callit web or Android UI, and must not be used in the app icon or logo.

### 5.2 Recommendation — ship these

**Icon set: Phosphor (MIT).**  
[phosphoricons.com](https://phosphoricons.com/) · license: [MIT, phosphor-icons/core](https://github.com/phosphor-icons/core/blob/main/LICENSE)

Why this one, not Lucide, for Callit: Phosphor ships **multiple weights and styles** (thin, light, regular, bold, fill, duotone) from one family, so selected tab states can go to *fill* and default chrome can stay *regular/bold* without mixing libraries. The geometry is closer to a premium sports/fintech app than a generic startup outline set. Use a short, consistent weight: regular at 16–20px in chrome, bold for key actions, fill for the selected tab or a settled check. **Never substitute an emoji.** If a needed glyph is missing, add one custom mark in the same stroke language rather than pulling a second set.

Lucide ([lucide.dev](https://lucide.dev/icons), [ISC license](https://lucide.dev/license), with some icons under MIT via Feather) is the thinner, sharper fallback if Phosphor ever feels too friendly. Do not mix both in the same screen.

**Type stack: Geist Sans + Geist Mono (SIL Open Font License 1.1).**  
[vercel.com/font](https://vercel.com/font) · license: [LICENSE.txt in vercel/geist-font](https://github.com/vercel/geist-font/blob/main/LICENSE.txt) (OFL 1.1: free to use, modify, embed, and redistribute with software; **cannot be sold as a standalone font**; keep reserved names).

- **Geist Sans** for UI, headlines, and body. It is a restrained Swiss grotesque, already native to a Next.js repo, and reads as sharp rather than “friendly SaaS.”
- **Geist Mono**, or Geist Sans with `font-variant-numeric: tabular-nums` (and slashed zero where “0” could be read as “O”), for **odds, records (`7-3-0`), scores, PF/PA, and ledger amounts**. Yahoo’s `78.34` / `90.34` and Kalshi’s `31%` / `31¢` only work if figures share a width.
- Tracking: slightly tight on large headlines; never on tabular data.
- Do not enable decorative Geist Pixel / Heart / Triangle variants in product UI.

**Approved fallback (also OFL 1.1):** [Inter](https://rsms.me/inter/) ([license](https://raw.githubusercontent.com/rsms/inter/master/LICENSE.txt)). Inter’s own site documents **tabular numbers** and a slashed zero, plus a true italic and a wide weight range. If Geist’s geometry ever fights a screen, switch the UI to Inter and keep Geist Mono (or Inter with `tnum`) for the numbers. Both are legally shippable at zero license cost.

![Geist specimen (Sans), captured from Vercel’s official font site, November 13, 2026.](refs/geist-font.png)

*Source: [vercel.com/font](https://vercel.com/font).*

![Inter specimen, captured from the official Inter site, November 13, 2026.](refs/inter-font.png)

*Source: [rsms.me/inter](https://rsms.me/inter/).*

![Phosphor homepage. Use the icon family, not the marketing banners or emoji in the screenshot chrome.](refs/phosphor-icons.png)

*Source: headless capture of [phosphoricons.com](https://phosphoricons.com/), November 13, 2026.*

![Lucide icon grid, the thinner ISC-licensed fallback.](refs/lucide-icons.png)

*Source: headless capture of [lucide.dev/icons](https://lucide.dev/icons), November 13, 2026.*

---

## Top 10 moves for Callit

1. **Make Home a stack of season ledgers**, not a marketing hero and not a public market lobby. Each card is a friend or a group: names, `W-L-T`, this week’s live net, a smaller projection or implied %, a thin ahead/behind bar (Yahoo home + ESPN “open on your matchup”).
2. **Ship a Matchup screen with a pinned header** (live totals, projections, season record, win/ahead bar) and **peek-and-swipe** to the next friend or group game (Yahoo 2026 + ESPN 2025). Rows are bets, not NFL roster slots.
3. **Put H2H history on that header:** season record, all-time record, current streak, last five. This is the north-star rivalry ledger. Do not bury it in settings (the thing Sleeper users still have to ask for).
4. **Group standings are a typographic table:** Rank, name, W-L-T, points/units for and against, streak (`W-3`, `L-2`). Season and All-time tabs. No flame emojis (Yahoo standings).
5. **Every bet is a Kalshi tile:** question, two (or N) outcome rows, American odds + implied %, probability bar, sparkline, volume-or-picks footer. Detail page = chart + Yes/No (or side) buttons + sticky ticket.
6. **Under those buttons, a small friends price ladder** (Novig’s make-or-take, sized for a group, not a fake exchange). Best line first, tabular numbers, take by default, make a line as the advanced action.
7. **The activity feed is Venmo-shaped and Splitwise-backed:** row anatomy of people + typographic note + time + reactions; **amounts only for participants**; privacy shown before send; **Settle up** is a first-class close; Activity is append-only.
8. **Hero control: “What’s the line today?”** with four honest states (idle, listening bound to the mic, typographic thinking, response-as-market-tile). Visible stop. Transcript under the tile. No canned waveform, no purple orb, no emoji mic.
9. **Ship Geist Sans + Geist Mono (OFL) and Phosphor (MIT).** Tabular numerals and slashed zero on every score, record, and price. Regular/bold/fill only — no mixed icon sets, no SF Symbols on web, no Kalshi Sans or Monument Grotesk without a paid license.
10. **Clubhouse, not a GIF app.** A thin ledger timeline (picks, line changes, settle votes) with league-of-origin labels and one inbox (Sleeper Message Center). Typographic reactions. Weekly report / share card as the loud moment — never emoji confetti.

---

## Screenshot inventory

All files live in `refs/`. Counts below are unique files saved for this pass (42). Frames that are marketing-only or historically dated are labeled so they are not mistaken for current UI to clone.

| File | What it is | Source |
| --- | --- | --- |
| `yahoo-fantasy-home-matchups.png` | Official home UI, stacked matchups | [Yahoo refresh, Aug 21, 2025](https://sports.yahoo.com/fantasy/article/yahoo-fantasy-app-gets-a-refresh-just-in-time-for-the-season-125513277.html) |
| `yahoo-fantasy-team-starters.png` | Official Team tab, starters + proj range | Same article (Marvin Williams / Yahoo Sports) |
| `yahoo-fantasy-homescreen-refresh.jpg` | Wider official home still from the same article | Same, creatr CDN |
| `yahoo-fantasy-swipe-matchups-ui.png` | Official Matchup tab with swipe peeks | [Yahoo swipe article, Aug 28, 2026](https://sports.yahoo.com/fantasy/article/swipe-between-matchups-and-keep-tabs-on-your-whole-league-at-once-125600856.html) |
| `yahoo-fantasy-matchups-photo.jpg` | Official pre-game Matchup photo (includes a Yahoo ad — do not copy) | Same article |
| `yahoo-fantasy-swipe-matchups.jpg` | Marketing illustration (“SWIPE”), not UI | OG/lede of the swipe article |
| `yahoo-fantasy-public-standings.png` | Public league matchups, above the fold | Headless, [Gridiron league](https://football.fantasysports.yahoo.com/f1/2068?lhst=stand), Nov 13, 2026 |
| `yahoo-fantasy-public-standings-table.png` | Same page, matchups + standings table | Same |
| `sleeper-fantasy-football.png` | Official marketing: chat + matchup mock | Headless, [sleeper.com/fantasy-football/](https://sleeper.com/fantasy-football/) |
| `sleeper-league-chat-2018.png` | Official but **dated** (2018 UI, posted 2019) clubhouse screenshot | [Sleeper features blog](https://sleeper.com/blog/what-features-does-sleeper-have-that-other-platforms-dont-have/) |
| `sleeper-og.png` | Official OG image | [sleepercdn.com](https://sleepercdn.com/images/beta/og-sleeper.png) |
| `espn-fantasy-2025-key-art.png` | Official **marketing** key art, not a UI screen | [ESPN press room, Aug 7, 2025](https://espnpressroom.com/press-release/espn-fantasy-football-30th-anniversary-new-design-new-features-all-new-fantasy-app-for-2025/) |
| `kalshi-home-desktop.png` | Public home, charts + marketplace | Headless, [kalshi.com](https://kalshi.com/), Nov 13, 2026 |
| `kalshi-browse-desktop.png` / `kalshi-browse-mobile.png` | Public market grid, 1440 and 390 | Headless, [kalshi.com/browse](https://kalshi.com/browse) |
| `kalshi-market-detail.png` | Public detail: chart, Yes/No, ticket | Headless, [kxnvdaceo market](https://kalshi.com/markets/kxnvdaceo/next-nvidia-ceo/kxnvdaceo-29jan) |
| `kalshi-brandkit.png` / `kalshi-brandkit-typography.png` / `kalshi-brandkit-color.png` / `kalshi-brandkit-og.png` | Official typography and color kit | [kalshi.com/brandkit](https://kalshi.com/brandkit) |
| `getdesign-kalshi.png` | Independent layout capture of Kalshi.com | [getdesign.md/design-md/kalshi](https://getdesign.md/design-md/kalshi) |
| `novig-odds-docs.png` | Official order-book / ladder documentation | [docs.novig.com/affiliates/odds-screens](https://docs.novig.com/affiliates/odds-screens) |
| `novig-marketing.png` | Official CDN marketing still | Novig Webflow CDN, also linked from [CharacterQuilt](https://www.characterquilt.com/branding/novig) |
| `chatgpt-voice-features.png` | Official Voice marketing, orb on device | Headless, [chatgpt.com/features/voice/](https://chatgpt.com/features/voice/) |
| `chatgpt-voice-official.png` | Official Voice OG still | OpenAI Contentful CDN, from the Voice page |
| `chatgpt-voice-techcrunch.jpg` | AVM blue orb, OpenAI via TechCrunch | [TechCrunch, Sep 24, 2024](https://techcrunch.com/2024/09/24/openai-rolls-out-advanced-voice-mode-with-more-voices-and-a-new-look/) |
| `apple-siri-wwdc2024-techcrunch.jpg` | Siri edge-glow, Apple via TechCrunch | [TechCrunch, Jun 10, 2024](https://techcrunch.com/2024/06/10/apple-gives-siri-a-makeover/) |
| `apple-intelligence-siri.jpg` | Apple Newsroom Siri poster still | [Apple Newsroom, Sep 2024](https://www.apple.com/newsroom/videos/videos-2024/autoplay/2024/09/apple-intelligence-siri/posters/Apple-Intelligence-Siri.jpg.large_2x.jpg) |
| `siri-watch-waveform-9to5mac.jpg` | Watch Siri waveform article lede | [9to5Mac, Sep 21, 2018](https://9to5mac.com/2018/09/21/siri-waveform-apple-watch-series-4/) |
| `rabbit-r1-verge-hands-on.jpg` | R1 hardware photo | [The Verge, Apr 24, 2024](https://www.theverge.com/24138746/rabbit-r1-hands-on-ai-gadget-chatgpt) |
| `rabbit-r1-techcrunch.webp` | R1 photo | [TechCrunch, Apr 24, 2024](https://techcrunch.com/2024/04/24/rabbits-r1-is-a-little-ai-gadget-that-grows-on-you/) |
| `rabbit-r1-support.png` | Official PTT / interaction docs | Headless, [rabbit.tech support](https://www.rabbit.tech/support/article/use-rabbit-r1) |
| `humane-ai-pin-techcrunch.jpg` | Ai Pin hardware | [TechCrunch, Nov 9, 2023](https://techcrunch.com/2023/11/09/humanes-ai-pin-up-close/) |
| `venmo-home.png` | Public marketing homepage | Headless, [venmo.com](https://venmo.com/) |
| `venmo-redesign-verge-lede.jpg` | Verge lede (logo graphic, not the feed) | [The Verge, May 11, 2026](https://www.theverge.com/tech/927503/venmo-app-redesign-privacy-posts) |
| `splitwise-home.png` | Public marketing homepage | Headless, [splitwise.com](https://www.splitwise.com/) |
| `splitwise-og.png` | Official OG | Splitwise Help CDN |
| `phosphor-icons.png` | Phosphor homepage | Headless, [phosphoricons.com](https://phosphoricons.com/) |
| `lucide-icons.png` | Lucide icon grid | Headless, [lucide.dev/icons](https://lucide.dev/icons) |
| `geist-font.png` | Official Geist specimen | Headless, [vercel.com/font](https://vercel.com/font) |
| `inter-font.png` / `inter-typeface.png` | Official Inter specimen + share image | Headless [rsms.me/inter](https://rsms.me/inter/) and official `share.png` |

**Not captured (login-walled or unavailable):** current Sleeper / ESPN / Yahoo *authenticated* league-home app chrome; Venmo and Splitwise in-app feeds; Novig’s consumer web app (captcha); Humane official Trust Light docs (support pages errored). Official written sources were used instead.

---

*Do not copy trademarks, mascots, or copyrighted artwork into Callit. This file is a pattern library for the team, not a license.*
