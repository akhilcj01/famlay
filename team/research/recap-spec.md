# Recap spec (R14)

**Date:** Friday, November 13, 2026, America/New_York.
**Status:** Research only. Builds on [wrapped-spec.md](wrapped-spec.md) (R9). Does not replace R9's query logic or copy tables — it chooses the ship set, the cadence, the share formats, and the schema gaps. Read-only of `app/wrapped`, `components/WrappedStory.tsx`, `lib/wrapped.ts`, `lib/wrapped-slides.ts`, `lib/wrapped-data.ts`, `lib/stats.ts`, and `prisma/schema.prisma`.
**Refs:** [refs/recap/](refs/recap/) and [SOURCES.md](refs/recap/SOURCES.md).

## TL;DR

- Ship a **calendar-month mini recap** (4-6 cards) plus a **year-end full Wrapped** (8 cards). Do not make end-of-season the primary cadence. Keep `period=week` as a filter and as the existing opt-in `weekly_recap_ready` deep link; do not design a weekly campaign.
- Year-end deck, in order: **Cover** (R9 #1), **Record** (R9 #2), **Biggest upset** (R9 #3), **Rival head-to-head** (R9 #4; fold #7 into the subline), **Most-called category** (R9 #5), **Longest streak** (R9 #6), **IOU swing** (new), **Badge wall** (R9 #8). Group year-end swaps #8 for R9 #10 standings.
- Unlock a month on the 1st of the next month in `User.tz` (else America/New_York). Year-end opens 1 Dec with year-to-date data, freezes 1 Jan, and stays at a permalink. Eligibility: five settled picks in the period (R9); groups also need three members. Skip empty frames. No recap, and no push, under the threshold.
- Share stills are **1080x1920** and **1080x1080**. No `$`, no stake amounts, no emoji. Records use the minus sign U+2212 (`8−3`). Participants may see their own IOU **in-app only**.
- **Do not design yet:** platform-percentile cards, an activity-streak card, an end-of-season sport recap, or any share frame that prints `Transfer.amount`, `Pick.net`, or `Bet.stakeAmount`.

## 1. Cadence

**Recommendation: monthly mini recap + year-end full Wrapped.**

Year-end is the share-campaign shape used by Spotify Wrapped (annual, eligibility floor, story then per-card share; [official 2025 UX, 3 Dec 2025](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/)) and Duolingo Year in Review (annual in-app report, share cards, eligibility floor of five active days in 2021; [official 2021 post](https://blog.duolingo.com/year-in-review-2021/), [official 2022 behind-the-scenes](https://blog.duolingo.com/year-in-review-behind-the-scenes/)). Strava runs both a seasonal Year in Sport and a **Month in Sport**: previous-month cards, at least three activities, share icon on every card, stats update with up to a 24-hour lag, current recap only, refresh on the 26th ([official help](https://support.strava.com/en-us/articles/15401741-month-in-sport)). Year in Sport is seasonal and was marked unavailable as of 23 Jan 2026 ([official help](https://support.strava.com/en-us/articles/15402051-why-is-my-year-in-sport-unavailable)).

Callit is a friend-group product with much thinner volume than those apps. Five settled picks in seven days will often miss; five in a calendar month is the same R9 bar and is the first window that can fill Cover, Record, and one highlight. A year-end deck is what gets shared. End-of-season is a poor primary: Callit is not a single-sport book, and there is no season-calendar table in Prisma.

**Periods to add** (today `lib/wrapped.ts` only has rolling `week` / `month` = 30 days / `quarter` / `year` = 1 Jan of the current year / `all`):

- `2026-10` — calendar month, `America/New_York` unless `User.tz` is set.
- `2026` — calendar year, frozen after 1 Jan 2027 00:00 in that tz.

**Thresholds** (do not render, and do not notify, below these):

- User: at least **five** `Pick` rows with `result` in `WIN`, `LOSS`, `PUSH` and `settledAt` inside the period (R9).
- Group: those five picks on `Bet.groupId = G`, and at least three `GroupMember`s (R9).
- IOU card: at least one `Transfer` in the period with `stakeType` in `MONEY`, `MEALS`, `CENTS`. Skip on bragging-only periods.
- Under the threshold: in-app copy only (`Settle five picks in {month} to unlock the recap`). Never an empty share card.

**Unlock and stay:**

- Monthly: unlocks 1st of the next month at 00:00 local. Stays the default entry until the next month unlocks (~30 days). Permalink ` /wrapped?period=2026-10` stays readable for at least 12 months (do not copy Strava's "you cannot view a previous month").
- Year-end: entry appears 1 Dec once eligible on year-to-date data; numbers keep moving through 31 Dec; freeze at 1 Jan 00:00. Permalink `/wrapped?period=2026` stays indefinitely. Do not pull the year recap in mid-January the way Strava pulled 2024/2025 Year in Sport.
- Weekly: no new campaign, no new notification type. Existing `weekly_recap_ready` may still deep-link to `/wrapped?period=week`.

## 2. The ship set (8 cards)

Skip a card when its query is null (R9). Close the gap; never show an empty frame. Cover and Record always render once eligibility is met. Monthly uses Cover + Record, then every later card that passes its skip rule, capped at six. Year-end aims for all eight. Phosphor icons and the A/B copy lines stay in R9; this section adds the share hook and the reference frames. Use the real minus sign U+2212 in any record (`8−3`).

Shared type scale for Callit stills (DIRECTION §3.9, on 1080x1920): kicker in `micro` uppercase (~14 px), one `num-hero` number at 120-160 px, one Geist Sans 700 context line (~28-36 px), one quieter subline (~18-20 px). On 1080x1080, drop `num-hero` to 96-120 px and tighten the subline. Flat `--bg`, one identity-color hairline, no emoji.

### Card 1 — Cover, total calls (R9 #1)

Big number: settled-pick count. Subline: distinct `Bet.id` and the period name (`October` / `2026`). This is the identity frame ("Akhil's October").

**References.**

- Spotify Minutes ([spotify-2025-minutes.png](refs/recap/spotify-2025-minutes.png), [2025 UX](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/)): 9:16, near-black ground, a condensed numeral that fills the width (`78,432` in a lilac display face), a one-line conversion under it ("You listened for 78,432 minutes. That's 86 days."), and a mid-width "Share this story" pill in the lower third. An intro typographic card leads the number. Hierarchy is number >> sentence >> chrome.
- Strava 2021 Month in Sport cover in the 1:1 press composite ([strava-month-in-sport-2021-press.png](refs/recap/strava-month-in-sport-2021-press.png), [Canadian Running, Photo: Strava](https://runningmagazine.ca/the-scene/strava-adds-monthly-stats-recap-with-latest-update/)): name in small caps, then a huge month word and year, plus a 12-month bar with the current month lit. Period-as-title, not a paragraph.

### Card 2 — The record, win rate (R9 #2)

Big number: `{wins}−{losses}` (U+2212). Subline: win rate, pushes out of the denominator (`summarizePicks`). Never "around the money."

**References.**

- Duolingo 2022 summary card, right phone in [duolingo-yir-intro-flow.png](refs/recap/duolingo-yir-intro-flow.png) ([blog](https://blog.duolingo.com/year-in-review-behind-the-scenes/)): a short boast headline ("I'm a top 3% French learner") sits above a 2x2 grid of mid-size figures (XP, minutes, words, longest streak), each with a small label. The share CTA is a full-width button under the grid. Use this hierarchy for W−L as the hero and win rate / pushes as the grid or subline — not a percentile, which we will not invent (see Do not design yet).
- Spotify ShareCards footer band ([spotify-2025-sharecards.png](refs/recap/spotify-2025-sharecards.png)): a large minutes number beside a single genre word, small ranked lists above. One record, one supporting label, then chrome.

### Card 3 — Biggest upset (R9 #3; Product: biggest upset)

The longest shot that held: among `Pick` with `result = 'WIN'` in the period, max `Pick.odds` via `profitMultiplier`, show only if American odds ≥ +150 (R9). Big number: `+350`. Subline: bet title, no "cashed at," no net.

**References.**

- Spotify top-podcast highlight, middle phone in [spotify-2025-podcasts.png](refs/recap/spotify-2025-podcasts.png): one artifact fills the upper half; the title is the mid-size name; a short line under it carries the hook ("you streamed 2,349 minutes and you're a top 0.1% fan"); "Share this story" sits low. Our hook is the odds, not a percentile.
- Duolingo learner-style cards ([duolingo-yir-learner-styles.png](refs/recap/duolingo-yir-learner-styles.png)): a huge condensed title is the souvenir; a single supporting sentence sits under it; the share button is explicit. Same "one boast + one line" for an upset.

### Card 4 — Rival head-to-head (R9 #4; Product: rival H2H)

Big number: `{w}−{l}` vs the nemesis, or vs the favorite if no nemesis (R9). If a per-pair win run ≥ 3 exists (`lib/stats.ts` `rivalStreaks`), put it in the subline instead of shipping R9 #7 as its own card. Group: the pair with the most decided opposite-side games, skip under three (R9). Monograms, not emoji.

**References.**

- Direction already specifies a rivalry still (two monograms, `num-hero` record, leader in ink, trailer in `--ink-3`). That is the layout.
- Strava Month in Sport "Social Competition" is the product analog (matched with one or two friends on the same sport; [official help](https://support.strava.com/en-us/articles/15401741-month-in-sport)). Official help does not publish that card's frame; do not invent one. Spotify ShareCards ([spotify-2025-sharecards.png](refs/recap/spotify-2025-sharecards.png)) show how a portrait still pairs a face block with a typographic record at the bottom — use monograms, not photos.

### Card 5 — Most-called category (R9 #5; Product: most-called category)

Big number: category label (from `lib/categories.ts`). Subline: `{n} of {picks}` and the share. No category emoji.

**References.**

- Spotify "Your top genres" ([spotify-2025-genres.png](refs/recap/spotify-2025-genres.png)): small kicker, then a numbered list where #1 is several times larger than #5, heavy condensed type on a flat cream ground, decorative color dots that do not encode data, share pill at the bottom. We show one favorite as the hero and may list a short runner-up in the subline.
- Strava 2021 "Top Sports" card in [strava-month-in-sport-2021-press.png](refs/recap/strava-month-in-sport-2021-press.png): the winning sport (`Ride`) is a single huge word; a small icon row and a stacked bar carry the split.

### Card 6 — Longest streak (R9 #6; Product: longest streak)

Big number: `summarizePicks(...).bestStreak`. Skip if `< 3` (R9). Subline: current streak if still live (`streak.type = 'W'`).

**References.**

- Duolingo "LONG STREAKER" style card ([duolingo-yir-learner-styles.png](refs/recap/duolingo-yir-learner-styles.png)): identity title in oversized caps, one sentence about the streak, share button, story progress at the very bottom. For Callit the number (`6`) is the title, not a personality name.
- Duolingo summary grid ([duolingo-yir-intro-flow.png](refs/recap/duolingo-yir-intro-flow.png)) puts "longest streak" as a labeled mid-size figure in a 2x2. Fine as a monthly fallback when this is not the hero.

### Card 7 — IOU swing / biggest settle-up (new; Product: IOU swings)

Built from `Transfer` (`fromId`, `toId`, `amount`, `stakeType`, `createdAt`, `paidAt`). Period filter: `createdAt` or `paidAt` inside the window, `stakeType` in `MONEY`, `MEALS`, `CENTS`. Pick the counterparty with the most transfers in the period, or the largest absolute `amount` for the in-app view only.

**Share** (both 9:16 and 1:1): counts and names only. Example: `4 settle-ups` / `vs TJ`. Never `$`, never a meal count as an amount, never `Pick.net`. **In-app:** the participant may see their own outstanding or period IOU, labeled `IOU, not real money`.

**References.** No dollar analog in Wrapped / Year in Review / Year in Sport, which is the point. Borrow the layout, not the unit:

- Spotify Minutes ([spotify-2025-minutes.png](refs/recap/spotify-2025-minutes.png)): one huge count, one converting sentence, share pill.
- Strava 2021 achievements grid in [strava-month-in-sport-2021-press.png](refs/recap/strava-month-in-sport-2021-press.png): small uppercase labels, mid-size counts, no money. A 2x2 of `Settle-ups`, `Marked paid`, `Still open`, `vs {name}` is the in-app backup; the share still uses one count.

### Card 8 — Badge wall (R9 #8; Product: badges earned)

`UserBadge` in the period, up to six Phosphor marks from `badge-catalog.json`. Skip if none. Group year-end: use R9 #10 standings as this closer instead (place or first's W−L, typographic ladder, no crown).

**References.**

- Duolingo post-share badge moment ([duolingo-yir-leaderboard-shares.png](refs/recap/duolingo-yir-leaderboard-shares.png)) and the style cards ([duolingo-yir-learner-styles.png](refs/recap/duolingo-yir-learner-styles.png)): one named honor, typographic, share already happened or is the CTA. Our wall lists names in type, not emoji.
- Strava 2021 achievements card in [strava-month-in-sport-2021-press.png](refs/recap/strava-month-in-sport-2021-press.png), and the official Trophy Case description (up to four achievements; [help](https://support.strava.com/en-us/articles/15401741-month-in-sport)): a small grid of labeled counts, not a collage.

Optional year-end insert only, still skipped when null: R9 #9 Wildest line (`Market.line` or extreme `Pick.odds`). Not in the default eight.

### Deck composition

| Deck | Cards | Notes |
| --- | --- | --- |
| Monthly mini (user) | 1, 2, then 3-8 in order if they pass skip rules, cap 6 | Always Cover + Record once eligible. |
| Year-end (user) | 1-8 | Insert R9 #9 after #5 only if a qualifying wild line exists and the deck is still ≤ 8 after skips. |
| Year-end (group) | 1, 2 or group champ record, 3, 4, 5, 6 (named member), 7, then R9 #10 standings as the closer | Badge wall is a skip-in, not the closer. |

`computeWrapped` already returns pick/bet counts, W−L, `longestShot`, `nemesis` / `favoriteVictim`, `favoriteCategory`, `bestStreak`, and period badges. `computeGroupWrapped` already returns `biggestUpset` and `hottestRivalry`. Reuse those; stop emitting `biggestWin` and `net` on share surfaces. IOU is the only new query: `Transfer` where the user is `fromId` or `toId`, `stakeType` in `MONEY`/`MEALS`/`CENTS`, and `createdAt` or `paidAt` in the period, grouped by the other party.

## 3. Sharing

Each card exports two stills, on tap only. Nothing auto-posts. `navigator.share` gets the still plus the permalink (`/wrapped/u/{username}?period=2026-10&slide={i}` or `/wrapped/g/{id}?period=...`).

| Format | Size | Use | Safe zone |
| --- | --- | --- | --- |
| Story, 9:16 | 1080x1920 | Stories, WhatsApp status, in-app player | Keep all type inside a 1080x1400 well: 160 px top, 360 px bottom clear of wordmark, period chip, CTA, and typical story chrome. |
| Square, 1:1 | 1080x1080 | Feed posts, iMessage, OG-adjacent shares | 80 px inset on all sides. |

On both: wordmark top-left, period chip top-right, footer `Open the recap on Callit` plus a short URL. `num-hero` as above. Hairline in the subject's identity color. No textures, no gradients, no emoji, no faces other than monograms. **No `$` and no stake amounts** on either still. Use counts, W−L records, and American odds. The minus sign in records is U+2212. OG 1200x630 can remain a crop of the 1:1 or 9:16 with the number on the right (R9); it follows the same amount ban.

## 4. What makes those recaps shareable

Short patterns, all from the sources above:

1. **Identity framing.** The card is "your October" / "your year" / "you are a Long Streaker," not a dashboard. Spotify names the year on the share spine; Strava puts the person and the month in display type; Duolingo gives a style name.
2. **Superlatives, not spreadsheets.** One hook per card (minutes, #1 genre, longest streak, top 3%). Percentiles boosted Duolingo share rate for top learners, so they added style cards so everyone had something to post ([2022 blog](https://blog.duolingo.com/year-in-review-behind-the-scenes/)). Callit can use group rank and H2H records; it cannot claim a platform percentile today.
3. **Story format.** A short sequenced deck (Spotify stories, Duolingo 10-screen flow, Strava Month in Sport "several cards") with skippable frames and a progress mark. Each frame is also a standalone still.
4. **One-tap share.** "Share this story" / "SHARE MY STATS" / a share icon on every card. Official Spotify: share sends a static image, not the animation ([2025 UX](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/)). Official Strava: share or download from the bottom of any card ([help](https://support.strava.com/en-us/articles/15401741-month-in-sport)). Never auto-post.
5. **Personalization with a skip rule.** Spotify requires 30 songs over 30 seconds and five artists ([2025 UX](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/)). Duolingo 2021 required five active days ([2021 post](https://blog.duolingo.com/year-in-review-2021/)). Strava Month in Sport requires three activities ([help](https://support.strava.com/en-us/articles/15401741-month-in-sport)). Empty recaps do not ship.

## 5. Mapping table and today's `/wrapped`

Period filter for picks: `Pick.settledAt >= start AND Pick.settledAt < end`, `result` in `WIN`, `LOSS`, `PUSH`. Today's loaders filter `Pick.createdAt` instead — that is a bug relative to R9, not a missing column. `Pick.odds` is already the odds at take.

| Card | Prisma fields | In schema today? | Gap for cbet |
| --- | --- | --- | --- |
| 1 Cover | `Pick.settledAt`, `Pick.result`, `Pick.betId`, `Bet.id`, `User.username`, `User.tz` | Yes | Need calendar-month / frozen-year bounds. Loaders use `createdAt`. No recap snapshot table. |
| 2 Record | `Pick.result`, `summarizePicks` (`lib/stats.ts`) | Yes | Same period filter. Do not put `Pick.net` on the share. |
| 3 Upset | `Pick.odds`, `Pick.result`, `Pick.settledAt`, `Bet.title`, `Bet.slug` | Yes (`Pick.odds` is stored at take) | `computeWrapped.longestShot` exists; slides still prefer a money "biggest win." Drop that for share. `OddsTick` is not required if `Pick.odds` is trusted. |
| 4 Rival H2H | `Pick` + same-market opposite `outcomeId` (already `WrappedPick.opponents`), `User.username` | Yes, computed | Wire `rivalStreaks` into the subline. Group pair needs ≥ 3 decided games (R9). |
| 5 Category | `Bet.category`, pick counts | Yes | None beyond the period filter. |
| 6 Streak | `summarizePicks.bestStreak` (ordered settled picks) | Yes | Must order by `settledAt`, not `createdAt`. |
| 7 IOU swing | `Transfer.fromId`, `toId`, `amount`, `stakeType`, `createdAt`, `paidAt`, `betId` | Yes | No per-period helper today. Share path must strip `amount`. In-app may show the viewer's own IOU. |
| 8 Badges | `UserBadge.badge`, `unlockedAt` | Yes | Already period-filtered in `loadUserWrapped`. Phosphor only. |
| Group closer (R9 #10) | `GroupMember`, period picks, `groupLeaderboard` sort | Membership yes | `groupLeaderboard` is all-time; slice it to the period (R9 already flagged this). |

**What `/wrapped` ships today vs this spec**

- Routes exist: `/wrapped` (auth), `/wrapped/u/[username]`, `/wrapped/g/[id]`. The signed-in page still links groups to `/groups/{id}/wrapped`, which does not match `/wrapped/g/[id]`.
- Period chips are rolling `week` / last-30 / last-90 / current calendar year / `all`. No `2026-10`, no frozen year.
- Loaders filter `Pick.createdAt`. No five-settled-pick gate — an empty user gets a "hasn't made a call yet" cover that is shareable.
- The in-app player is **9:14**, not 9:16. Share is `navigator.share` of text + URL and an OG image at `/api/og/wrapped`. No 1080x1920 or 1080x1080 still export.
- User slides include a "Biggest win" that runs `formatStake` on `net`, "Cashed at," "Right around the money," emoji in `Slide`, and an outro ledger of nets. Group slides already have upset and rivalry, also with emoji.
- No IOU card. No calendar permalink. `Market.line` is not selected (only needed for the optional wildest-line insert).

## Do not design yet

These are not in the eight-card set because the data is missing, incomplete, or banned on share. Do not spend design time on them until the gap is closed, or at all for the amount ban:

- **Platform percentile / "top X% of Callit" cards.** We do not store population aggregates. Intra-group place (R9 #10) is allowed because it uses group picks only.
- **Activity-streak card.** R9 deferred this to E9 and forbade faking it from `Pick.createdAt`. `Activity` rows of type `PICK` / `SETTLED` are written, and `User.tz` exists, but there is no day-bucketed activity rollup to design against.
- **End-of-season sport recap.** No season-calendar table, and the product is not single-sport.
- **Any share still** (9:16, 1:1, or OG) that prints `Transfer.amount`, `Pick.net`, `Pick.stake`, `Bet.stakeAmount`, or a `$`. That includes today's "Biggest win" and ledger outro.

## Sources

Official, verified HTTP 200 this date unless noted:

- [Spotify, 2025 Wrapped user experience, 3 Dec 2025](https://newsroom.spotify.com/2025-12-03/2025-wrapped-user-experience/) (eligibility, share cards, story list)
- [Spotify Newsroom, 2024 Wrapped](https://newsroom.spotify.com/2024-wrapped/)
- [Duolingo, How we built Year-in-Review, 8 Dec 2022](https://blog.duolingo.com/year-in-review-behind-the-scenes/) (percentiles, learner styles, share-rate notes)
- [Duolingo, Year in Review 2021, 6 Dec 2021](https://blog.duolingo.com/year-in-review-2021/) (five active-day eligibility)
- [Strava Help, Month in Sport](https://support.strava.com/en-us/articles/15401741-month-in-sport) (monthly cadence, three-activity floor, per-card share, 26th refresh)
- [Strava Help, Why is my Year in Sport Unavailable?](https://support.strava.com/en-us/articles/15402051-why-is-my-year-in-sport-unavailable) (seasonal; unavailable as of 23 Jan 2026)
- [Canadian Running, 10 Mar 2021](https://runningmagazine.ca/the-scene/strava-adds-monthly-stats-recap-with-latest-update/), image credited "Photo: Strava" (early Month in Sport card composite)

Dropped: `https://support.strava.com/en-us/articles/15401959-your-year-in-sport` (404 this date).
