/**
 * Deterministic pricing of a voice parse. Pure (imports only ./odds and types): the rules parser,
 * the /api/voice-bet route and the create screen all price through here, so the numbers on screen
 * are always the contract's math and never a model's guess.
 *
 *   priceParse(slots, hints?)   slots (sides, record, modifiers, lines ...) to a full VoiceBetParse
 *   repriceParse(parse)         re-run the math after the user edits any slot on the card
 *   setUserChance(parse, p)     the slider: p for parse.chanceOn (or `on`), chanceSource "user_set"
 *   parlayOf(parse, indices)    combined chance of the selected lines (product of legs)
 *   oddsByLabel(parse)          display odds per side label, for ChanceSliderProps.odds
 */
import { americanFromChance, applyModifierToSide, clipChance, evenChance, fmt6, formatAmericanOdds, laplace, parlayChance, round6, type ModifierKind } from "./odds";
import type { ChanceSource, VoiceBetParse, VoiceFollowUp, VoiceLine, VoiceModifier, VoiceRecord, VoiceSide, VoiceTeamLabel } from "./types";

/** Markets whose sides are the people (or teams) on the bet. */
const SIDE_MARKETS = new Set<VoiceLine["market_type"]>(["moneyline", "first_to", "multi_way"]);
export const isSideMarket = (l: Pick<VoiceLine, "market_type">) => SIDE_MARKETS.has(l.market_type);

/** Everything a parse holds before it is priced. */
export type VoiceSlots = Pick<VoiceBetParse, "activity" | "game" | "sides" | "teams" | "record" | "modifiers" | "lines" | "stake"> & { followUp?: VoiceFollowUp | null };

export type ModifierStep = {
  modifier: VoiceModifier;
  /** Whose modifier it is, relative to the record holder. */
  on: "self" | "opponent";
  /** The formula that ran on the record holder's chance. */
  op: "shrink" | "expand";
  before: number;
  after: number;
  clipped: boolean;
};

/** The record math, step by step, for `reasoning`. */
export type ChanceCalc = {
  holder: string;
  opponent: string | null;
  wins: number;
  games: number;
  /** Laplace (W+1)/(N+2). */
  base: number;
  steps: ModifierStep[];
  /** After modifiers and the clip. */
  final: number;
};

export type PriceHints = {
  /** An agreed price ("call it 70 percent for AJ", or the slider). Wins over Laplace. */
  userPrice?: { on: string; chance: number } | null;
  /** A line carries a number the user stated (handicap, total). No record: chanceSource "user_set". */
  statedLine?: boolean;
  /** Custom reasoning. Gets the record math (or null), the default text and the priced parse. */
  reasoning?: (calc: ChanceCalc | null, fallback: string, priced: VoiceBetParse) => string;
};

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** A suggested line whose prices are usable as they stand (two or more sides that sum to one). */
function keepsOwnPrice(line: VoiceLine): boolean {
  if (!line.suggested || line.sides.length < 2) return false;
  const sum = line.sides.reduce((a, s) => a + (Number.isFinite(s.chance) ? s.chance : NaN), 0);
  return Math.abs(sum - 1) < 0.01 && line.sides.every((s) => s.chance > 0 && s.chance < 1);
}

/** Does a line-side label stand for this person: the label itself, "Name (Club)", or a team they are on. */
export function labelIsPerson(label: string, person: string, sides: VoiceSide[]): boolean {
  if (same(label, person)) return true;
  if (label.toLowerCase().startsWith(`${person.trim().toLowerCase()} (`)) return true;
  const side = sides.find((s) => same(s.label, label));
  return Boolean(side?.members?.some((m) => same(m, person)));
}

/** Enough sides to post: two, or the one responsible person on a yes/no. */
export function sidesEnough(s: Pick<VoiceBetParse, "sides" | "lines" | "game">): boolean {
  if (s.sides.length >= 2) return true;
  const yesNoOnly = s.lines.length > 0 && s.lines.every((l) => l.market_type === "yes_no");
  return yesNoOnly && s.sides.length >= 1 && !(s.game && /^\d+v\d+$/.test(s.game) && s.game !== "1v1");
}

export const isParlay = (s: Pick<VoiceBetParse, "game" | "lines">) => s.game === "parlay" && s.lines.filter((l) => l.sides.length >= 2).length >= 2;

