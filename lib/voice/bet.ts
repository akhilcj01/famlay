/**
 * Voice parse -> the existing create path. Pure: no server imports, safe in a client component.
 *
 * SIGNATURE (call this from the create screen):
 *
 *   voiceBetToCreatePayload(parse: VoiceBetParse, opts?: VoiceBetOptions): VoiceBetPayloadResult
 *
 *   type VoiceBetOptions = {
 *     selected?: number[];                  // indices into parse.lines; default: every line with 2+ sides
 *     parlay?: boolean;                     // default: parse.game === "parlay" and 2+ lines selected
 *     parlayPicks?: Record<number, number>; // line index -> side index backed in the parlay (default 0)
 *     transcript?: string;                  // what was said; stored as the bet's prompt (first 280 chars)
 *     title?: string;                       // default: voiceBetTitle(parse)
 *     groupId?: string | null;              // default null (no group, link only)
 *     stakeType?: StakeType;                // "POINTS" | "MONEY" | "MEALS" | "CENTS" | "CUSTOM"; default from parse.stake
 *     stakeLabel?: string;                  // CUSTOM only ("wash the car"); default from parse.stake.label
 *     stakeAmount?: number;                 // default from parse.stake, else the stake type's default
 *     settleMode?: "CREATOR" | "VOTE";      // default "CREATOR"
 *     lineMode?: "OPEN" | "APPROVAL";       // default "APPROVAL"
 *     vig?: number;                         // 0..0.1, default 0 (fair prices)
 *   };
 *   type VoiceBetPayloadResult = { ok: true; payload: CreateBetPayload } | { ok: false; error: string };
 *
 * USE:
 *   const r = voiceBetToCreatePayload(parse, { selected, transcript, groupId, stakeType, stakeAmount });
 *   if (!r.ok) show(r.error);
 *   else {
 *     const res = await createBetAction(r.payload);   // app/actions.ts, unchanged
 *     if (res.slug) router.push(`/b/${res.slug}?new=1`);   // same as components/Wizard.tsx send()
 *   }
 *
 * The existing action already takes explicit per-outcome probabilities (`markets[].outcomes[].prob`,
 * createBetSchema in lib/validation.ts), requires sign-in, rate-limits as a "write" and returns
 * `{ slug }` or `{ error }`, so no new server action is needed. The chance on each line side in
 * `parse` (after any slider edit) is the probability the bet is posted with; lib/bets.ts createBet
 * normalizes each market to sum to 1 and derives the American odds.
 *
 * Each selected line becomes one market:
 *   moneyline, first_to, spread -> kind "moneyline" (first_to and spread keep their number in `line`)
 *   multi_way                  -> kind "winner"
 *   over_under                 -> kind "total" (line + unit, Over / Under)
 *   yes_no                     -> kind "custom" (Yes / No)
 *   prop                       -> kind "prop"
 * A parlay adds one extra Yes/No market first, "Parlay: leg + leg", priced at the product of its
 * legs; the legs stay on the bet as their own markets. Clubs ride along as labels: "Akhil (Barcelona)".
 */
import { detectCategory, type Category } from "../categories";
import { DEFAULT_STAKE_TYPE, STAKES, cleanStakeLabel, isCustomStake, type StakeType } from "../stakes";
import { STAKE_LABEL_ERROR, type CreateBetPayload } from "../validation";
import { parlayChance } from "./odds";
import { withClub } from "./price";
import type { VoiceBetParse, VoiceLine } from "./types";

export type VoiceBetOptions = {
  selected?: number[];
  parlay?: boolean;
  parlayPicks?: Record<number, number>;
  /** Which of the selected lines are legs of the parlay (default: every selected line). */
  parlayLegs?: number[];
  transcript?: string;
  title?: string;
  groupId?: string | null;
  stakeType?: StakeType;
  stakeAmount?: number;
  /** CUSTOM only: what the loser owes. Falls back to the label the parse heard. */
  stakeLabel?: string;
  settleMode?: "CREATOR" | "VOTE";
  lineMode?: "OPEN" | "APPROVAL";
  vig?: number;
};

export type VoiceBetPayloadResult = { ok: true; payload: CreateBetPayload } | { ok: false; error: string };

type PayloadMarket = CreateBetPayload["markets"][number];

/** The bet schema accepts 0.5%..99.5% per side. */
const prob = (p: number) => Math.min(0.995, Math.max(0.005, Number.isFinite(p) ? p : 0.5));

const ACTIVITY_CATEGORY: Record<string, Category> = {
  fifa: "video_games",
  "nba 2k": "video_games",
  "video game": "video_games",
  "pickup basketball": "sports",
  golf: "sports",
  "ping pong": "sports",
  pickleball: "sports",
  tennis: "sports",
  pool: "sports",
  bowling: "sports",
  darts: "sports",
  cornhole: "sports",
  poker: "board_games",
  chess: "board_games",
  "board game": "board_games",
  cards: "board_games",
  eating: "eating",
  drinking: "eating",
  chores: "chores",
  running: "fitness",
  fitness: "fitness",
};

