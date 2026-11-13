# bet-catalog.json schema (for E4 and E10)

File: `/workspace/callit/team/research/bet-catalog.json`  
Updated: Friday, November 13, 2026 (America/New_York).

The file is a JSON object: `{ "version": 1, "updated": "YYYY-MM-DD", "count": N, "templates": [ ... ] }`. Re-validate with `python3 /workspace/callit/team/research/validate-bet-catalog.py`.

## Template fields

| Field | Type | Rules |
|---|---|---|
| `id` | string | Unique kebab-case: `^[a-z0-9]+(?:-[a-z0-9]+)*$`. Stable primary key. Do not reuse an id for a different bet. |
| `category` | string | One of: `pickup-basketball`, `sports`, `video-games`, `board-games`, `eating-drinking`, `chores`, `fitness`, `trivia`, `life-events`, `travel-time`, `school-work`, `wild`. |
| `title` | string | Short human label for a chip or suggestion row. No emojis. |
| `example_prompt` | string | How a user would type the bet into the E4 box. Use as a few-shot example and as chip-prefill text. |
| `participants` | enum | `1v1` \| `group` \| `solo-vs-line`. |
| `lines` | array | One or more markets. Each has `type`, `label`, `default_line` (number or `null`), `unit`. |
| `lines[].type` | enum | `moneyline` \| `over_under` \| `prop` \| `first_to` \| `spread` \| `yes_no`. |
| `lines[].default_line` | number \| null | Sensible prior (e.g. burrito finish `4.5` minutes). `null` for moneylines and open props. |
| `lines[].unit` | string | `minutes`, `makes`, `points`, `goals`, `winner`, `yes_no`, etc. |
| `inputs_needed` | string[] | What the AI should infer or ask in one tight follow-up (`recent_head_to_head`, `skill_gap`, `attempts`, `deadline`, …). |
| `odds_method` | enum | `elo_h2h` \| `binomial` \| `poisson` \| `reference_api` \| `user_set` \| `coin_flip`. See `reference-odds.md` for the first four. |
| `settlement` | enum | `self_report` \| `group_vote` \| `photo_proof` \| `external_result`. |
| `stakes_suggested` | string[] | Always lead with `bragging`. May also include `meal`, `iou`, `chores-swap`. Never a payment request. |
| `tags` | string[] | For E10 filters (`fc26`, `nba`, `north-star`, `non-alcohol`, …). |

## How E4 should use this

E4’s main path is still the single natural-language box, not a template wizard (backlog). This catalog is:

1. **Shortcut chips** on the create screen — show a short set (e.g. tags containing `north-star`, plus recent user categories). Prefill the box with `example_prompt`, then let the user edit.
2. **Few-shot / schema hints** for the cheap OpenAI call: include 3–5 nearest templates (by tag or embedding later) so the model returns `title`, `participants`, `lines`, `settlement`, and a why-string in under 3s.
3. **Default lines** when the user omits a number (“burrito race” → O/U 4.5 minutes). Always editable before send.
4. If `odds_method` is `reference_api` (NFL/NBA/soccer watch-party), run the E3 fallback order in `reference-odds.md`. Otherwise use math (`elo_h2h`, `binomial`, `poisson`) or `user_set` / `coin_flip`.
5. Honor `inputs_needed`: ask at most one combined clarification; never a long form.

## How E10 should use this

E10 suggestions (“bets you’d make”) are rules-first, cheap-model rerank, cached:

1. Pull the user’s recent categories, rivals, groups, and stake types.
2. Candidate-generate from templates whose `tags` / `category` match, plus rivalry rematches (`pickup-game-to-11` after a hoops ledger, `fc26-clubs-1v1` after an FC night).
3. Rewrite `example_prompt` with real friend names and dates. Keep `id` on the suggestion so create can hydrate default lines.
4. Rank with the cheap model (or a simple recency/category score if the model is over budget). Cache the ranked list.
5. Never suggest alcohol-forward or prohibited life-event templates (minors, non-consenting private facts). This catalog is already non-alcohol-forward in the eating/drinking set.
6. Default stake chip remains bragging rights.

Do not treat this JSON as production schema frozen in the database — copy or import what E4/E10 need, but keep ids stable when you do.
