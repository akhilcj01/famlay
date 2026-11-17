import type { ReactNode } from "react";

/**
 * Callit create-card contracts (DIRECTION §D9).
 *
 * Section 1 is copied field-for-field from Growth's contract, team/research/voice-to-bet-spec.md
 * (main d0c221e), which matches cbet's parser in lib/nl/parse.ts. Same names, no aliasing: the
 * parser's `VoiceBetParse` drops straight into `CreateCardProps.draft`. Do not rename fields here
 * without changing the spec.
 *
 * Section 2 is presentational props only. Components hold no data logic: the parent owns the
 * draft and UI state (selected lines, slot status) and passes slices down; callbacks report
 * intent back up.
 */

/* ------------------------------------------------------------------ */
/* 1. Voice-to-bet parse (voice-to-bet-spec.md, "Output object")       */
/* ------------------------------------------------------------------ */

/** "context" is an open question the model asks to sharpen the line (it never blocks sending). */
export type VoiceSlot = "activity" | "game" | "sides" | "teams" | "record" | "modifiers" | "lines" | "stake" | "context";

export type ChanceSource = "laplace" | "laplace+modifier" | "user_set" | "even" | "ai" | "live";

/** A real game the bet follows: its stored reference, "Warriors at Spurs", and whether it is being played now. */
/** `books`: how many sportsbooks the price is the consensus of (absent when it came from the scores feed alone). */
export type VoiceEvent = { ref: string; label: string; live: boolean; books?: number };

