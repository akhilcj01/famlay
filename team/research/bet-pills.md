# Bet pills

Research date: Friday, November 13, 2026, America/New_York. Research only. No emoji.
Machine-readable companion: [bet-types.json](bet-types.json). Human-readable version of the same catalog, for Design and Product.
Map `catalog_id` to [bet-catalog.json](bet-catalog.json) when a template already exists. Default lines below are what cbet can wire into the picker.

Handicap: the side giving points is negative; the side receiving is positive. `Market.line` is the signed handicap on `line_on` (first listed side if omitted). Display minus is U+2212.

## Top-level pills

Order is fixed. Pickup basketball is first.

| Order | Pill id | Label |
| --- | --- | --- |
| 1 | `pickup-basketball` | Pickup basketball |
| 2 | `hoops-1v1` | 1v1 hoops |
| 3 | `fifa-fc` | FIFA / FC |
| 4 | `golf` | Golf |
| 5 | `poker` | Poker |
| 6 | `chores` | Chores |
| 7 | `eating` | Eating |
| 8 | `trivia` | Trivia |
| 9 | `custom` | Custom |

## Templates (35)

Each row is one picker tile. Required slots must be filled before send. Default line is the value to pre-fill; `—` means a moneyline or yes/no with no number.

| Id | Pill | Label | Catalog id | Line types | Default line | Required slots |
| --- | --- | --- | --- | --- | --- | --- |
| `pickup-winner` | pickup-basketball | Winner | `pickup-5v5-full-court` | moneyline | — | sideA, sideB |
| `pickup-spread` | pickup-basketball | Point spread | `pickup-game-to-11` | spread | -2.5 | sideA, sideB |
| `pickup-first-to-11` | pickup-basketball | First to 11 | `pickup-game-to-11` | first_to | 11 | sideA, sideB |
| `pickup-most-made-shots` | pickup-basketball | Most made shots | `pickup-threes-makes-out-of-20` | moneyline, over_under | — | sideA, sideB |
| `pickup-game-to-21` | pickup-basketball | Game to 21 | `pickup-game-to-21` | moneyline, over_under | — | sideA, sideB |
| `pickup-threes-out-of-20` | pickup-basketball | Threes out of 20 | `pickup-threes-makes-out-of-20` | moneyline, over_under, prop | 15.5 | sideA, sideB |
| `pickup-free-throws-out-of-10` | pickup-basketball | Free throws out of 10 | `pickup-free-throws-out-of-10` | moneyline, over_under | 13.5 | sideA, sideB |
| `pickup-plus-minus-run` | pickup-basketball | Plus-minus run | `pickup-plus-minus-run` | over_under | 2.5 | sideA, sideB |
| `pickup-first-to-5` | pickup-basketball | First to 5 baskets | `pickup-first-to-5-baskets` | first_to, over_under | 5 | sideA, sideB |
| `hoops-1v1-winner` | hoops-1v1 | 1v1 winner | `pickup-game-to-11` | moneyline | — | sideA, sideB |
| `hoops-1v1-first-to-11` | hoops-1v1 | 1v1 first to 11 | `pickup-game-to-11` | first_to | 11 | sideA, sideB |
| `hoops-1v1-spread` | hoops-1v1 | 1v1 spread | `pickup-game-to-11` | spread | -2.5 | sideA, sideB |
| `hoops-1v1-most-makes` | hoops-1v1 | 1v1 most makes | `pickup-threes-makes-out-of-20` | moneyline, over_under | 8.5 | sideA, sideB |
| `fc-match-result` | fifa-fc | Match result | `fc26-clubs-1v1` | moneyline | — | sideA, sideB |
| `fc-total-goals` | fifa-fc | Total goals | `fc26-clubs-1v1` | over_under | 3.5 | sideA, sideB |
| `fc-both-teams-score` | fifa-fc | Both teams to score | `fc26-both-teams-score` | yes_no | — | sideA, sideB |
| `fc-spread` | fifa-fc | Goal spread | `fc26-clubs-1v1` | spread | -1.0 | sideA, sideB |
| `fc-first-scorer` | fifa-fc | First scorer | `fc26-first-scorer` | prop, yes_no | — | sideA, sideB |
| `fc-clean-sheet` | fifa-fc | Clean sheet | `fc26-clean-sheet` | yes_no, over_under | 0.5 | sideA, sideB |
| `fc-player-goals` | fifa-fc | Player goals | — | prop | 0.5 | sideA, player |
| `fc-phrase-count` | fifa-fc | Counted phrase | — | over_under | 2.5 | speaker, phrase |
| `golf-eighteen-winner` | golf | 18-hole winner | `golf-eighteen-net` | moneyline | — | sideA, sideB |
| `golf-eighteen-total` | golf | 18-hole combined strokes | `golf-eighteen-net` | over_under | 165.5 | sideA, sideB |
| `golf-match-play-spread` | golf | Match-play spread | `golf-eighteen-net` | spread | -3.0 | sideA, sideB |
| `poker-most-chips` | poker | Most chips, 90 min | `poker-most-chips-90-min` | moneyline, multi_way | — | players |
| `poker-first-out` | poker | First out | — | multi_way | — | players |
| `chores-dishes-by-8pm` | chores | Dishes by 8pm | `chores-dishes-by-8pm` | yes_no | — | event |
| `chores-who-does-the-dishes` | chores | Who does the dishes | `chores-who-does-the-dishes` | moneyline | — | sideA, sideB |
| `chores-trash-week` | chores | Trash this week | `chores-trash-week` | moneyline, over_under | 4.5 | sideA, sideB |
| `eat-burrito-race` | eating | Burrito race | `eat-burrito-speed` | moneyline, over_under | 4.5 | sideA, sideB |
| `eat-wings-first-to-10` | eating | First to 10 wings | `eat-wings-first-to-10` | first_to, over_under | 10 | sideA, sideB |
| `trivia-first-to-5` | trivia | First to 5 buzzes | `trivia-first-to-5-buzz` | first_to | 5 | sideA, sideB |
| `trivia-head-to-head` | trivia | Head-to-head correct | `trivia-head-to-head-correct` | moneyline, over_under | 13.5 | sideA, sideB |
| `parlay-two-leg` | custom | Two-leg parlay | — | moneyline | — | leg1, leg2 |
| `custom-open` | custom | Custom | — | moneyline | — | sideA, sideB |