function recordCalc(record: VoiceRecord, labels: [string, string], holderIdx: 0 | 1, modifiers: VoiceModifier[], sides: VoiceSide[]): ChanceCalc {
  const base = laplace(record.wins, record.games);
  const steps: ModifierStep[] = [];
  let p = base;
  for (const m of modifiers) {
    const onSelf = labelIsPerson(labels[holderIdx], m.appliesTo, sides) || same(m.appliesTo, record.name);
    const onOpp = !onSelf && (labelIsPerson(labels[1 - holderIdx], m.appliesTo, sides) || (record.opponent ? same(m.appliesTo, record.opponent) : false));
    if (!onSelf && !onOpp) continue;
    const kind: ModifierKind = m.kind;
    const raw = onSelf ? applyModifierToSide(p, kind) : 1 - applyModifierToSide(1 - p, kind);
    const after = clipChance(raw);
    steps.push({ modifier: m, on: onSelf ? "self" : "opponent", op: Math.abs(raw - 0.5) < Math.abs(p - 0.5) ? "shrink" : "expand", before: p, after, clipped: after !== raw });
    p = after;
  }
  const final = clipChance(p);
  return { holder: record.name, opponent: record.opponent ?? labels[1 - holderIdx] ?? null, wins: record.wins, games: record.games, base, steps, final };
}

const trim6 = (n: number) => String(round6(Math.abs(n)));

/** "p' = 0.5 + (p - 0.5) * 0.6 = 0.5 + 0.25 * 0.6 = 0.650000" for one modifier step. */
export function stepFormula(s: ModifierStep): string {
  const d = s.before - 0.5;
  const sym = s.op === "shrink" ? "*" : "/";
  return `p' = 0.5 + (p - 0.5) ${sym} 0.6 = 0.5 ${d < 0 ? "-" : "+"} ${trim6(d)} ${sym} 0.6 = ${fmt6(s.after)}`;
}

/**
 * The record paragraph, arithmetic shown: the W-of-N sentence, Laplace for both sides, each
 * modifier's shrink (or its inverse), and the complement.
 */
export function explainRecord(c: ChanceCalc, opts: { verb?: "won" | "beat"; clubs?: boolean } = {}): string {
  const { holder: h, opponent: o, wins: w, games: n } = c;
  const head = opts.verb === "beat" && o ? `${h} beat ${o} ${w} of ${n}.` : `${h} won ${w} of ${n}${o ? ` vs ${o}` : ""}.`;
  const lap = `Laplace (${w}+1)/(${n}+2) = ${w + 1}/${n + 2} = ${fmt6(c.base)}`;
  let out: string;
  if (!c.steps.length) {
    out = `${head} ${lap}.${o ? ` ${o} (${n - w}+1)/(${n}+2) = ${n - w + 1}/${n + 2} = ${fmt6(1 - c.base)}.` : ""}`;
  } else {
    out = `${head} ${lap} for ${h}${o ? `, ${fmt6(1 - c.base)} for ${o}` : ""}.`;
    for (const s of c.steps) {
      const kind = s.modifier.kind === "disadvantage" ? "Disadvantage" : "Advantage";
      const moved = s.on === "opponent" ? `, which moves ${h}` : "";
      out += ` ${kind} modifier “${s.modifier.text}” applies to ${s.modifier.appliesTo}${moved}: ${stepFormula(s)}${s.clipped ? " after the clip to 0.02..0.98" : ""}.`;
    }
    if (o) out += ` ${o} is the complement ${fmt6(1 - c.final)}.`;
  }
  if (opts.clubs) out += " Clubs are labels only; no club-rating adjustment unless a modifier is also stated.";
  return out;
}

const NUM_WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
export const numWord = (n: number) => NUM_WORDS[n] ?? String(n);

function defaultReasoning(p: VoiceBetParse, calc: ChanceCalc | null, hints: PriceHints): string {
  const parts: string[] = [];
  if (isParlay(p)) {
    const legs = p.lines.filter((l) => l.sides.length >= 2);
    parts.push(`${numWord(legs.length)}-leg parlay.`);
    legs.forEach((l, i) => parts.push(`Leg ${i + 1}: ${l.label}, ${l.sides[0].label} ${fmt6(l.sides[0].chance)}.`));
    parts.push(`Combined chance is the product of independent legs: ${legs.map((l) => trim6(l.sides[0].chance)).join(" * ")} = ${fmt6(p.chance ?? 0)}.`);
  } else if (hints.userPrice && p.chance != null && p.chanceOn) {
    parts.push(`User-set chance: ${p.chanceOn} ${fmt6(p.chance)}. A user-set line or price overrides Laplace.`);
  } else if (calc) {
    parts.push(explainRecord(calc, { clubs: Boolean(p.teams?.length) }));
    if (hints.statedLine) parts.push("The stated line keeps its number with even sides.");
  } else if (p.chance == null) {
    parts.push("Sides are missing. chance is null until sides exist.");
  } else {
    const first = p.lines.find((l) => l.sides.length >= 2);
    const n = first?.sides.length ?? 2;
    if (p.modifiers.length) {
      const list = p.modifiers.map((m) => `“${m.text}” on ${m.appliesTo}`).join(", ");
      parts.push(`No record was stated, so there is no edge to shrink or grow: ${list} leaves the chance even ${fmt6(evenChance(n))}. Add a record or set the chance by hand.`);
    } else if (hints.statedLine) parts.push(`The stated line is user-set. No record was stated, so each side of it is even ${fmt6(evenChance(n))}.`);
    else if (n > 2) parts.push(`No record was stated, so each side is 1/${n} = ${fmt6(evenChance(n))}.`);
    else parts.push("Nothing said so far gives either side an edge, so it starts at 50/50. Say who usually wins, or drag the line.");
  }
  if (p.followUp) parts.push(`Follow-up is required on ${p.followUp.slot}.`);
  return parts.join(" ");
}

