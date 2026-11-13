# Redesign references

**Date:** Friday, November 13, 2026, America/New_York.
**For:** Callit Design, a redesign pass. Steal layout, hierarchy, and interaction — not logos, typefaces, mascots, or a visual clone.
**Hard constraints:** no emoji in the UI system; no AI-slop gradients or decorative motion; no gambling-ad language; no `$` or stake amounts on share or OG surfaces. Bragging rights is the default stake. Callit is a friends book, not an exchange or a sportsbook.
**Tokens:** §2 starts from [design/DIRECTION.md](../design/DIRECTION.md) §2.1–2.5 and records Akhil's 2026-11-13 overrides for the redesign pass (full-radius pills, circular avatars, card radius max 14, glass only on sheets and the sticky ticket, Archivo 500–600 not 700–800, no bold-heavy UI). This research file is the source of truth for those rules; it does not edit DIRECTION.md.
**Related longer teardowns:** [design-references.md](design-references.md) (layout captures), [competitor-teardown.md](competitor-teardown.md). Screenshots already in `research/refs/` may be reused; this pass did not block on new captures.

Links were verified this date unless noted. Kalshi official URLs returned HTTP 429 from this fetcher (rate limit, not a 404); they are still the official pages and were captured earlier today in `refs/kalshi-*.png` and the Brand Kit notes in `design-references.md`.

---

## 1. References

For each: what to steal, what not to copy, official links.

### Kalshi — market tile and sticky ticket

**Steal.** A dark, dense marketplace with no marketing hero. Category tabs and a search field sit above a browse grid: each card is a question, two or more outcome rows, a thin probability bar, a percentage (or payout) as the hero number, and a volume footer. A live event gets a small status tag, not a pulse on the whole card. The detail page is a chart plus Yes/No (or N-way) price buttons and a sticky trade ticket. Official typography uses a condensed face for dense numbers — the *job*, not the font, is what we take (Callit uses Archivo only at 28px+; do not ship Kalshi Sans). Official kit greens and near-blacks are their brand; do not copy them as ours.

**Don't.** Contract-cent language (`31¢`), "Trade on anything" verbatim, the green wordmark, Kalshi Sans, or any CFTC-exchange framing. Callit buttons show American odds + implied %, not contract prices.