## Per-template markets

### Winner (`pickup-winner`)

- Pill: `pickup-basketball`. Catalog: `pickup-5v5-full-court`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Winner | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |

### Point spread (`pickup-spread`)

- Pill: `pickup-basketball`. Catalog: `pickup-game-to-11`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: -2.5.
- Note: Default line is -2.5 on the favorite (the side giving points is negative). If no favorite is named, line_on is the first listed side.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Point spread | `spread` | -2.5 | {favorite} -2.5 (0.5); {underdog} +2.5 (0.5) |

### First to 11 (`pickup-first-to-11`)

- Pill: `pickup-basketball`. Catalog: `pickup-game-to-11`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 11.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| First to 11 | `first_to` | 11 | {sideA} (0.5); {sideB} (0.5) |

### Most made shots (`pickup-most-made-shots`)

- Pill: `pickup-basketball`. Catalog: `pickup-threes-makes-out-of-20`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.
- Note: Lead moneyline is the bet. Combined O/U 15.5 is the catalog default from pickup-threes-makes-out-of-20; drop it if the user set a different total.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Most made shots | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |
| Combined makes | `over_under` | 15.5 | Over 15.5 (0.5); Under 15.5 (0.5) |

### Game to 21 (`pickup-game-to-21`)

- Pill: `pickup-basketball`. Catalog: `pickup-game-to-21`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Game to 21 | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |
| Combined points | `over_under` | 28.5 | Over 28.5 (0.5); Under 28.5 (0.5) |

### Threes out of 20 (`pickup-threes-out-of-20`)

- Pill: `pickup-basketball`. Catalog: `pickup-threes-makes-out-of-20`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 15.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Who hits more | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |
| Combined makes out of 30 | `over_under` | 15.5 | Over 15.5 (0.5); Under 15.5 (0.5) |

### Free throws out of 10 (`pickup-free-throws-out-of-10`)

- Pill: `pickup-basketball`. Catalog: `pickup-free-throws-out-of-10`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 13.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Who hits more | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |
| Combined makes out of 20 | `over_under` | 13.5 | Over 13.5 (0.5); Under 13.5 (0.5) |