/**
 * Price every line and the headline chance from the slots. The contract's order: a user-set price
 * wins; else Laplace on the record, then each modifier; else even (0.5 or 1/n). Over/unders, yes/no
 * props and handicaps are even on each side. A parlay's chance is the product of its legs.
 */
export function priceParse(slots: VoiceSlots, hints: PriceHints = {}): VoiceBetParse {
  const { record, modifiers, sides } = slots;
  let calc: ChanceCalc | null = null;
  let userPriced = false;
  const up = hints.userPrice && Number.isFinite(hints.userPrice.chance) ? { on: hints.userPrice.on, chance: clipChance(hints.userPrice.chance) } : null;

  const lines: VoiceLine[] = slots.lines.map((line) => {
    const n = line.sides.length;
    if (n === 0) return { ...line, sides: [] };
    // A suggested line (lib/voice/suggest.ts or the model) was priced when it was made: keep its numbers.
    if (keepsOwnPrice(line)) return { ...line, sides: line.sides.map((s) => ({ label: s.label, chance: round6(s.chance) })) };
    const labels = line.sides.map((s) => s.label);
    if (n === 2) {
      const ui = up && !userPriced ? labels.findIndex((l) => same(l, up.on)) : -1;
      if (up && ui >= 0) {
        userPriced = true;
        const p = up.chance;
        return { ...line, sides: line.sides.map((s, i) => ({ label: s.label, chance: round6(i === ui ? p : 1 - p) })) };
      }
      if (record && record.games > 0 && isSideMarket(line) && !calc) {
        const hi = labels.findIndex((l) => labelIsPerson(l, record.name, sides));
        const other = hi === 0 ? 1 : 0;
        const oppOk = !record.opponent || slots.game !== "parlay" || labelIsPerson(labels[other], record.opponent, sides);
        if (hi >= 0 && oppOk) {
          calc = recordCalc(record, [labels[0], labels[1]], hi as 0 | 1, modifiers, sides);
          const p = calc.final;
          return { ...line, sides: line.sides.map((s, i) => ({ label: s.label, chance: round6(i === hi ? p : 1 - p) })) };
        }
      }
    }
    const even = round6(evenChance(n));
    return { ...line, sides: line.sides.map((s) => ({ label: s.label, chance: even })) };
  });
  // A record prices every two-way side market the same way (winner and first-to agree).
  const c = calc as ChanceCalc | null;
  if (c) {
    for (const line of lines) {
      if (!isSideMarket(line) || line.sides.length !== 2 || keepsOwnPrice(line)) continue;
      if (up && line.sides.some((s) => same(s.label, up.on))) continue;
      const hi = line.sides.findIndex((s) => labelIsPerson(s.label, c.holder, sides));
      if (hi < 0) continue;
      if (slots.game === "parlay" && c.opponent && !labelIsPerson(line.sides[hi === 0 ? 1 : 0].label, c.opponent, sides)) continue;
      line.sides = line.sides.map((s, i) => ({ label: s.label, chance: round6(i === hi ? c.final : 1 - c.final) }));
    }
  }

  const followUp = slots.followUp ?? null;
  const out: VoiceBetParse = {
    behavior: followUp ? "clarify" : "create",
    activity: slots.activity,
    game: slots.game,
    sides,
    teams: slots.teams && slots.teams.length ? slots.teams : null,
    record: record ?? null,
    modifiers,
    lines,
    stake: slots.stake ?? null,
    chance: null,
    chanceOn: null,
    chanceSource: "even",
    reasoning: "",
    followUp,
  };

  const first = lines.find((l) => l.sides.length >= 2 && !l.suggested) ?? lines.find((l) => l.sides.length >= 2);
  if (isParlay(out)) {
    out.chance = round6(parlayChance(lines.filter((l) => l.sides.length >= 2).map((l) => l.sides[0].chance)));
    out.chanceOn = "parlay";
  } else if (up && userPriced) {
    out.chance = round6(up.chance);
    out.chanceOn = lines.flatMap((l) => l.sides).find((s) => same(s.label, up.on))?.label ?? up.on;
  } else if (c) {
    out.chance = round6(c.final);
    out.chanceOn = c.holder;
  } else if (first) {
    out.chance = first.sides[0].chance;
    out.chanceOn = first.sides[0].label;
  }

  let source: ChanceSource = "even";
  if (up && userPriced) source = "user_set";
  else if (c) source = c.steps.length ? "laplace+modifier" : "laplace";
  else if (hints.statedLine) source = "user_set";
  out.chanceSource = source;

  const fallback = defaultReasoning(out, c, { ...hints, userPrice: up && userPriced ? up : null });
  out.reasoning = hints.reasoning ? hints.reasoning(c, fallback, out) : fallback;
  return out;
}

