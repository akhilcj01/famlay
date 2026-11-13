# Callit Wrapped spec (R9)

Research date: Friday, November 13, 2026, America/New_York.  
For E11 and D6. Research only. Builds on `lib/wrapped.ts`, `lib/wrapped-slides.ts`, and `lib/stats.ts`. Icons are Phosphor names, never emoji (DIRECTION D8). Copy uses Callit and should stay find-replace friendly. Default stake is bragging rights. Share cards never show a dollar sign or a money net (DIRECTION §0.8 and §3.10), even when `Bet.stakeType` is `MONEY`; use the record, the odds, and the title instead.

Format: 9:16 story cards at 1080x1920, per DIRECTION.md §3.9. One huge number in Archivo `num-hero` (120–160px), one line of context in Geist Sans, almost no chrome, flat `--bg`, one identity-color hairline frame. Each card is shareable on its own. Periods already in `lib/wrapped.ts`: `week`, `month`, `quarter`, `year`, `all`.

**Eligibility.** Do not render a recap (and do not send `weekly_recap_ready`) unless the subject has at least **five settled picks** in the period (`Pick.result` in `WIN`, `LOSS`, `PUSH`, and `Pick.settledAt` inside the period). For a group recap, the group needs at least five settled picks on `Bet.groupId = G` in the period, and at least three members.

**Period window.** Reuse `periodStart(period)`: `week` = last 7 days, `month` = last 30, `quarter` = last 90, `year` = Jan 1 of the current year, `all` = no lower bound. Inclusive of `now`. Filter on `Pick.settledAt` (else `createdAt` if unsettled picks are used for "calls made" only).

---

## Shared load (do this once)

**User recap**

```
picks = Pick where userId = :user
  AND (periodStart is null OR settledAt >= periodStart OR (settledAt is null AND createdAt >= periodStart))
  include: outcome, market.picks (other users + outcomes), bet (slug, title, category, stakeType, groupId)

badges = UserBadge where userId = :user
  AND (periodStart is null OR unlockedAt >= periodStart)
  (join catalog name from badge-catalog.json; ignore unknown ids)

record = summarizePicks(picks)   // lib/stats.ts: wins, losses, pushes, winPct, streak, bestStreak
```

Rivalry games vs each opponent: the `lib/stats.ts` `rivalry` definition, filtered to this period by `game.at`.

**Group recap**

```
members = GroupMember where groupId = :group, include user
picks = Pick where bet.groupId = :group, same period filter, same includes
standings = groupLeaderboard(db, groupId) then sliced to picks in the period
  (or: reuse groupLeaderboard's sort — wins, then winPct, then fewer losses — computed on the period subset)
```

Existing helpers to keep: `computeWrapped`, `summarizePicks`, `groupLeaderboard`, `rivalry`. Existing slide fields that must change before ship: drop emoji from `Slide`, drop `formatStake` of `MONEY` on share surfaces, drop "Cashed at" / "around the money" copy in `lib/wrapped-slides.ts`. This spec is the replacement copy; it does not edit that file in this pass.

An **activity-streak card** is *not* one of the ten below. When E9 ships, it can insert after the win-streak card, computed from `Activity` rows of type `PICK`, `SETTLED`, or `LINE_ADDED` in the user's timezone. Marked needs E9. Do not fake it from `Pick.createdAt`.

---

## The ten cards

Each card lists: id, Phosphor icon, the number and the context line, Prisma-backed query logic, a user variant, a group variant, and two copy options (headline / subline). Skip a card if its query returns null, and close the gap; do not render an empty frame. The cover and the record card always render once eligibility is met.

### 1. Cover — total calls
Icon: `FlagBanner`. Big number: pick count.

**User query.** `picks.length`, plus `distinct betId` for the subline.
**Group query.** Count of `Pick` in the group-period set, and distinct `Bet.id` on those rows.

| | Headline | Subline |
| --- | --- | --- |
| A | `{n} calls` | `{user} took sides on {bets} bets.` |
| B | `{n} locks` | The period, written out. The board was open. |

Group: swap `{user}` for `{group}`. Kicker: `{periodLabel} · Callit`.

### 2. The record — win rate
Icon: `Percent`. Big number: `{wins}-{losses}` in Archivo.

