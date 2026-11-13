/**
 * Rule-based extractor for lines the user typed: totals ("O/U 3.5 goals", "ou 4.5 min", "over
 * 220.5"), signed spreads ("boston -3.5", "eagles +3.5") and point handicaps ("I should get 2
 * points", "I'll give him 3", "spot me 2 goals"). Pure and framework-free.
 *
 * A stated line is the user's number and is frozen: lib/nl/repair.ts forces it onto the bet after
 * the model (or the math engine) has priced it. Totals typed as a whole number are hooked to .5
 * (no pushes, same as the rules parser); spreads and handicaps keep the exact signed number.
 */

export type StatedTotal = {
  type: "total";
  /** The posted line: the stated number, hooked to .5 when the user typed a whole number. */
  line: number;
  /** The number exactly as typed. */
  stated: number;
  /** Unit noun when given ("goals", "minutes"), else "". */
  unit: string;
  index: number;
};

export type StatedSpread = {
  type: "spread";
  /** Who the line is quoted for: a name/team as typed, the user's name for I/me, or OTHER for him/her/them. */
  subject: string;
  /** Signed from the subject's side: -3.5 = subject gives 3.5, +2 = subject gets 2. */
  line: number;
  index: number;
};

export type StatedLine = StatedTotal | StatedSpread;

/** Subject placeholder for "him"/"her"/"them": the other side of a two-way bet. */
export const OTHER = "\u0000other";

export type LinesCtx = { me?: string };

// Up to 6 digits: "O/U 11500 steps" and "O/U 18500 combined" are lines too (4 digits cut them to 1150).
const NUM = String.raw`(\d{1,6}(?:\.\d+)?)`;
const POINT_UNITS = String.raw`(?:points?|pts?|goals?|runs?|strokes?|buckets?|baskets?|kills?|kos?|games?|frames?|holes?|shots?)`;

/** Words that never name a side or a unit. */
const STOP = new Set(
  (
    "a an the and or but so to of on in at for with by from vs v versus against me i im i'm my we us our you your he him his she her they them their it its this that " +
    "is are was were be been am do does did will would should could can got get gets getting take takes taking have has had give gives giving lay lays laying " +
    "like want bet bets betting pick picks hammer smash hit on over under total ou o/u line lines spread odds combined each per tonight today tomorrow tn " +
    "sunday monday tuesday wednesday thursday friday saturday weekend night game games match plus minus with just also too then"
  ).split(" "),
);

const UNIT_ALIASES: Record<string, string> = {
  min: "minutes",
  mins: "minutes",
  minute: "minutes",
  minutes: "minutes",
  m: "minutes",
  sec: "seconds",
  secs: "seconds",
  second: "seconds",
  seconds: "seconds",
  s: "seconds",
  hr: "hours",
  hrs: "hours",
  hour: "hours",
  hours: "hours",
  pt: "points",
  pts: "points",
  point: "points",
  goal: "goals",
  make: "makes",
  run: "runs",
};

