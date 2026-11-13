# Callit badge catalog (R7)

Research date: Friday, November 13, 2026, America/New_York.  
Files: `badge-catalog.json` (30 badges) and this note. For E9 and D5 / D6. Research only.

Icons are Phosphor names only (regular, bold, or fill). No emoji. That matches DIRECTION.md D8: the current `lib/badges.ts` icons are being purged. Unlock copy and share lines are typographic, numbers-first, and free of gambling-ad language (`cash out`, `cashed`, `jackpot`, `win big`, `winnings`, `bookie`, `the house`).

Each badge id unlocks once per user (`UserBadge @@unique([userId, badge])`). Keep the 18 existing ids so current rows still resolve.

---

## Streaks, three kinds

1. **Win/loss streaks** already ship in pass 1 via `lib/stats.ts` `summarizePicks`: current `streak` (`W` or `L` plus count) and `bestStreak`, from settled picks, ignoring `PUSH`, ordered by `settledAt` (else `createdAt`). They feed Heater, Five Straight, Unconscious, and the Wrapped streak card. Do not re-derive these in a second helper.
2. **Rival streaks** (per pair) come from the rivalry game list in `lib/stats.ts`: two users, opposite `outcomeId` on the same `Market`, decided only. Product: these ship right after pass 1, so they are fine to spec. Used by Three on You, The Record Flipped, and Series Lead.
3. **Activity streaks** are later, under E9. A local day counts only if the user has an `Activity` row that day with type `PICK`, `SETTLED`, or `LINE_ADDED`. Creating a bet, joining a group, or opening the app does not count. `Seven Days In` and `Thirty Days In` are marked `needs: E9`. Do not fake them from `Pick.createdAt` alone.

---

## Existing badges in `lib/badges.ts`

All 18 ids are mapped. None were dropped.

| id | Disposition | Pass 1 name | Catalog name | Why |
| --- | --- | --- | --- | --- |
| first_pick | keep | First Call | First Call | Still the first lock. Icon: FlagBanner. |
| first_bet | rename | Bookie | The Opener | "Bookie" reads like a sportsbook. |
| creator_10 | keep | Line Cook | Line Cook | Harmless kitchen metaphor. Icon: NotePencil, not an emoji chef. |
| creator_25 | rename | The House | Twenty-Five Deep | "The House" is sportsbook language. |
| streak_3 | keep | Heater | Heater | Already wired to `bestStreak`. Icon: Lightning, not a flame. |
| streak_5 | rename | On Fire | Five Straight | Flame language is banned. |
| streak_10 | keep | Unconscious | Unconscious | Fine. Icon: Pulse. |
| underdog | rename | Dog Day | Long Shot | Drop "cash a pick" from the description. |
| rivalry_king | rename | Rivalry King | Series Lead | Crown glyphs are banned. |
| group_champ | keep | Group Champ | Group Champ | Same `isGroupChamp` helper. Icon: Ranking, not a trophy. |
| settle_saint | keep | Settle-Up Saint | Settle-Up Saint | Still five marked-paid Transfers. |
| night_owl | keep | Night Owl | Night Owl | `Pick.localHour` in `[0, 4)`. |
| sharp | keep | Sharp | Sharp | 60%+ on 20+ decided picks, pushes out of the denominator. |
| social | rename | Social Butterfly | Five Rivals | Numbers-first. Same opponent count. |
| founder | keep | Founder | Founder | `Activity.type = 'GROUP_CREATED'` (no `Group.creatorId`). |
| oracle | keep | Oracle | Oracle | Win on a market with 3+ outcomes. |
| line_maker | keep | Line Maker | Line Maker | `Market.proposerId` and `status = 'ACTIVE'`. |
| explorer | rename | Renaissance | Four Categories | Says the number. Same distinct `Bet.category` count. |

New (12): You Called It, The Record Flipped, Three on You, You Closed It, Early Lock, Alone on the Side, The Kitchen, Run It Back, Clean Week, Ten Locks, Seven Days In (E9), Thirty Days In (E9).

---

## Share moments

These eleven flip `share_moment` and include a headline, subline, and CTA in the JSON, ready for D6: You Called It, Five Straight, Unconscious, Long Shot, The Record Flipped, Series Lead, Three on You, Group Champ, Alone on the Side, Clean Week, Thirty Days In.

Use the share-card typography in DIRECTION.md §3.10 (Geist Sans, Archivo numerals, no amounts, default "For bragging rights"). The badge medallion can be a 3D figure (DIRECTION §2.5), not a glyph.

---

## How E9 should use this

- Evaluate in one pass after a pick lock, a settle, a vote accept, a paid transfer, a line going `ACTIVE`, or a `GROUP_CREATED` activity.
- Reuse `gatherBadgeFacts` and extend it for the new predicates (first win, fade, rematch, perfect week, rivalry flip, rival streak, closer, early bird, eating count). Do not add a second facts object if one field will do.
- Award rows in `UserBadge` with `seen = false` so D5 can play the unlock once.
- Skip `activity_streak_7` and `activity_streak_30` until E9 stores a user timezone (or a local-date key) and defines the three counting activity types above.
- Unlock copy in the JSON is the in-app line. No emoji, no mascot guilt.

Exact trigger strings live in `badge-catalog.json` under `trigger` and `trigger_detail`, written against `User`, `Bet`, `Market`, `Outcome`, `Pick`, `Transfer`, `SettleProposal`, `SettleVote`, `Group`, `GroupMember`, `Activity`, and `UserBadge`.
