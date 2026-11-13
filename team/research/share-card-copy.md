# Callit share-card copy (D6)

Research date: Friday, November 13, 2026, America/New_York.  
Drop-in copy for D6 (and the E11 recap cards). Fits DIRECTION.md §3.10 and §4.9. The product name in every CTA and OG line is Callit; a later rename should be a find-replace on that word (and on `{short_url}`'s host, once it exists). No emoji. No gambling-ad language. No currency signs and no amounts on the image, in the OG title, or in the OG description. Default `{stake_label}` is `For bragging rights`. If a meal or IOU must be mentioned to a participant, use `IOU, not real money` and omit the figure (DIRECTION §0.8, legal-notes.md).

**Canonical link preview** (HTML `og:title` / `og:description` / `twitter:title` / `twitter:description` for a bet share, home, or invite):

- Title: `Callit: pick your side` (22 characters)
- Description: `Lines on tonight's pickup game. Free to play, no real money.` (61 characters)

Story-card headlines below are in-app / image typography. The question still appears on the OG image, not in the HTML title.

## Layout (already designed)

- **Story card, 1080x1920 (9:16):** wordmark top left, category chip top right, question in Geist Sans 700 (max 3 lines), percentages and odds in Archivo wdth 75, monograms, never emoji, footer `Pick a side → {short_url}`. Default stake line: `For bragging rights`.
- **OG card, 1200x630:** question left (max 2 lines) with picker monograms under it; up to three outcome blocks on the right (% large, American odds small); bottom rule is the CTA plus `{short_url}`. No localhost. `{short_url}` is `{host}/b/{slug}` from `NEXT_PUBLIC_APP_URL`.
- Variants in DIRECTION: result, rivalry, badge, Wrapped. This file fills those plus lock-in, other side taken, and weekly recap.

## Dynamic data and character limits

Measure after substitution, then clip with a typographic ellipsis. Never wrap a mid-word number.

| Surface | Limit | What to clip first |
| --- | --- | --- |
| Headline | 6 words, aim 28 characters | Drop the name, keep the hook |
| Subline | 12 words, aim 56 characters | Clip `{question}` |
| OG title | 60 characters | Clip `{question}` then the name |
| OG description | 110 characters (safe for iMessage, Slack, and X previews) | Clip `{question}` to 40, then drop `{stake_label}` |
| `{question}` on the story card | 3 lines at the 80px title size | End on a word |
| `{question}` on OG | 2 lines | End on a word |
| Display names | 12 characters in headlines, 18 in sublines | Use the username; no emoji |
| `{short_url}` | keep whole | Do not wrap the slug |
| American odds | unclipped | `+150`, `-110` |
| Records | unclipped | `6-5`, `6-5-1` if ties exist |

`{stake_label}` is `For bragging rights` unless the viewer is a participant *and* the creator opted to show a meal or IOU label, still with no amount: `Meal, IOU, not real money`. Public OG title and description stay on the canonical lines above and never include `{stake_label}` or an amount. `{host}` is the public host, never `localhost`. `{record}` is the post-settle rivalry record for the sharer vs the named friend.

If a placeholder is empty, use the next option that still makes sense, or drop the clause. Do not print the tokens.

Shared placeholders: `{app}` (Callit), `{creator}`, `{user}`, `{friend}`, `{opponent}`, `{group}`, `{question}`, `{side}`, `{side_a}`, `{side_b}`, `{their_side}`, `{line}`, `{odds}`, `{implied_pct}`, `{stake_label}`, `{record}`, `{record_before}`, `{wins}`, `{losses}`, `{badge_name}`, `{unlock_line}`, `{tier}`, `{picks}`, `{pct}`, `{place}`, `{period_label}`, `{slug}`, `{short_url}`.

---
## Bet created (`bet_created`)

Fields: `{creator}`, `{question}`, `{line}`, `{odds}`, `{implied_pct}`, `{side_a}`, `{side_b}`, `{stake_label}`, `{group}`, `{short_url}`, `{slug}`.

OG layout (DIRECTION §3.10): question left, up to three outcome blocks with % and American odds right, footer CTA + {short_url}. Story 9:16: wordmark, category chip, question, two stacked outcome blocks, '{creator} set the line', footer 'Pick a side → {short_url}'.

| Option | Headline | Subline | CTA (link preview) | OG title | OG description |
| --- | --- | --- | --- | --- | --- |
| 1 | The line is up | {creator} posted {question}. | Pick a side on Callit | Callit: pick your side | Lines on tonight's pickup game. Free to play, no real money. |
| 2 | New line, open board | {question}. {stake_label}. | Pick a side on Callit | Callit: pick your side | Lines on tonight's pickup game. Free to play, no real money. |
| 3 | {creator} set the line | {side_a} {odds}. {stake_label}. | Pick a side on Callit | Callit: pick your side | Lines on tonight's pickup game. Free to play, no real money. |

Word counts (templates, each placeholder = one word): option 1 headline 4, subline 4, option 2 headline 4, subline 4, option 3 headline 4, subline 5.

## Locked in (`locked_in`)

Fields: `{user}`, `{question}`, `{side}`, `{odds}`, `{implied_pct}`, `{stake_label}`, `{friend}`, `{short_url}`.

| Option | Headline | Subline | CTA (link preview) | OG title | OG description |
| --- | --- | --- | --- | --- | --- |
| 1 | Locked in | {user} took {side} at {odds}. | See the bet on Callit | Locked in on Callit | {user} took {side} at {odds} on {question}. {stake_label}. |
| 2 | The pick is in | {side} at {odds}. {stake_label}. | See the bet on Callit | {user} is locked in | {question}: {side} at {odds} ({implied_pct}). {stake_label}. |
| 3 | {user} locked a side | {question}. {side} {odds}. | Take the other side on Callit | {user} locked {side} | {question} at {odds}. Take the other side on Callit. |

Word counts (templates, each placeholder = one word): option 1 headline 2, subline 6, option 2 headline 4, subline 6, option 3 headline 4, subline 5.

## Someone took the other side (`other_side_taken`)

Fields: `{user}`, `{friend}`, `{question}`, `{side}`, `{their_side}`, `{odds}`, `{record}`, `{short_url}`.

| Option | Headline | Subline | CTA (link preview) | OG title | OG description |
| --- | --- | --- | --- | --- | --- |
| 1 | Two sides, one ledger | {friend} took {their_side}. It's live. | Open the bet on Callit | The other side is filled | {user} has {side}. {friend} has {their_side}. {question}. |
| 2 | {friend} took the other | {question} is a live bet now. | Open the bet on Callit | {friend} took the other side | {question}. {user} vs {friend}. Open the ledger on Callit. |
| 3 | It's a live bet | {user} vs {friend} on {question}. | Open the bet on Callit | It's a live bet on Callit | {question}. {side} vs {their_side}. Two sides, one ledger. |

Word counts (templates, each placeholder = one word): option 1 headline 4, subline 6, option 2 headline 4, subline 6, option 3 headline 4, subline 6.

## Rivalry flipped (`rivalry_flipped`)

Fields: `{user}`, `{opponent}`, `{record}`, `{record_before}`, `{wins}`, `{losses}`, `{question}`, `{short_url}`.

DIRECTION already uses 'You took the lead vs TJ' for the in-app flip. Option 2 is that line, generalized. Big number is the new record in Archivo.

| Option | Headline | Subline | CTA (link preview) | OG title | OG description |
| --- | --- | --- | --- | --- | --- |
| 1 | The record flipped | {user} leads {opponent}, {wins}-{losses}. | Open the rivalry on Callit | The record flipped on Callit | {user} takes the lead vs {opponent}, {wins}-{losses}. Was {record_before}. |
| 2 | You took the lead | vs {opponent}, {wins}-{losses}. That's the headline. | Open the rivalry on Callit | {user} took the lead | vs {opponent}, {wins}-{losses}. The series flipped on {question}. |
| 3 | {user} has the edge | {wins}-{losses} vs {opponent}. Run it back. | Open the rivalry on Callit | {user} has the edge vs {opponent} | The series is {wins}-{losses}. Open the rivalry on Callit. |

Word counts (templates, each placeholder = one word): option 1 headline 3, subline 8, option 2 headline 4, subline 10, option 3 headline 4, subline 9.

## Settled, won (`settled_won`)

Fields: `{user}`, `{friend}`, `{question}`, `{side}`, `{odds}`, `{record}`, `{record_before}`, `{stake_label}`, `{short_url}`.

DIRECTION result card: 'You called it' plus the rivalry change. Do not put a net, an IOU figure, or a currency sign on the image.

| Option | Headline | Subline | CTA (link preview) | OG title | OG description |
| --- | --- | --- | --- | --- | --- |
| 1 | You called it | {side} at {odds}. Record is {record}. | See the result on Callit | {user} called it on Callit | {question}: {side} at {odds}. The rivalry is {record}. |
| 2 | {user} called it | {question}. {stake_label}. | See the result on Callit | {user} called it | {side} at {odds}. vs {friend}, the record is {record}. |
| 3 | The pick held | {user} on {side}. Now {record} vs {friend}. | See the result on Callit | The pick held on Callit | {question}. {user} had {side} at {odds}. Record: {record}. |

Word counts (templates, each placeholder = one word): option 1 headline 3, subline 8, option 2 headline 3, subline 4, option 3 headline 3, subline 9.

## Settled, lost (good sport) (`settled_lost`)

Fields: `{user}`, `{friend}`, `{question}`, `{side}`, `{their_side}`, `{odds}`, `{record}`, `{stake_label}`, `{short_url}`.

Keep it dry, not mean. No 'got wrecked', no laughing-at copy. DIRECTION's in-app line is 'Tough one'.

| Option | Headline | Subline | CTA (link preview) | OG title | OG description |
| --- | --- | --- | --- | --- | --- |
| 1 | Tough one | {friend} took it. Record is {record}. | See the result on Callit | Tough one on Callit | {question} went to {friend}. {user} had {side}. The series is {record}. |
| 2 | {friend} called it | vs {user}, the series is {record}. | See the result on Callit | {friend} called it on Callit | {question}. {user} had {side}. Run it back. |
| 3 | Credit where it's due | {friend} had {their_side}. It's {record}. | Run it back on Callit | Credit where it's due | {friend} took {question}. The series is {record}. Run it back on Callit. |

Word counts (templates, each placeholder = one word): option 1 headline 2, subline 7, option 2 headline 3, subline 8, option 3 headline 4, subline 7.

## Badge unlocked (`badge_unlocked`)

Fields: `{user}`, `{badge_name}`, `{unlock_line}`, `{tier}`, `{short_url}`.

Use the share_card block in badge-catalog.json when present; these are the generic fallbacks. Medallion may be a 3D figure (DIRECTION), not an emoji.

| Option | Headline | Subline | CTA (link preview) | OG title | OG description |
| --- | --- | --- | --- | --- | --- |
| 1 | Badge unlocked | {badge_name}. {unlock_line} | See the badge on Callit | {badge_name} unlocked on Callit | {user} just unlocked {badge_name}. {unlock_line} |
| 2 | {badge_name} | {user} just unlocked it. | See the badge on Callit | {badge_name} on Callit | {user} unlocked a {tier} badge: {badge_name}. |
| 3 | On the board | {badge_name} is on {user}'s wall. | See the badge on Callit | A new badge on Callit | {user}: {badge_name}. {unlock_line} |

Word counts (templates, each placeholder = one word): option 1 headline 2, subline 3, option 2 headline 1, subline 4, option 3 headline 3, subline 6.

## Weekly recap (`weekly_recap`)

Fields: `{user}`, `{group}`, `{wins}`, `{losses}`, `{pct}`, `{picks}`, `{period_label}`, `{place}`, `{short_url}`.

Option 3 is the group-ladder close from R3. Eligibility: five settled picks in the period (wrapped-spec.md).

| Option | Headline | Subline | CTA (link preview) | OG title | OG description |
| --- | --- | --- | --- | --- | --- |
| 1 | The week in full | {user} went {wins}-{losses} on {picks} picks. | Open the recap on Callit | {user}'s week on Callit | {wins}-{losses} this week, {picks} picks. Open the recap on Callit. |
| 2 | {wins}-{losses} this week | {picks} settled picks. The cards are ready. | Open the recap on Callit | This week on Callit: {wins}-{losses} | {user} locked {picks} picks. Win rate {pct}. Open the recap. |
| 3 | Week locked | {group}: {user} finished {place}. {wins}-{losses}. | Open the recap on Callit | Week locked in {group} | {user} finished {place}, {wins}-{losses}. Open the group recap on Callit. |

Word counts (templates, each placeholder = one word): option 1 headline 4, subline 8, option 2 headline 5, subline 7, option 3 headline 2, subline 10.

## Recommended default option

Use option 1 of each type in v1. Option 2 is the alternate if a name is too long or a field is missing. Option 3 is the named or group-specific hook.

The share sheet itself (DIRECTION §4.9) is: story preview, Copy link, and `navigator.share` with the image attached where the OS allows it. The in-app confirmation can reuse the headline (`Locked in`, `You called it`, `The record flipped`) in Geist. No emoji on the toast or the card.