/** The lib/categories.ts key a voice bet is filed under. */
export function voiceBetCategory(parse: Pick<VoiceBetParse, "activity">, transcript = ""): Category {
  const a = (parse.activity ?? "").toLowerCase();
  return ACTIVITY_CATEGORY[a] ?? detectCategory(`${a} ${transcript}`);
}

/**
 * The game's name when the parse really names one ("fifa", "pickup basketball"), else "". A
 * placeholder ("custom", "other") or the matchup said back ("chocolate vs vanilla 1v1") names none.
 */
export function namedActivity(activity: string | null | undefined, sides: { label: string }[] = []): string {
  const a = activity?.trim() ?? "";
  const low = a.toLowerCase();
  if (!a || /^(?:custom|other|bet|game|unknown|none|misc)$/.test(low) || /\b(?:vs|versus)\b/.test(low)) return "";
  return sides.some((s) => s.label.trim() && low.includes(s.label.trim().toLowerCase())) ? "" : a;
}

/** "Akhil vs Rohan, fifa", "Akhil, AJ, Rishi, TJ: poker", or the first line's label for a yes/no. */
export function voiceBetTitle(parse: Pick<VoiceBetParse, "sides" | "activity" | "lines" | "game">): string {
  const what = namedActivity(parse.activity, parse.sides);
  const first = parse.lines.find((l) => l.sides.length >= 2);
  const yesNoFirst = first && (first.market_type === "yes_no" || first.market_type === "prop") && parse.sides.length < 2;
  let title: string;
  if (parse.game === "parlay") title = `Parlay: ${parse.lines.map((l) => l.label).join(" + ")}`;
  else if (yesNoFirst || parse.sides.length === 0) title = first?.label ?? what ?? "";
  else if (parse.sides.length === 2) title = `${parse.sides[0].label} vs ${parse.sides[1].label}${what ? `, ${what}` : ""}`;
  else title = `${parse.sides.map((s) => s.label).join(", ")}${what ? `: ${what}` : ""}`;
  return (title || "Voice bet").slice(0, 120);
}

function marketFor(line: VoiceLine, index: number, parse: VoiceBetParse, oddsSource: PayloadMarket["oddsSource"]): PayloadMarket | null {
  if (line.sides.length < 2 || line.sides.length > 10) return null;
  const label = line.label.trim().slice(0, 80) || "Line";
  const key = `${line.market_type}_${index}`;
  const outs = (keys: string[], clubs: boolean) =>
    line.sides.map((s, i) => ({ key: keys[i] ?? `o${i}`, label: (clubs ? withClub(s.label, parse.teams) : s.label).trim().slice(0, 60) || `Side ${i + 1}`, prob: prob(s.chance) }));
  const unit = line.unit && !["winner", "yes_no"].includes(line.unit) ? line.unit.slice(0, 30) : undefined;
  switch (line.market_type) {
    case "moneyline":
      return { key, kind: "moneyline", label, line: line.line, outcomes: outs(["a", "b"], true), ...(unit ? { unit } : {}), oddsSource };
    case "first_to":
      return { key, kind: "moneyline", label, line: line.line, outcomes: outs(["a", "b"], true), ...(unit ? { unit } : {}), oddsSource };
    case "spread":
      return { key, kind: "moneyline", label, line: line.line, outcomes: outs(["a", "b"], false), ...(unit ? { unit } : {}), oddsSource };
    case "multi_way":
      return { key, kind: "winner", label, line: null, outcomes: outs([], true), oddsSource };
    case "over_under":
      return { key, kind: "total", label, line: line.line, outcomes: outs(["over", "under"], false), ...(unit ? { unit } : {}), oddsSource };
    case "yes_no":
      return { key, kind: "custom", label, line: null, outcomes: outs(["yes", "no"], false), oddsSource };
    case "prop":
      return { key, kind: "prop", label, line: line.line, outcomes: outs(line.sides.length === 2 ? ["yes", "no"] : [], false), ...(unit ? { unit } : {}), oddsSource };
  }
}

/**
 * Build the createBetAction payload from a (possibly edited) parse. Fails with a short message
 * instead of throwing when the parse cannot be posted yet (refused, sides still missing, no line).
 */
