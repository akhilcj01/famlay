# Voice-to-bet spec

Research date: Friday, November 13, 2026, America/New_York. Research only. No emoji. No app-code edits.

This slot schema is the contract between cbet's parser output and Design's props in `components/create/types.ts`. As of this date, neither `/workspace/callit/components/create/types.ts` nor `/workspace/callit-voice/components/create/types.ts` exists. Field names below are the contract to land in that file. They were checked against the existing fallback parser in `lib/nl/parse.ts` (`Extracted`: `record`, `teams`, `participants`, `ou`) and against the team-lead slot list. Where the older extractor uses `participants` or `category`, the create-screen contract uses `sides` and `activity`.

The 15 spoken examples with exact expected JSON live in [voice-evals.md](voice-evals.md). Those are cbet's parser tests. This file is the schema, the chance math, and the follow-up rules.

## Output object

```ts
export type VoiceSlot =
  | "activity"
  | "game"
  | "sides"
  | "teams"
  | "record"
  | "modifiers"
  | "lines"
  | "stake";

export type ChanceSource =
  | "laplace"
  | "laplace+modifier"
  | "user_set"
  | "even"
  | "ai";

export type VoiceSide = {
  label: string;
  members?: string[]; // 2v2 or n-person team
};

export type VoiceTeamLabel = {
  side: string; // matches a sides[].label or a member name
  label: string; // club or squad name, never a participant
};

export type VoiceRecord = {
  name: string;
  wins: number;
  games: number;
  opponent?: string;
};

export type VoiceModifier = {
  text: string;
  appliesTo: string; // a side label or member
  kind: "advantage" | "disadvantage";
};

export type VoiceLineSide = {
  label: string;
  chance: number; // 0-1, 6 decimal places
};

export type VoiceLine = {
  market_type:
    | "moneyline"
    | "over_under"
    | "spread"
    | "prop"
    | "yes_no"
    | "first_to"
    | "multi_way";
  label: string;
  line: number | null;
  line_on?: string;
  unit?: string;
  sides: VoiceLineSide[];
};

export type VoiceStake = {
  type: "POINTS" | "MEALS" | "CENTS" | "BRAGGING";
  amount?: number; // never shown on share surfaces
};

export type VoiceFollowUp = {
  question: string; // exactly one question
  slot: VoiceSlot;
};

export type VoiceBetParse = {
  behavior: "create" | "clarify" | "refuse";
  activity: string | null; // "pickup basketball", "fifa", "golf", ...
  game: string | null; // "1v1", "2v2", "game to 11", "18 holes", "parlay"
  sides: VoiceSide[];
  teams: VoiceTeamLabel[] | null;
  record: VoiceRecord | null;
  modifiers: VoiceModifier[];
  lines: VoiceLine[];
  stake: VoiceStake | null; // optional; null means bragging rights / POINTS
  chance: number | null; // 0-1, see chanceOn
  chanceOn: string | null; // record holder, sides[0], a line side, or "parlay"
  chanceSource: ChanceSource;
  reasoning: string;
  followUp: VoiceFollowUp | null;
};
```

Mapping from `lib/nl/parse.ts` `Extracted`: `participants` → `sides`; `category` / activity phrase → `activity`; `bestOf` / "game to N" / "1v1" → `game`; `record` stays `record` (add `opponent` when the vs-target is named); `teams` (club ratings) → `teams` as labels; stated totals / spreads → `lines`. `modifiers`, `chance`, `chanceSource`, `reasoning`, and `followUp` are new on this contract.

`chance` is the probability of `chanceOn`. If a head-to-head record is present, `chanceOn` is the record holder. Else it is `sides[0].label`, or the first line side for yes/no and totals, or `"parlay"` for a multi-leg combined chance. `chance` may be `null` only when sides are missing (clarify).

## Chance math

1. **User-set or accepted line.** If the user stated a handicap, a total, or an agreed price, that line is stored on `lines` and `chanceSource` is `"user_set"`. A user-set line overrides cache, The Odds API, and any model. Chance on each side of that line is even `0.500000` unless a record is also present, in which case Laplace (then modifiers) still prices the moneyline, not the agreed handicap number.