function unitAfter(rest: string): string {
  const m = /^\s*(?:total\s+|combined\s+)?([a-z][a-z0-9']*|\d+s)\b/i.exec(rest);
  if (!m) return "";
  const w = m[1].toLowerCase();
  if (STOP.has(w) || w === "out" || w === "and") return "";
  return UNIT_ALIASES[w] ?? w;
}

const pronounSubject = (w: string, ctx: LinesCtx): string | null => {
  const l = w.toLowerCase();
  if (/^(i|me|myself|i'm|im|we|us|mine)$/.test(l)) return ctx.me ?? "Me";
  if (/^(he|him|she|her|they|them|you|ya|u)$/.test(l)) return OTHER;
  return null;
};

/** The side a signed number is quoted for: the last real word(s) before it ("I got boston -3.5" -> boston). */
function subjectBefore(before: string, ctx: LinesCtx): string | null {
  const words = before
    .replace(/[^\p{L}\p{N}'\s.-]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  // A sign straight after an over/under keyword is not a spread.
  const last = words[words.length - 1]?.toLowerCase();
  if (last && /^(o\/u|ou|over|under|total|line|o|u)$/.test(last)) return null;
  for (let i = words.length - 1, seen = 0; i >= 0 && seen < 3; i--, seen++) {
    const w = words[i].replace(/^[.'-]+|[.'-]+$/g, "");
    if (!w || /^\d/.test(w)) return null;
    const p = pronounSubject(w, ctx);
    if (p && seen === 0) return p;
    if (STOP.has(w.toLowerCase())) continue;
    return p ?? w;
  }
  return null;
}

function subjectAfter(after: string, ctx: LinesCtx): string | null {
  const m = /^\s*(?:on\s+|for\s+)?(?:the\s+)?([\p{L}][\p{L}\p{N}'.-]*)/u.exec(after);
  if (!m) return null;
  const p = pronounSubject(m[1], ctx);
  if (p) return p;
  return STOP.has(m[1].toLowerCase()) ? null : m[1];
}

function resolveWho(w: string, ctx: LinesCtx): string {
  return pronounSubject(w, ctx) ?? w;
}

export function normalizeLineText(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[\u2212\u2013\u2014](?=\s?\d)/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** Every line the user stated, in text order. Deduped: one entry per (type, line, subject). */
export function extractStatedLines(raw: string, ctx: LinesCtx = {}): StatedLine[] {
  const text = normalizeLineText(raw);
  const out: StatedLine[] = [];
  const taken: [number, number][] = []; // spans already claimed, so one number is read once
  const claim = (a: number, b: number) => {
    if (taken.some(([x, y]) => a < y && b > x)) return false;
    taken.push([a, b]);
    return true;
  };
  const addTotal = (stated: number, unit: string, index: number) => {
    if (!Number.isFinite(stated) || stated <= 0) return;
    const line = Number.isInteger(stated) ? stated + 0.5 : stated;
    if (!out.some((l) => l.type === "total" && l.line === line)) out.push({ type: "total", line, stated, unit, index });
  };
  const addSpread = (subject: string | null, line: number, index: number) => {
    if (!subject || !Number.isFinite(line) || line === 0 || Math.abs(line) > 100) return;
    if (!out.some((l) => l.type === "spread" && Math.abs(l.line) === Math.abs(line))) out.push({ type: "spread", subject, line, index });
  };

  // ---- totals ----
  // "O/U 15.5", "o/u: 3.5", "over/under 4", "over-under 6.5", "ou 4.5 min"
  for (const m of text.matchAll(new RegExp(String.raw`(?:\bo\s*\/\s*u|\bo-u|\bover\s*[\/-]\s*under|\bover under|\bou)\s*:?\s*(?:of\s+|at\s+)?${NUM}`, "gi"))) {
    const i = m.index!;
    if (!claim(i, i + m[0].length)) continue;
    addTotal(Number(m[1]), unitAfter(text.slice(i + m[0].length)), i);
  }
  // "I like over 220.5", "take the under 45", "over 3.5 goals": a .5 number, or a whole number after a pick verb.
  for (const m of text.matchAll(new RegExp(String.raw`\b(over|under)\s+(?:on\s+)?${NUM}`, "gi"))) {
    const i = m.index!;
    const n = m[2];
    const before = text.slice(Math.max(0, i - 14), i).toLowerCase();
    const picked = /\b(take|taking|took|like|likes|liking|bet|betting|hammer|smash|hit|on|pick|picking|want|the|i'm|im|gimme|give me)\s*$/.test(before);
    if (!/\.\d/.test(n) && !picked) continue; // "done in under 10 minutes" is a time limit, not a total
    if (!claim(i, i + m[0].length)) continue;
    addTotal(Number(n), unitAfter(text.slice(i + m[0].length)), i);
  }
  // "total of 45.5", "line 4.5 minutes", "set the total at 220.5"
  for (const m of text.matchAll(new RegExp(String.raw`\b(?:total|line)\s*(?:of|at|is|=|:)?\s*${NUM}`, "gi"))) {
    const i = m.index!;
    if (!/\.\d/.test(m[1]) && !/\btotal\b/i.test(m[0])) continue;
    if (!claim(i, i + m[0].length)) continue;
    addTotal(Number(m[1]), unitAfter(text.slice(i + m[0].length)), i);
  }

  // ---- handicaps ("I should get 2 points", "give me 3", "I'll spot him 2 goals") ----
  // receiver gets +N: "<who> (should|will|...)? get(s) N <unit>"
  for (const m of text.matchAll(
    new RegExp(
      String.raw`\b([\p{L}][\p{L}\p{N}'.-]*)\s+(?:(?:should|will|would|gotta|can|could|needs? to|wants? to|has to|have to|'ll|ll)\s+)?(?:get|gets|getting|receive|receives|take|takes|start(?:s)? with)\s+(?:a\s+)?(?:\+\s?)?${NUM}(?:\s|-)?(?:${POINT_UNITS})(?:\s+(?:head\s*start|handicap|spot|lead|up))?(?!\s+(?:per|each|for every|a make|a bucket))`,
      "giu",
    ),
  )) {
    const i = m.index!;
    const who = m[1].toLowerCase();
    if (STOP.has(who) && !pronounSubject(who, ctx)) continue;
    if (!claim(i, i + m[0].length)) continue;
    addSpread(resolveWho(m[1], ctx), Number(m[2]), i);
  }
  // giver lays -N or receiver gets +N: "I'll give him 3 points", "spot me 2", "give TJ a 2 goal head start"
  for (const m of text.matchAll(
    new RegExp(
      String.raw`(?:\b([\p{L}][\p{L}\p{N}'.-]*)\s+(?:(?:will|would|should|can|could|'ll|ll|gonna|wanna)\s+)?)?\b(?:give|gives|giving|spot|spots|spotting|lay|lays|laying)\s+(?:([\p{L}][\p{L}\p{N}'.-]*)\s+)?(?:a\s+)?${NUM}(?:\s|-)?(?:${POINT_UNITS})?(?!\s*(?:per|each|for every))`,
      "giu",
    ),
  )) {
    const i = m.index!;
    const n = Number(m[3]);
    const recv = m[2] && !/^(a|the|up)$/i.test(m[2]) ? m[2] : null;
    const giver = m[1] && !STOP.has(m[1].toLowerCase()) ? m[1] : m[1] && pronounSubject(m[1], ctx) ? m[1] : null;
    // Need a unit or an explicit receiver; "give 3" alone is too vague.
    if (!recv && !new RegExp(POINT_UNITS, "i").test(m[0])) continue;
    if (!claim(i, i + m[0].length)) continue;
    if (recv) addSpread(resolveWho(recv, ctx), n, i);
    else if (giver) addSpread(resolveWho(giver, ctx), -n, i);
  }
  // "+2 handicap for me", "a 2-point head start for TJ"
  for (const m of text.matchAll(
    new RegExp(String.raw`\b(?:a\s+)?${NUM}(?:\s|-)?(?:${POINT_UNITS})?\s+(?:head\s*start|handicap|spot)\s+(?:for|to)\s+([\p{L}][\p{L}\p{N}'.-]*)`, "giu"),
  )) {
    const i = m.index!;
    if (!claim(i, i + m[0].length)) continue;
    addSpread(resolveWho(m[2], ctx), Number(m[1]), i);
  }

  // ---- signed spreads ("boston -3.5", "eagles +3.5 vs chiefs", "me +2") ----
  for (const m of text.matchAll(/(^|[\s,(:])([+-])\s?(\d{1,3}(?:\.\d+)?)(?![\d/:]|\.\d|\s*(?:%|x\b|min|mins|minutes?|secs?|seconds?|hrs?|hours?|am|pm|yards?|yds?|ft|feet|miles?|mi\b|km|lbs?|kg))/g)) {
    const i = m.index! + m[1].length;
    if (!claim(i, i + m[0].length - m[1].length)) continue;
    const sign = m[2] === "-" ? -1 : 1;
    const subject = subjectBefore(text.slice(0, i), ctx) ?? subjectAfter(text.slice(i + m[0].length - m[1].length), ctx);
    addSpread(subject, sign * Number(m[3]), i);
  }
  // "spread of 3.5 for boston" / "boston spread 3.5" is too ambiguous on its own sign; left to the model.

  return out.sort((a, b) => a.index - b.index);
}
