import type { ReactNode } from "react";

/**
 * Callit create-card contracts (DIRECTION §D9).
 *
 * Two layers:
 *  1. `CreateDraft`: the slot shape a voice / text parse fills (cbet's parser on voice-bet and
 *     Growth's parsed-bet JSON map onto it 1:1). Pure data, JSON-serialisable, no React.
 *  2. Component props: presentational only. Components hold no data logic; the parent owns the
 *     draft and passes slices down, callbacks report intent back up.
 *
 * Every slot is optional while dictation is in flight; `SlotStatus` drives the "settle into place"
 * animation per section.
 */

/* ------------------------------------------------------------------ */
/* 1. Draft slots                                                      */
/* ------------------------------------------------------------------ */

/** Category pill ids shown on /new. Presentational; the parser should emit one of these. */
export type CreateCategoryId =
  | "video_game"
  | "pickup_basketball"
  | "one_v_one"
  | "golf"
  | "pool"
  | "poker"
  | "board_game"
  | "fantasy"
  | "sports_game"
  | "eating"
  | "chores"
  | "gym"
  | "running"
  | "trivia"
  | "life"
  | "custom";

/** Phosphor icon keys the category pills understand. */
export type CreateIconKey =
  | "game" | "basketball" | "versus" | "golf" | "pool" | "poker" | "board" | "fantasy"
  | "sports" | "eating" | "chores" | "gym" | "running" | "trivia" | "life" | "custom";

export type CreateCategory = { id: CreateCategoryId; label: string; icon: CreateIconKey };

/** One side of the bet. `people` are display names ("Akhil", "Rohan"); `team` is the club/team they play as. */
export type DraftSide = {
  id: string;
  /** Display label, e.g. "Akhil + Rohan". Defaults to people joined with " + ". */
  label: string;
  people: string[];
  /** e.g. "Barcelona" in FC 26, "Shirts" in pickup. */
  team?: string;
};

/** Head-to-head history: `holder` (a side id) won `wins` of the last `n`. */
export type DraftRecord = {
  holder: string;
  wins: number;
  n: number;
  /** Original phrase, e.g. "AJ has beat TJ eight out of ten times". */
  text?: string;
};

/** A condition that moves the odds, e.g. "AJ is playing on one foot". */
export type DraftModifier = {
  id: string;
  text: string;
  /** Side id this modifier helps or hurts. */
  side?: string;
  direction: "helps" | "hurts" | "neutral";
};

export type ChanceSource = "record" | "ai" | "user";

/** Per-side percentage. `pct` values across sides sum to 100. */
export type DraftChance = {
  bySide: { side: string; pct: number }[];
  source: ChanceSource;
  /** One short sentence, e.g. "8 of 10 gives 75%, one foot drops AJ to 38%". */
  reasoning?: string;
};

export type LineKind = "winner" | "spread" | "total" | "btts" | "prop" | "custom";

export type DraftLine = {
  id: string;
  /** e.g. "Total goals", "Rohan says 'shoot'". */
  label: string;
  kind: LineKind;
  /** Over/under or spread value, e.g. 3.5. */
  value?: number;
  /** Display odds, already formatted, e.g. { over: "-120", under: "+100" } or { a: "+150", b: "-150" }. */
  odds?: Record<string, string>;
  selected: boolean;
};

export type FollowUpAnswerType = "text" | "number" | "choice";

export type DraftFollowUp = {
  id: string;
  question: string;
  answerType: FollowUpAnswerType;
  /** Tap-to-answer pills, e.g. ["Under 5'10", "About the same", "Taller"]. */
  suggestions?: string[];
};

export type StakeType = "FUN" | "MONEY" | "MEALS" | "CENTS";

export type DraftStake = { type: StakeType; amount?: number; /** Original phrase, e.g. "loser buys wings". */ text?: string };

export type CreateDraft = {
  title: string;
  category: CreateCategoryId;
  /** Free-form game/activity, e.g. "FC 26", "one-on-one to 11". */
  game?: string;
  sides: DraftSide[];
  record?: DraftRecord;
  modifiers: DraftModifier[];
  chance?: DraftChance;
  lines: DraftLine[];
  followUp?: DraftFollowUp | null;
  stake?: DraftStake;
  source?: "ai" | "rules";
};

export type SlotKey = "bet" | "who" | "chances" | "lines" | "stake";

export type SlotStatus = "empty" | "filling" | "filled";

export type SlotStatusMap = Partial<Record<SlotKey, SlotStatus>>;

/* ------------------------------------------------------------------ */
/* 2. Component props                                                  */
/* ------------------------------------------------------------------ */

export type CategoryPillsProps = {
  categories: CreateCategory[];
  selected?: CreateCategoryId | null;
  onSelect?: (id: CreateCategoryId) => void;
};

export type BetSectionProps = {
  label: string;
  status: SlotStatus;
  /** Shows a quiet "Edit" pill when set. */
  onEdit?: () => void;
  children?: ReactNode;
};

export type SidesPillsProps = {
  sides: DraftSide[];
  editable?: boolean;
  onAdd?: () => void;
  onRemove?: (sideId: string) => void;
  onRename?: (sideId: string, label: string) => void;
};

export type RecordChipProps = {
  record: DraftRecord;
  /** Side id to display name. */
  sideLabel: (sideId: string) => string;
};

export type ModifierPillsProps = {
  modifiers: DraftModifier[];
  sideLabel: (sideId: string) => string;
  onRemove?: (id: string) => void;
};

export type ChanceSliderProps = {
  /** Two-sided slider; for 3+ sides render a read-only split bar. */
  sides: { id: string; label: string }[];
  chance: DraftChance;
  /** Called with the first side's new pct (0-100); parent sets source to "user". */
  onChange?: (firstSidePct: number) => void;
  /** Display-only odds per side id, already formatted (e.g. "+163"). */
  odds?: Record<string, string>;
  disabled?: boolean;
};

export type LinePillsProps = {
  lines: DraftLine[];
  onToggle?: (id: string) => void;
  onAdd?: () => void;
};

export type FollowUpPromptProps = {
  followUp: DraftFollowUp;
  onAnswer?: (text: string) => void;
  onMic?: () => void;
  busy?: boolean;
};

export type StakePillProps = { stake?: DraftStake; onChange?: (stake: DraftStake) => void };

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
  draft: Partial<CreateDraft>;
  status: SlotStatusMap;
  /** Live transcript or the typed line. */
  transcript?: string;
  mic?: CreateMicProps;
  onTranscriptChange?: (text: string) => void;
  onEditSlot?: (slot: SlotKey) => void;
  sidesActions?: Pick<SidesPillsProps, "onAdd" | "onRemove" | "onRename" | "editable">;
  onChanceChange?: (firstSidePct: number) => void;
  odds?: Record<string, string>;
  onToggleLine?: (id: string) => void;
  onAddLine?: () => void;
  onFollowUpAnswer?: (text: string) => void;
  onStakeChange?: (stake: DraftStake) => void;
  /** Primary action ("Post the bet"); hidden when absent. */
  onSubmit?: () => void;
  submitLabel?: string;
  busy?: boolean;
};

/** Laplace starting chance for the record holder: (W+1)/(N+2), as a 0-100 integer. Display helper only. */
export function recordStartPct(r: Pick<DraftRecord, "wins" | "n">): number {
  return Math.round(((r.wins + 1) / (r.n + 2)) * 100);
}