2. **Laplace prior.** When a W of N record is stated, `chance = (W + 1) / (N + 2)` for the named record holder. The opponent's two-way chance is `(N - W + 1) / (N + 2)`, which is `1 - chance`. Worked examples: Akhil 3 of 10 → `4/12 = 0.333333`; Rohan 7 of 10 → `8/12 = 0.666667`; AJ 8 of 10 → `9/12 = 0.750000`; TJ 2 of 10 → `3/12 = 0.250000`. `chanceSource` is `"laplace"`.

3. **Modifier shrink.** After Laplace, each disadvantage modifier on a side ("on one foot", one hand, weak club, similar) applies once:

   `p' = 0.5 + (p - 0.5) * 0.6`

   The two-way opponent becomes `1 - p'`. AJ 8 of 10, then "on one foot": `0.5 + 0.25 * 0.6 = 0.650000`, TJ `0.350000`. `chanceSource` is `"laplace+modifier"`. An advantage modifier uses the inverse shrink `p' = 0.5 + (p - 0.5) / 0.6`, then clipped to `(0.02, 0.98)`. Club names are labels only — do not apply a club-rating adjustment unless a modifier is also stated.

4. **Even.** No record and no user-set price: `0.500000` two-way, or `1/n` for an n-way field. `chanceSource` is `"even"`.

5. **AI.** Only after the rules above, and only for residual context that is not a disadvantage modifier already shrunk (for example a stated shooting percentage rather than a W/N record). `chanceSource` is `"ai"`. `reasoning` must say what was adjusted. Parser tests in voice-evals.md do not require an `"ai"` source; they are exact on Laplace, shrink, even, and user-set.

6. **Parlay.** Combined `chance` is the product of independent leg chances when no correlation is stated. `chanceOn` is `"parlay"`.

Round every published chance to 6 decimal places. `reasoning` is one short paragraph that shows the arithmetic.

## When to ask a follow-up

Ask exactly one question. Set `behavior` to `"clarify"` and fill `followUp { question, slot }`. Still return every slot you could parse; do not drop a stated line just because a side is missing.

Ask when:

- **Missing sides.** You cannot name at least two sides (or the responsible person on a chore). `slot` is `"sides"`. Do not invent names. Examples: "First to 11 tonight"; "2v2 FIFA, Rohan and I are a team, …" (opposing pair missing); "Will the dishes be done by 8".
- **Ambiguous skill info.** Height, speed, or skill is mentioned but not a number and not a W/N record. `slot` is `"modifiers"` (or `"record"` if they would rather give recent results — default `"modifiers"`). Example: "How tall is Rohan, can he beat me in a game to 11?"

Do not ask a follow-up when sides and a playable line are present and the only gap is a missing record — use even chance and `behavior: "create"`. Do not ask on refuse cases (illegal, real-money sportsbook, minors, harm). Stake is optional; never block send on a missing stake.

## Create-screen props

Design should type the create screen from `VoiceBetParse` (same field names, no aliasing). The picker in [bet-types.json](bet-types.json) can pre-fill `activity` (pill), `lines` (default line and market type), and `sides` slots. The user can edit any slot before send. `followUp.question` is the one clarify prompt on the screen; `followUp.slot` focuses that field.

## Examples

See [voice-evals.md](voice-evals.md) for all 15 prompts and the exact expected JSON. The three prompts Akhil called out:

1. "Akhil won 3 of 10 vs Rohan, he's Barcelona, Rohan is Ivory Coast" — Laplace 0.333333 / 0.666667, clubs as labels, `chanceSource: "laplace"`.
2. "AJ vs TJ 1v1 basketball, AJ beat TJ 8 of 10, now playing on one foot" — Laplace 0.750000, then shrink to 0.650000 / 0.350000, `chanceSource: "laplace+modifier"`.
3. "2v2 FIFA, Rohan and I are a team, count of times Rohan says you have to score that" — counted-phrase O/U 2.5, `followUp.slot: "sides"` for the opposing pair.