/**
 * Re-run the math on a parse the user edited (added a side, removed a modifier pill, typed a
 * record). Side-market lines take the current sides; a chance the user set by hand is kept unless
 * `keepUserSet` is false; a "sides" follow-up clears once the sides are there.
 */
export function repriceParse(parse: VoiceBetParse, opts: { keepUserSet?: boolean } = {}): VoiceBetParse {
  if (parse.behavior === "refuse") return parse;
  const parlay = parse.game === "parlay";
  const lines = parse.lines.map((l) => (!parlay && !l.suggested && isSideMarket(l) && parse.sides.length >= 2 ? { ...l, sides: parse.sides.map((s) => ({ label: s.label, chance: 0 })) } : l));
  const wasUser = parse.chanceSource === "user_set" && opts.keepUserSet !== false;
  const onLine = parse.chanceOn != null && lines.some((l) => l.sides.length === 2 && l.sides.some((s) => same(s.label, parse.chanceOn!)));
  const userPrice = wasUser && onLine && parse.chance != null ? { on: parse.chanceOn!, chance: parse.chance } : null;
  const followUp = parse.followUp && parse.followUp.slot === "sides" && sidesEnough({ ...parse, lines }) ? null : parse.followUp;
  return priceParse({ ...parse, lines, followUp }, { userPrice, statedLine: wasUser && !userPrice });
}

/**
 * The slider. Sets the chance of `on` (default: parse.chanceOn) on the first two-way line that has
 * that side; the other side gets the complement. chanceSource becomes "user_set". A parlay's
 * combined chance cannot be set directly: set a leg.
 */
export function setUserChance(parse: VoiceBetParse, chance: number, on: string | null = parse.chanceOn): VoiceBetParse {
  if (parse.behavior === "refuse" || !on || on === "parlay") return parse;
  let target = on;
  // chanceOn may be the record holder's name while the line side is their team label.
  if (!parse.lines.some((l) => l.sides.some((s) => same(s.label, on)))) {
    const hit = parse.lines.flatMap((l) => (l.sides.length === 2 ? l.sides : [])).find((s) => labelIsPerson(s.label, on, parse.sides));
    if (!hit) return parse;
    target = hit.label;
  }
  return priceParse(parse, { userPrice: { on: target, chance } });
}

/** Combined chance of the selected lines as a parlay (first side of each leg unless `picks` says otherwise). */
export function parlayOf(parse: Pick<VoiceBetParse, "lines">, selected: number[], picks: Record<number, number> = {}): number | null {
  const legs = selected.map((i) => parse.lines[i]?.sides[picks[i] ?? 0]?.chance).filter((p): p is number => typeof p === "number");
  return legs.length >= 2 ? round6(parlayChance(legs)) : null;
}

/** Formatted American odds per side label ("+186"), for ChanceSliderProps.odds. First line a label appears on wins. */
export function oddsByLabel(parse: Pick<VoiceBetParse, "lines">): Record<string, string> {
  const out: Record<string, string> = {};
  for (const l of parse.lines) for (const s of l.sides) if (!(s.label in out)) out[s.label] = formatAmericanOdds(americanFromChance(s.chance));
  return out;
}

/** "Akhil (Barcelona)": a side label with its club, for titles and outcome labels. */
export function withClub(label: string, teams: VoiceTeamLabel[] | null | undefined): string {
  const t = teams?.find((x) => same(x.side, label));
  return t ? `${label} (${t.label})` : label;
}