### Plus-minus run (`pickup-plus-minus-run`)

- Pill: `pickup-basketball`. Catalog: `pickup-plus-minus-run`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 2.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Run margin | `over_under` | 2.5 | Over 2.5 (0.5); Under 2.5 (0.5) |

### First to 5 baskets (`pickup-first-to-5`)

- Pill: `pickup-basketball`. Catalog: `pickup-first-to-5-baskets`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| First to 5 | `first_to` | 5 | {sideA} (0.5); {sideB} (0.5) |
| Combined baskets | `over_under` | 4.5 | Over 4.5 (0.5); Under 4.5 (0.5) |

### 1v1 winner (`hoops-1v1-winner`)

- Pill: `hoops-1v1`. Catalog: `pickup-game-to-11`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| 1v1 winner | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |

### 1v1 first to 11 (`hoops-1v1-first-to-11`)

- Pill: `hoops-1v1`. Catalog: `pickup-game-to-11`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 11.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| First to 11 | `first_to` | 11 | {sideA} (0.5); {sideB} (0.5) |

### 1v1 spread (`hoops-1v1-spread`)

- Pill: `hoops-1v1`. Catalog: `pickup-game-to-11`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: -2.5.
- Note: Giver is negative. Default -2.5 on the favorite, or on the first listed side if no favorite is named.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Point spread | `spread` | -2.5 | {favorite} -2.5 (0.5); {underdog} +2.5 (0.5) |

### 1v1 most makes (`hoops-1v1-most-makes`)

- Pill: `hoops-1v1`. Catalog: `pickup-threes-makes-out-of-20`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 8.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Most makes | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |
| Makes by one player | `prop` | 8.5 | Over 8.5 (0.5); Under 8.5 (0.5) |

### Match result (`fc-match-result`)

- Pill: `fifa-fc`. Catalog: `fc26-clubs-1v1`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.
- Note: People are the sides. Club names are labels on teams, never participants.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Match winner | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |

### Total goals (`fc-total-goals`)

- Pill: `fifa-fc`. Catalog: `fc26-clubs-1v1`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 3.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Total goals | `over_under` | 3.5 | Over 3.5 (0.5); Under 3.5 (0.5) |

### Both teams to score (`fc-both-teams-score`)

- Pill: `fifa-fc`. Catalog: `fc26-both-teams-score`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Both teams to score | `yes_no` | — | Yes (0.5); No (0.5) |

### Goal spread (`fc-spread`)

- Pill: `fifa-fc`. Catalog: `fc26-clubs-1v1`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: -1.0.
- Note: Catalog default from fc26-clubs-1v1 is -1.0. Giver is negative.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Goal spread | `spread` | -1.0 | {favorite} -1 (0.5); {underdog} +1 (0.5) |

### First scorer (`fc-first-scorer`)

- Pill: `fifa-fc`. Catalog: `fc26-first-scorer`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.
- Note: Player-prop shape. Swap the named side if the user names a specific scorer.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| First scorer is {sideA}'s team | `yes_no` | — | Yes (0.5); No (0.5) |

### Clean sheet (`fc-clean-sheet`)

- Pill: `fifa-fc`. Catalog: `fc26-clean-sheet`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 0.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| {sideA} keeps a clean sheet | `yes_no` | — | Yes (0.5); No (0.5) |
| Goals conceded by {sideA} | `over_under` | 0.5 | Over 0.5 (0.5); Under 0.5 (0.5) |

### Player goals (`fc-player-goals`)

- Pill: `fifa-fc`. Catalog: `none`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 0.5.
- Note: Player prop. Default line 0.5 goals for the named player.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| {player} goals | `prop` | 0.5 | Over 0.5 (0.5); Under 0.5 (0.5) |

### Counted phrase (`fc-phrase-count`)

- Pill: `fifa-fc`. Catalog: `none`.
- Sides schema: `two_teams` (min 2, max 2).
- Default line: 2.5.
- Note: Counted-phrase prop. Default 2.5 mentions. Used for lines like Rohan saying “you have to score that”.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Times {speaker} says {phrase} | `over_under` | 2.5 | Over 2.5 (0.5); Under 2.5 (0.5) |