export function voiceBetToCreatePayload(parse: VoiceBetParse, opts: VoiceBetOptions = {}): VoiceBetPayloadResult {
  if (parse.behavior === "refuse") return { ok: false, error: parse.reasoning || "We can't make that bet." };
  const all = parse.lines.map((_, i) => i);
  const selected = [...new Set(opts.selected ?? all)].filter((i) => Number.isInteger(i) && i >= 0 && i < parse.lines.length).sort((a, b) => a - b);
  const playable = selected.filter((i) => parse.lines[i].sides.length >= 2);
  if (!playable.length) return { ok: false, error: parse.followUp?.question ?? "Add who is on each side and pick at least one line." };

  const oddsSource: PayloadMarket["oddsSource"] = parse.chanceSource === "user_set" ? "user" : parse.chanceSource === "ai" ? "ai" : parse.event ? "live" : "math";
  const markets: PayloadMarket[] = [];
  // The parlay rides on the legs the creator chose; every selected line unless they narrowed it.
  const legIdx = opts.parlayLegs ? playable.filter((i) => opts.parlayLegs!.includes(i)) : playable;
  const parlay = (opts.parlay ?? parse.game === "parlay") && legIdx.length >= 2;
  if (parlay) {
    const picks = legIdx.map((i) => parse.lines[i].sides[opts.parlayPicks?.[i] ?? 0] ?? parse.lines[i].sides[0]);
    const p = prob(parlayChance(picks.map((s) => s.chance)));
    const legs = legIdx.map((i, k) => (isSideLabel(parse.lines[i]) ? `${picks[k].label}: ${parse.lines[i].label}` : `${parse.lines[i].label} ${picks[k].label}`));
    const legRefs = legIdx.map((i, k) => {
      const leg = marketFor(parse.lines[i], i, parse, oddsSource);
      const side = leg?.outcomes[parse.lines[i].sides.indexOf(picks[k])];
      return leg?.key && side?.key ? { key: leg.key, outcome: side.key } : null;
    });
    markets.push({
      key: "parlay",
      kind: "custom",
      label: `Parlay: ${legs.join(" + ")}`.slice(0, 80),
      line: null,
      outcomes: [
        { key: "yes", label: "All legs hit", prob: p },
        { key: "no", label: "Any leg misses", prob: 1 - p },
      ],
      oddsSource,
      // What it rides on (leg market key + side key), so its result follows its legs (lib/parlay.ts).
      ...(legRefs.every((l) => l != null) ? { legs: legRefs.filter((l) => l != null) } : {}),
    });
  }
  for (const i of playable) {
    const m = marketFor(parse.lines[i], i, parse, oddsSource);
    if (m) markets.push(m);
  }
  if (!markets.length) return { ok: false, error: "Pick at least one line." };

  const transcript = (opts.transcript ?? "").replace(/\s+/g, " ").trim();
  const title = (opts.title?.trim() || voiceBetTitle({ ...parse, lines: playable.map((i) => parse.lines[i]) })).slice(0, 120);
  const participants = [...new Set(parse.sides.flatMap((s) => s.members ?? [s.label]).map((p) => p.trim().slice(0, 40)).filter(Boolean))].slice(0, 12);
  const category = voiceBetCategory(parse, transcript);

  const said = parse.stake;
  const stakeType: StakeType = opts.stakeType ?? (said && said.type !== "BRAGGING" ? said.type : DEFAULT_STAKE_TYPE);
  const saidAmount = said && said.type === stakeType && said.amount && said.amount > 0 ? said.amount : undefined;
  const custom = isCustomStake(stakeType);
  const stakeAmount = custom ? 1 : opts.stakeAmount && opts.stakeAmount > 0 ? opts.stakeAmount : (saidAmount ?? STAKES[stakeType].defaultAmount);
  // A custom stake is its text: what the creator typed, else what the parse heard. No text, no bet.
  const stakeLabel = custom ? cleanStakeLabel(opts.stakeLabel ?? (said?.type === "CUSTOM" ? said.label : undefined)) : null;
  if (custom && !stakeLabel) return { ok: false, error: STAKE_LABEL_ERROR };

  // One "why" row per sentence; decimals like 0.650000 are not sentence ends.
  const why = parse.reasoning
    .replace(/([.!?])\s+(?=\p{Lu})/gu, "$1\n")
    .split("\n")
    .map((s) => s.trim().slice(0, 400))
    .filter(Boolean)
    .slice(0, 8);

  return {
    ok: true,
    payload: {
      title,
      input: { template: "ANY", prompt: (transcript || title).slice(0, 280), participants, category },
      // Every voice line is fixed-price: the creator saw these numbers on the ticket and pressed Send,
      // so picks never move them (Market.fixed), whatever the chanceSource.
      markets: markets.slice(0, 12).map((m) => ({ ...m, fixed: true })),
      why,
      research: null,
      source: parse.chanceSource === "ai" ? "ai" : "math",
      category,
      stakeType,
      stakeAmount: Math.min(100000, stakeAmount),
      ...(stakeLabel ? { stakeLabel } : {}),
      vig: Math.min(0.1, Math.max(0, opts.vig ?? 0)),
      groupId: opts.groupId ?? null,
      settleMode: opts.settleMode ?? "CREATOR",
      lineMode: opts.lineMode ?? "APPROVAL",
    },
  };
}

const isSideLabel = (l: VoiceLine) => l.market_type === "moneyline" || l.market_type === "first_to" || l.market_type === "multi_way";