**User query.** `summarizePicks(picks)` → `wins`, `losses`, `winPct` (pushes out of the denominator, already the helper's rule).
**Group query.** Sum of WIN and LOSS on the group-period picks, same percentage. Or, optionally, the first-place member's record as a second line, not the big number.

| | Headline | Subline |
| --- | --- | --- |
| A | `{pct} win rate` | `{wins} wins, {losses} losses, {pushes} pushes.` |
| B | `{wins} and {losses}` | Sharp if `{pct} >= 60`. Even if 45–59. The climb starts now if under 45. |

Do not say "around the money."

### 3. Longest shot that held
Icon: `ArrowBendUpRight`. Big number: American odds (`+350`).

**User query.** Among `Pick` rows with `result = 'WIN'` in the period, the one with the largest `Pick.odds` (American; `profitMultiplier` in `lib/odds/american.ts` is the right order). Show only if `odds >= 150`. Prefer this over a money-net "biggest win."
**Group query.** Same, over all group-period winning picks. Subline names the member.

| | Headline | Subline |
| --- | --- | --- |
| A | `{title}` | `{user} locked {odds}. It held.` |
| B | `The long shot` | `{odds} on {title}.`

Never "cashed at."

### 4. Nemesis — or the other way around
Icon: `Users`. Big number: the head-to-head record vs that person, `{w}-{l}`.

**User query.** From period rivalry games (opposite sides, decided): `nemesis` = the opponent with the largest `losses - wins` where they lead the user; `favorite` = the opponent with the largest `wins - losses` where the user leads. Prefer a nemesis card if one exists, else the favorite. Same idea as `computeWrapped` today, without the emoji avatar.
**Group query.** The pair of members with the most decided opposite-side games in the period; show the leader and the record. If no pair has three or more games, skip.

| | Headline | Subline |
| --- | --- | --- |
| A (nemesis) | `vs {opponent}` | `They have the edge, {record}. Run it back.` |
| B (favorite) | `vs {opponent}` | `You have the edge, {record}. They keep coming back.` |

Group B: `{leader} has the edge on {trailer}, {record}.`

### 5. Favorite category
Icon: `SquaresFour`. Big number: the category label (or the pick count).

**User query.** `Bet.category` of the user's period picks, mode of the set, plus share (count / picks). Labels from `lib/categories.ts` (Sports, Video games, …), no icon emoji.
**Group query.** Same, over group-period picks.

| | Headline | Subline |
| --- | --- | --- |
| A | `{category}` | `{n} of {picks} picks. That was the board.` |
| B | `{category} most weeks` | `{share} of the period's locks.` |

### 6. Best win streak
Icon: `TrendUp`. Big number: `{bestStreak}`.

**User query.** `summarizePicks(period picks).bestStreak`. This is the pass-1 win/loss streak, already in `lib/stats.ts`. Also show the current streak as a subline if `streak.type = 'W'`.
**Group query.** Max `bestStreak` among members, computed on each member's group-period picks; name the member.

Skip if `bestStreak < 3`.

| | Headline | Subline |
| --- | --- | --- |
| A | `{n}-win heater` | Best run in the period. Current is `{current}` if still live. |
| B | `{n} straight` | `{user} stacked {n} wins before the run broke.` |

Group: `{member} ran {n} straight in {group}.`

### 7. Rival streak
Icon: `UserSwitch`. Big number: `{n}` (longest per-pair win run in the period, or still live into the period).

**User query.** For each opponent, take the rivalry game list (pass-1-adjacent, fine to spec), compute the best consecutive `W` run that overlaps the period. Show the opponent with the longest run, if `n >= 3`.
**Group query.** The pair with the longest one-way run in the period.

| | Headline | Subline |
| --- | --- | --- |
| A | `{n} on {opponent}` | `{user} took {n} straight in that series.` |
| B | `A series` | `{n} in a row vs {opponent}. The ledger noticed.` |

This is a *rival* streak, not an activity streak.

### 8. Badge wall
Icon: `Medal`. Big number: badge count in the period, or the top-tier name.

**User query.** `UserBadge` rows in the period, ordered by `unlockedAt`. Render up to six Phosphor marks from `badge-catalog.json` (no emoji field). If none, skip (do not show an empty wall).
**Group query.** Distinct badges unlocked by members in the period; name the member next to a gold one.

| | Headline | Subline |
| --- | --- | --- |
| A | `{n} badges` | The list, typographic: `{name}, {name}, {name}.` |
| B | `{top_badge}` | The one that landed last: `{name} on {date}.` |

### 9. Wildest line
Icon: `Waveform`. Big number: the line or the odds, whichever is the hook (`O/U 75.5`, or `+450`).

**User query.** Two candidates, pick the more extreme with a stable rule: (1) the winning or taken `Pick.odds` farthest from even (`abs(odds)` with plus-money preferred), including losses, if `abs(odds) >= 200`; (2) else the `Market.line` with the largest absolute value among markets the user picked (for totals and spreads). Use the bet title in the subline. Skip if nothing qualifies.
**Group query.** Same, over all group-period picks. Name the member.

| | Headline | Subline |
| --- | --- | --- |
| A | `{line_or_odds}` | `{user} took that number on {title}.` |
| B | `Wildest line` | `{title}. The number was {line_or_odds}.` |

### 10. Place in the group — or the group standings
Icon: `Ranking`. Big number: `1st`, `2nd`, `3rd`, or the W-L-T of first place.

**User query.** Of the user's groups, pick the one with the most period picks. Rank the user in that group with the `groupLeaderboard` sort on period data. Big number is the place (`2nd`). Subline is `{wins}-{losses} in {group}`. Skip if the user is in no group with three members and five settled picks.
**Group query.** This is the closer. Big number is first place's record. Under it, a typographic standings list (Rank, Player, W-L-T, Streak as `W-3` / `L-1`, per DIRECTION §3.6). No crown, no flame.

| | Headline | Subline |
| --- | --- | --- |
| A (user) | `{place} in {group}` | `{record} on the period board.` |
| B (group) | `{leader} ran the table` | `{record}. The ladder is on the next screen, and on this card as type.` |

---

## Share format

Each card exports a 9:16 story image and can also emit a 1200x630 OG cut (number on the right, name and kicker on the left, footer "Open the recap on Callit" plus the short URL). See `share-card-copy.md` for OG title and description, and DIRECTION §3.10 for type and layout. Tapping Share is required; nothing auto-posts.

Deep links: `/wrapped?period={period}` for the user, `/g/{groupId}/wrapped?period={period}` for the group (adjust if E11 already chose a path). Eligibility for the weekly push is in `notification-catalog.md` (`weekly_recap_ready`).