export type VoiceSide = {
  label: string;
  members?: string[]; // the people on an n-person team (2v2 through 10v10)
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

export type VoiceMarketType = "moneyline" | "over_under" | "spread" | "prop" | "yes_no" | "first_to" | "multi_way";

export type VoiceLine = {
  market_type: VoiceMarketType;
  label: string;
  line: number | null;
  line_on?: string;
  unit?: string;
  sides: VoiceLineSide[];
  /** A line the app or the model proposed (total goals, a handicap, a player prop), not one the user said. Its prices are kept as they are. */
  suggested?: true;
};

export type VoiceStake = {
  type: "POINTS" | "MEALS" | "CENTS" | "BRAGGING" | "CUSTOM";
  amount?: number; // never shown on share surfaces
  /** CUSTOM only: what was said ("Loser washes my car"). Stake information: never on share surfaces. */
  label?: string;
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
  chance: number | null; // 0-1, probability of chanceOn
  chanceOn: string | null; // record holder, sides[0], a line side, or "parlay"
  chanceSource: ChanceSource;
  reasoning: string;
  followUp: VoiceFollowUp | null;
  /** One short line on how the game was understood ("Kemps: partners win by collecting four of a kind"), so the user can see it got it. */
  understanding?: string;
  /** Set when the bet is on a real game from the scores feed: the line is priced from it and keeps following it. */
  event?: VoiceEvent;
};

/** One turn of the back-and-forth: a question the app asked and what the user said (null: skipped). */
export type VoiceTurn = { question: string; answer: string | null };

/* ------------------------------------------------------------------ */
/* 2. Presentational props                                             */
/* ------------------------------------------------------------------ */

/** The 9 top-level pills from team/research/bet-types.json (`pills[].id`), in order. */
export type CreatePillId =
  | "pickup-basketball"
  | "hoops-1v1"
  | "fifa-fc"
  | "golf"
  | "poker"
  | "chores"
  | "eating"
  | "trivia"
  | "custom";

export type CreatePill = { id: CreatePillId; label: string };

/** Per-card-section fill state; drives the "settle into place" motion. */
export type SlotStatus = "empty" | "filling" | "filled";

/** Card sections. `bet` = activity + game + title line; `who` = sides + teams; `chances` = record + modifiers + chance. */
export type CardSection = "bet" | "who" | "chances" | "lines" | "stake";

export type SlotStatusMap = Partial<Record<CardSection, SlotStatus>>;

export type CategoryPillsProps = {
  pills: CreatePill[];
  selected?: CreatePillId | null;
  onSelect?: (id: CreatePillId) => void;
};

export type BetSectionProps = {
  label: string;
  status: SlotStatus;
  /** Set when followUp.slot points into this section: section takes the focus ring. */
  focused?: boolean;
  /** Shows a quiet "Edit" pill when set. */
  onEdit?: () => void;
  children?: ReactNode;
};

export type SidesPillsProps = {
  sides: VoiceSide[];
  teams?: VoiceTeamLabel[] | null;
  editable?: boolean;
  onAdd?: () => void;
  onRemove?: (label: string) => void;
};

export type RecordChipProps = { record: VoiceRecord };

export type ModifierPillsProps = {
  modifiers: VoiceModifier[];
  onRemove?: (index: number) => void;
};

export type ChanceSliderProps = {
  /** Two-way sides; for 3+ sides render a read-only split bar. */
  sides: VoiceSide[];
  /** 0-1 probability of `chanceOn` (VoiceBetParse.chance). */
  chance: number | null;
  chanceOn: string | null;
  chanceSource: ChanceSource;
  reasoning?: string;
  /** New 0-1 chance for `chanceOn`; the parent sets chanceSource to "user_set". */
  onChange?: (chance: number) => void;
  /** Display-only odds per side label, already formatted (e.g. "+186"). */
  odds?: Record<string, string>;
  disabled?: boolean;
  /** Three or more sides: each side's 0-1 share, in `sides` order. Missing means an even split. */
  shares?: number[];
};

export type LinePillsProps = {
  lines: VoiceLine[];
  /** Indices into `lines` the user has toggled on; 2+ shows "Parlay N legs". */
  selected: number[];
  onToggle?: (index: number) => void;
  onAdd?: () => void;
};

export type FollowUpPromptProps = {
  followUp: VoiceFollowUp;
  /** Tap-to-answer pills, UI-only (not on the contract). */
  suggestions?: string[];
  onAnswer?: (text: string) => void;
  onMic?: () => void;
  busy?: boolean;
};

export type StakePillProps = { stake: VoiceStake | null; onChange?: (stake: VoiceStake | null) => void };

export type MicState = "idle" | "listening" | "processing";

export type CreateMicProps = {
  state: MicState;
  /** 0-1 live input level; drives the ring. */
  level?: number;
  /** Elapsed listening time in seconds. */
  seconds?: number;
  onPress?: () => void;
  size?: number;
};

export type CreateCardProps = {
  /** Parser output, possibly partial while streaming. */
  draft: Partial<VoiceBetParse>;
  status: SlotStatusMap;
  /** Bet title shown in "The bet" section; defaults to a label built from activity/game/sides. */
  title?: string;
  /** Live transcript or the typed line. */
  transcript?: string;
  mic?: CreateMicProps;
  onTranscriptChange?: (text: string) => void;
  onEditSection?: (section: CardSection) => void;
  sidesActions?: Pick<SidesPillsProps, "onAdd" | "onRemove" | "editable">;
  onChanceChange?: (chance: number) => void;
  odds?: Record<string, string>;
  selectedLines?: number[];
  onToggleLine?: (index: number) => void;
  onAddLine?: () => void;
  followUpSuggestions?: string[];
  onFollowUpAnswer?: (text: string) => void;
  onStakeChange?: (stake: VoiceStake | null) => void;
  /** Primary action ("Post the bet"); hidden when absent. */
  onSubmit?: () => void;
  submitLabel?: string;
  busy?: boolean;
};

/** Which card section a follow-up slot focuses. */
export const SLOT_SECTION: Record<VoiceSlot, CardSection> = {
  activity: "bet",
  game: "bet",
  sides: "who",
  teams: "who",
  record: "chances",
  modifiers: "chances",
  context: "chances",
  lines: "lines",
  stake: "stake",
};

/** Laplace prior for the record holder, (W+1)/(N+2), 0-1. Display helper only; cbet's lib owns the real math. */
export function laplace(r: Pick<VoiceRecord, "wins" | "games">): number {
  return (r.wins + 1) / (r.games + 2);
}