**Links.** [kalshi.com](https://kalshi.com/), [kalshi.com/browse](https://kalshi.com/browse), [Kalshi Brand Kit](https://kalshi.com/brandkit) (fonts and official palette; 429 from this fetcher this pass). Existing captures: `refs/kalshi-home-desktop.png`, `refs/kalshi-browse-desktop.png`, `refs/kalshi-browse-mobile.png`, `refs/kalshi-market-detail.png`, `refs/kalshi-brandkit-typography.png`.

### Polymarket — browse grid and price-as-probability

**Steal.** A category-scrolled browse home. Each market shows the question, current Yes/No (or outcome) prices, and a resolution date; lists sort by trending, volume, liquidity, newest, or ending soon ([docs: Browse Markets](https://docs.polymarket.us/learn/get-started/browse) describes the same card fields). Official docs state the design idea we want: **price is a probability** — a Yes share at `$0.65` is a 65% chance ([Polymarket 101](https://docs.polymarket.com/polymarket-101), [What is Polymarket](https://help.polymarket.com/en/articles/13364060-what-is-polymarket), May 2, 2026). Multi-outcome events stay a stack of rows, not a pie. Rules live on the market page.

**Don't.** Dollar-denominated share prices, onchain/wallet chrome, "world's largest" marketing, or house-vs-peer copy. Callit already has a house-less friend book; we take the implied-% clarity, not the contract.

**Links.** [polymarket.com/predictions](https://polymarket.com/predictions) (200), [Polymarket 101](https://docs.polymarket.com/polymarket-101) (200), [What is Polymarket](https://help.polymarket.com/en/articles/13364060-what-is-polymarket) (200).

### Novig — price ladder, best first

**Steal.** Official affiliate docs describe an order-book odds screen: each outcome has a ladder of resting bids, **best price first**, depth 1–20. A price is a **probability as a decimal** (e.g. `0.665`). The price you show for one side is `1 − best bid on the other`. Last trades are a separate newest-first list. Live updates go over a websocket. For Callit this shrinks to a **friends' price ladder** under the market: rows of American odds, implied as a decimal in Geist Mono, who is on it, best row first with a 2px ink left rule (DIRECTION §3 / Novig pattern).

**Don't.** Back/lay exchange jargon, contract size, deposit or Trade Credit marketing, or a fake public order book. Official marketing/brand hosts have been flaky; use the docs, not a paused brand-guidelines site.

**Links.** [Novig docs: Odds Screens](https://docs.novig.com/affiliates/odds-screens) (200). Existing stills: `refs/novig-odds-docs.png`, `refs/novig-marketing.png` (mood only).

### Apple Sports — scoreboard speed and pinned live state

**Steal.** Official positioning is "fast and simple": a personalized Home / My Teams / League scoreboard, not a content feed ([Apple Newsroom, 16 Sep 2025](https://www.apple.com/newsroom/2025/09/apple-sports-adds-widgets-and-expands-to-eight-new-countries/); [How to use Apple Sports](https://support.apple.com/en-us/116979), 17 Nov 2025). Today's scores sit in one list with live clocks in a center column; tap a game for a game card; **swipe left or right** to the next live game; betting odds appear as a stats row where available, not as the hero ([Follow games in real time](https://support.apple.com/guide/apple-sports-app/follow-games-in-real-time-apdc0cb7ad64/web); [View schedules and scores](https://support.apple.com/guide/apple-sports-app/view-schedules-and-scores-apd5a38547d1/web)). Live Activities put the score on the Lock Screen — the lesson is a glanceable, pinned score, not a widget we have to ship. Typography and chrome stay typographic and quiet.

**Don't.** SF Pro / SF Symbols on the web (licensing). Don't make sportsbook odds the Callit home hero. Don't clone Apple's tab or widget chrome. We are not a scores app; we steal the pinned-score discipline for Matchup and Home ledgers.

**Links.** All 200 this date: Newsroom article above, both Apple Support guides, [Apple Sports on the App Store](https://apps.apple.com/us/app/apple-sports/id6446788829).

### Robinhood — quote, color-for-movement, dense ticket

**Steal.** A quote screen is a large last price, a signed change, and a chart; color tracks movement (green up, red down), not brand. Official help describes an options chain as a dense, real-time table: focused view (calls or puts) vs side-by-side, Bid to sell and Ask to buy, customizable metrics ([Options chain](https://robinhood.com/us/en/support/articles/options-chain/)). An official engineering write-up of that same screen calls out live price, variation, breakeven, and chance-of-profit on each row, updating in place ([Removing 30% of our iOS crashes](https://robinhood.com/newsroom/removing-30-of-our-ios-crashes/)). For Callit: one big number, a `Delta` with an arrow (never color alone), tabular rows that update without a full refresh, a ticket that is a single primary action.

**Don't.** Flood the whole canvas with green or red. Don't use "Buy / Sell / Trade / Cash / Wallet / Withdraw." Don't copy the commission-free or Gold marketing. Chance-of-profit as a trading claim is their product; our implied % is a price, not advice.

**Links.** Both Robinhood URLs above (200); [App Store listing](https://apps.apple.com/us/app/robinhood-trading-investing/id938003185) (200).

### Yahoo Fantasy — home stack and swipeable matchup (other 1)

**Steal.** Home is a tight stack of league/matchup cards: names, large live scores, smaller projections, a win-probability bar, the whole card tappable ([Yahoo Fantasy app refresh, 21 Aug 2025](https://sports.yahoo.com/fantasy/article/yahoo-fantasy-app-gets-a-refresh-just-in-time-for-the-season-125513277.html)). The Matchup tab pins both sides' totals and a split bar; adjacent matchups peek off the edges so you swipe the league without leaving the page ([swipe between matchups, 28 Aug 2026](https://sports.yahoo.com/fantasy/article/swipe-between-matchups-and-keep-tabs-on-your-whole-league-at-once-125600856.html); [Yahoo Help: Matchup tab, SLN26266](https://help.yahoo.com/kb/SLN26266.html)). Rows pair a large actual with a smaller projection. Standings are a typographic table (Rank, W-L-T, PF, PA, `W-2` / `L-1` streaks) — no flame or crown.

**Don't.** Mid-page ad units. Don't make Home a global market feed. Callit rows are bets, not roster spots.

**Links.** All three Yahoo URLs above (200). Existing frames: `refs/yahoo-fantasy-home-matchups.png`, `refs/yahoo-fantasy-swipe-matchups-ui.png`.

### Venmo — social ledger feed (other 2)

**Steal.** A social payment feed where the action is two equal choices on a named person. Official help: Pay/Request, search by name or username, amount plus a note, then Request or Pay; top partners are avatars on Home ([Sending & Requesting Money](https://help.venmo.com/cs/articles/sending-requesting-money-vhel171), 200). The lesson is a typographic activity list and a named counterparty, not a grid of products. Callit's home ledger and bet feed should read this way: who, what line, what happened.

**Don't.** Phone OTP, payment-method walls, or cash amounts on any share card. IOU amounts stay in-app, labeled "IOU, not real money."

**Links.** Official help above. Existing stills in `refs/venmo-home.png` and `refs/activation/venmo-appstore-1.jpg` (composer: named person, amount, note, Request / Pay).

### ESPN Fantasy — pinned game score, swipe the league (other 3)

**Steal.** Official 2025 refresh: home opens on *your* current matchup, with My Team and Matchup as the two primaries. "Updated Matchup View" shows all league matchups, swipe for detail, and **scroll player scores while the game score stays pinned** ; live in-game projections update on matchup and roster ([ESPN press release, 7 Aug 2025](https://espnpressroom.com/press-release/espn-fantasy-football-30th-anniversary-new-design-new-features-all-new-fantasy-app-for-2025/), 200). Same pinned-header rule as Yahoo and Apple Sports.

**Don't.** Treat ESPN key art as a UI spec (the 2025 kit is marketing, not a screen capture). Don't add a content-heavy news home.

**Link.** Press release above.

---

## What this means for Callit screens (one pass)

| Screen | Primary reference | One rule |
| --- | --- | --- |
| Home | Yahoo + Venmo | Stack of friend/group ledgers, not a public board. |
| Matchup | Yahoo + ESPN + Apple Sports | Pinned record, peek-and-swipe, actual vs line. |
| Bet / market | Kalshi + Polymarket | Question, N outcome rows, American odds + implied %. |
| Friends' prices | Novig | Best first, decimal implied in Mono, take by default. |
| Ticket / lock-in | Kalshi + Robinhood | Sticky, one primary, number rolls on change. |
| Standings | Yahoo | Dense typographic table, `W-3` streaks, gold on rank 1 only. |
| Movement | Robinhood + Apple Sports | Arrow + color, never color alone; glanceable delta. |

---

## 2. Callit tokens

Source: [design/DIRECTION.md](../design/DIRECTION.md) §2.1–2.5. Do not invent a second palette.

### Type

Geist Sans + Geist Mono (SIL OFL 1.1, self-hosted with `next/font`). Archivo Condensed (`wdth` 75, **500–600**, `tnum`) is for **scoreboard numerals at 28px and up only**. Akhil: no bold on big numbers — do not use 700–800. Fallback if Archivo can't be subset: Geist Sans **600** with `tnum` at the same sizes.

Banned faces: Kalshi Sans, Monument Grotesk, SF Symbols / SF Pro (web licensing), Geist Pixel, a system stack.

| Token | Size / LH | Family | Use |
| --- | --- | --- | --- |
| `num-hero` | 64/0.95 | Archivo wdth 75 w600 | Rivalry record, Matchup header score |
| `num-xl` | 40/1 | Archivo wdth 75 w500 | Lead implied % on the market, home card live net |
| `num-lg` | 28/1 | Archivo wdth 75 w500 | Outcome implied %, standings leader W-L-T on group header |
| `num-md` | 17/1.1 | Geist Sans 600 tnum | American odds on buttons, row amounts, standings W-L-T |
| `num-sm` | 13/1.2 | Geist Mono 500 | Table columns, ladder decimals, timestamps |
| `title-lg` | 26/1.15 | Geist Sans 600, -0.015em | Page titles, bet question |
| `title-md` | 19/1.25 | Geist Sans 600 | Section heads (sentence case) |
| `body` | 15/1.45 | Geist Sans 400 | Default |
| `label` | 13/1.3 | Geist Sans 500 | Field labels, row meta |
| `micro` | 11/1.2 | Geist Sans 500, +0.02em | Chips, sentence case. Status chip reads "Open", "Settled · Nov 13", "Void". Uppercase only for WON / PUSH stamps. |

No weight 700 or above in the UI. Biggest numerals are Archivo 500–600. Section headings are sentence case. Negative numbers use a real minus (U+2212). Streak format is `W-3` / `L-1`, never a glyph. Geist Mono is only for tables and ladders, never for prose or "1 meal".

### Color

Every color has exactly one job.

```
/* surfaces */
--bg:        #0A0B0D;   /* app canvas (flat, no radial glows) */
--surface-1: #111316;   /* cards / sheets */
--surface-2: #171A1E;   /* tiles, inputs */
--surface-3: #1F2328;   /* pressed / hover */
--line:      #24282E;   /* 1px hairlines */
--line-strong:#343A42;

/* text */
--ink:   #F2F4F7;  /* primary */
--ink-2: #A9B0BA;  /* secondary */
--ink-3: #6B727D;  /* tertiary / disabled */

/* meaning: only these carry semantic color */
--yes:   #1FD69A;  --yes-ink:#04130D; --yes-tint: rgb(31 214 154 / .12);  /* YES side, price up, win, you're +    */
--no:    #FF4D5E;  --no-ink: #1A0507; --no-tint:  rgb(255 77 94 / .12);   /* NO side, price down, loss, you're - */
--flat:  #8A929E;                                                        /* draw, push, unchanged              */
--gold:  #F2B544;                                                        /* streaks, champion, badges ONLY     */
--focus: #7CC4FF;                                                        /* focus rings ONLY                   */
```

- Brand and primary CTA are ink, not green. Primary button: `--ink` fill, `#0A0B0D` text.
- Outcome tiles are neutral by default (`surface-2` + ink). Yes/Over may take `--yes`, No/Under `--no`. Head-to-head and 1X2 stay neutral; only the movement arrow is colored.
- Movement: up `--yes`, down `--no`, unchanged `--flat`, always with an arrow glyph.
- Selection: 1.5px `--ink` outline plus `surface-3`. Locked: ink check stamp. Winner: `--yes` hairline and "WON". Loser outcome: 40% opacity.
- Player identity colors (monograms and the H2H bar only, never meaning): `#7A8CFF #FF9F5A #4FD1C5 #E879F9 #F6D365 #94A3B8 #60A5FA #F87171`, at 70% saturation on `surface-2`.
- Banned: radial background glows, multi-stop gradients, purple as brand, neon box-shadows. Allowed: one 1px inner highlight on raised surfaces (`inset 0 1px 0 rgb(255 255 255 / .04)`).

### Spacing, shape, elevation

- 4px base. Steps: 4, 8, 12, 16, 20, 24, 32, 40, 56.
- Page gutter: 16 mobile, 24 desktop. Card padding: 16. Tile padding: 12.
- Radius: full-radius pills for bet types, sides, lines, and filters (a pill is a capsule, radius = half its height, typically 32–36px tall). Avatars are circles (radius 50%). Cards and sheets max radius 14 — no big round boxes. Status chips, inputs, and other non-pill chrome stay radius 6; tiles and buttons stay 10.
- Glass: `--glass` is `surface-2` at about 70% opacity (`color-mix(in srgb, var(--surface-2) 70%, transparent)`) plus backdrop blur (16–20px). Use glass only on sheets and the sticky ticket. No frosted browse cards, no glass on the whole chrome.
- No emojis. No bold-heavy UI: body and labels stay 400–500, titles 600 max, numerals Archivo 500–600.
- Hairlines over boxed cards. Group with 1px dividers inside one surface. At most one level of card nesting.
- Hit targets at least 44px. Primary actions in the bottom 40% of the phone screen.

### Icons

Phosphor (MIT, `@phosphor-icons/react`), one family: regular 20px in chrome, regular (not bold) for key actions, fill for the selected tab and the settled check. No second icon set. No flame, snowflake, crown, or trophy — streaks and champions are type (`W-3`, rank `1` in `--gold`). Category labels are typographic chips in `micro` on `surface-2`: SPORTS · GAMES · PICKUP · BOARD · FOOD · LIFE · CUSTOM. Avatars are circular monograms (1–2 letters, Geist Sans 600, identity color at 16% tint), perfect circles, sizes 24/32/40/64/96.

### Motion

```
--ease-out:    cubic-bezier(0.23, 1, 0.32, 1);    /* default enter */
--ease-in-out: cubic-bezier(0.77, 0, 0.175, 1);   /* moves on screen */
--ease-in:     cubic-bezier(0.5, 0, 0.75, 0);     /* exits only */
--dur-1: 120ms  /* press, hover, toggle */
--dur-2: 180ms  /* tile select, chip */
--dur-3: 240ms  /* sheet open, row insert */
--dur-4: 400ms  /* number roll, price flash */
--dur-5: 600ms  /* signature moments (max) */
spring-lock:  { type: "spring", stiffness: 520, damping: 34 }   /* no visible bounce >1 overshoot */
spring-sheet: { type: "spring", stiffness: 380, damping: 38 }
```

Press: scale 0.97 at dur-1. Price change: per-digit roll at dur-4, tint flash in `--yes-tint` / `--no-tint` that fades over 600ms, plus the arrow. Respect `prefers-reduced-motion`: no particles, no roll, fades only. No looping decorative motion except a 1.6s opacity pulse on the Open status dot, and a mic level trace that only moves with real input.

---

## Link check (Friday, November 13, 2026, America/New_York)

| URL | Status |
| --- | --- |
| https://kalshi.com/ , /browse , /brandkit | 429 this fetcher (not 404); official, cited from earlier same-day captures |
| https://polymarket.com/predictions | 200 |
| https://docs.polymarket.com/polymarket-101 | 200 |
| https://help.polymarket.com/en/articles/13364060-what-is-polymarket | 200 |
| https://docs.novig.com/affiliates/odds-screens | 200 |
| https://www.apple.com/newsroom/2025/09/apple-sports-adds-widgets-and-expands-to-eight-new-countries/ | 200 |
| https://support.apple.com/guide/apple-sports-app/follow-games-in-real-time-apdc0cb7ad64/web | 200 |
| https://support.apple.com/guide/apple-sports-app/view-schedules-and-scores-apd5a38547d1/web | 200 |
| https://support.apple.com/en-us/116979 | 200 |
| https://apps.apple.com/us/app/apple-sports/id6446788829 | 200 |
| https://robinhood.com/us/en/support/articles/options-chain/ | 200 |
| https://robinhood.com/newsroom/removing-30-of-our-ios-crashes/ | 200 |
| https://apps.apple.com/us/app/robinhood-trading-investing/id938003185 | 200 |
| https://sports.yahoo.com/fantasy/article/yahoo-fantasy-app-gets-a-refresh-just-in-time-for-the-season-125513277.html | 200 |
| https://sports.yahoo.com/fantasy/article/swipe-between-matchups-and-keep-tabs-on-your-whole-league-at-once-125600856.html | 200 |
| https://help.yahoo.com/kb/SLN26266.html | 200 |
| https://help.venmo.com/cs/articles/sending-requesting-money-vhel171 | 200 |
| https://espnpressroom.com/press-release/espn-fantasy-football-30th-anniversary-new-design-new-features-all-new-fantasy-app-for-2025/ | 200 |