### 18-hole winner (`golf-eighteen-winner`)

- Pill: `golf`. Catalog: `golf-eighteen-net`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Lowest net | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |

### 18-hole combined strokes (`golf-eighteen-total`)

- Pill: `golf`. Catalog: `golf-eighteen-net`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 165.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Combined strokes | `over_under` | 165.5 | Over 165.5 (0.5); Under 165.5 (0.5) |

### Match-play spread (`golf-match-play-spread`)

- Pill: `golf`. Catalog: `golf-eighteen-net`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: -3.0.
- Note: Research default of -3.0 strokes on the favorite (giver negative). Not a catalog line; golf-eighteen-net only ships moneyline and 165.5 total.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Stroke spread | `spread` | -3.0 | {favorite} -3 (0.5); {underdog} +3 (0.5) |

### Most chips, 90 min (`poker-most-chips`)

- Pill: `poker`. Catalog: `poker-most-chips-90-min`.
- Sides schema: `n_players` (min 3, max 8).
- Default line: none.
- Note: N-way winner. Prior is 1/n when no record is stated. 90-minute session is the catalog default.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Biggest stack | `multi_way` | — | {player} (1/n) |

### First out (`poker-first-out`)

- Pill: `poker`. Catalog: `none`.
- Sides schema: `n_players` (min 3, max 8).
- Default line: none.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| First out | `multi_way` | — | {player} (1/n) |

### Dishes by 8pm (`chores-dishes-by-8pm`)

- Pill: `chores`. Catalog: `chores-dishes-by-8pm`.
- Sides schema: `yes_no` (min 0, max 2).
- Default line: none.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Dishes done by 8pm | `yes_no` | — | Yes (0.5); No (0.5) |

### Who does the dishes (`chores-who-does-the-dishes`)

- Pill: `chores`. Catalog: `chores-who-does-the-dishes`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Who does the dishes | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |

### Trash this week (`chores-trash-week`)

- Pill: `chores`. Catalog: `chores-trash-week`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 4.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Who takes the trash | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |
| Nights the trash goes out | `over_under` | 4.5 | Over 4.5 (0.5); Under 4.5 (0.5) |

### Burrito race (`eat-burrito-race`)

- Pill: `eating`. Catalog: `eat-burrito-speed`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 4.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Who finishes first | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |
| Time to finish | `over_under` | 4.5 | Over 4.5 (0.5); Under 4.5 (0.5) |

### First to 10 wings (`eat-wings-first-to-10`)

- Pill: `eating`. Catalog: `eat-wings-first-to-10`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 10.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| First to 10 wings | `first_to` | 10 | {sideA} (0.5); {sideB} (0.5) |
| Time to 10 | `over_under` | 6.5 | Over 6.5 (0.5); Under 6.5 (0.5) |

### First to 5 buzzes (`trivia-first-to-5`)

- Pill: `trivia`. Catalog: `trivia-first-to-5-buzz`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| First to 5 buzzes | `first_to` | 5 | {sideA} (0.5); {sideB} (0.5) |

### Head-to-head correct (`trivia-head-to-head`)

- Pill: `trivia`. Catalog: `trivia-head-to-head-correct`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: 13.5.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Who gets more right | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |
| Combined correct | `over_under` | 13.5 | Over 13.5 (0.5); Under 13.5 (0.5) |

### Two-leg parlay (`parlay-two-leg`)

- Pill: `custom`. Catalog: `none`.
- Sides schema: `parlay` (min 2, max 2).
- Default line: none.
- Note: Each leg is its own market. Combined parlay chance is the product of independent leg chances if no correlation is stated. Do not invent a third leg.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Leg 1 | `moneyline` | — | {leg1.sideA} (0.5); {leg1.sideB} (0.5) |
| Leg 2 | `moneyline` | — | {leg2.sideA} (0.5); {leg2.sideB} (0.5) |

### Custom (`custom-open`)

- Pill: `custom`. Catalog: `none`.
- Sides schema: `two_players` (min 2, max 2).
- Default line: none.
- Note: Fallback pill. Ask a follow-up if sides are missing. No default line unless the user states one.

| Market | Type | Line | Sides |
| --- | --- | --- | --- |
| Winner | `moneyline` | — | {sideA} (0.5); {sideB} (0.5) |

