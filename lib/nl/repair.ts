/**
 * Deterministic post-pass over a parsed bet (model or math), run before anything is shown:
 *
 *  1. Participants: "me"/"I" -> the user, known names in their canonical case, junk entries
 *     ("Friends", "group: ...") dropped, the user dropped when the text never mentions them, and
 *     real pro teams used as the sides of a real game ("eagles +3.5 vs chiefs").
 *  2. Market kinds follow the outcome shape (Market.kind is what the app and the eval read):
 *     Over/Under -> total, Yes/No -> prop, all-participant outcomes -> moneyline (2) / winner (3+).
 *  3. Every line the user stated (lib/nl/lines.ts) is on the bet exactly: a total the model left
 *     without `line` or at another number is re-lined; a missing one is added at the user's number
 *     as the fair line. Spreads and handicaps ride on a two-way moneyline with `line` set and the
 *     signed number in both outcome labels ("Celtics -3.5" / "Lakers +3.5").
 *  4. A head-to-head prompt ("A vs B", "who finishes first", "4 of us") always has its winner
 *     market, even when the model only priced the stated total.
 *
 * Pure and framework-free. Never removes a market the user asked for; only adds, re-lines or
 * replaces a market that already carried the user's number.
 */
import { clampProb } from "../odds/american";
import { buildMarket, repriceTotal } from "../odds/models";
import type { Market, ParsedBet } from "../odds/types";
import { extractStatedLines, OTHER, type StatedSpread, type StatedTotal } from "./lines";
import { extract, statedTotal, WINNER_LABEL } from "./parse";
import { proTeamsIn, resolveTeam, teamsMatching, type ProTeam } from "./proteams";
import { assignTeams, clubMentions, fcEvent, FC_TEXT, isTeamName, proMentions, teamKeyOf, VIDEO_GAME_TEXT, YES_NO_ASK, type Mention } from "./videogame";

export type RepairCtx = { me?: string; friends?: string[]; vig?: number };

const numbersIn = (s: string) => [...s.matchAll(/[-+]?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
const nameKey = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[’']s\b/g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[-+]?\d+(?:\.\d+)?/g, " ")
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
const sameName = (a: string, b: string) => {
  const x = nameKey(a),
    y = nameKey(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const tx = x.split(" "),
    ty = y.split(" ");
  return tx.every((t) => ty.includes(t)) || ty.every((t) => tx.includes(t));
};
const fmtSigned = (n: number) => (n > 0 ? `+${n}` : `${n}`);
const cap = (s: string) => (s && /^[a-z]/.test(s) ? s[0].toUpperCase() + s.slice(1) : s);

export const isOverUnder = (m: Pick<Market, "outcomes">) =>
  m.outcomes.length === 2 && m.outcomes.some((o) => /^over\b/i.test(o.label.trim())) && m.outcomes.some((o) => /^under\b/i.test(o.label.trim()));
export const isYesNo = (m: Pick<Market, "outcomes">) =>
  m.outcomes.length === 2 && m.outcomes.some((o) => /^yes\b/i.test(o.label.trim())) && m.outcomes.some((o) => /^no\b/i.test(o.label.trim()));

const JUNK = /^(friends?|the friends|group|the group|everyone|everybody|all|the field|field|others?|crew|squad|the boys|opponents?|n\/a|na|none|unknown|tbd|someone|somebody|user|the user|bettor|you|him|her|them)$/i;
/** The speaker is in the text: I/me/we, or a clause that opens with "vs X" ("..., vs TJ"). */
const SPEAKER = /\b(i|me|my|myself|mine|i'm|im|i'll|ill|i've|ive|i'd|we|us|our|ours)\b|(?:^|[,;.!?]\s*)(?:vs\.?|versus|against)\s/i;
const VIDEO_GAME = VIDEO_GAME_TEXT;
const H2H_SIGNAL =
  /\b(vs\.?|v\.?|versus|against|race|who|whoever|first to|first one|beat|beats|better than|faster than|winner|wins?|loser|loses|me or|or me|1v1|1 ?on ?1|head to head|h2h|showdown|duel)\b|\b\d+\s*(players|of us|people|ppl|way)\b/i;
/** "me n tj", "tj and me": two people named together in a game or sport. */
const PAIR_WITH_ME = /\b(me|i)\s+(n|and|&)\s+[\p{L}]|\b[\p{L}][\p{L}\p{N}'.-]*\s+(n|and|&)\s+me\b/iu;
const H2H_PROP = /\b(first|wins?|beats?|faster|more|most|before|outlasts?|longer)\b/i;

const SIGNED_TAIL = /\s*\(?([-+\u2212\u2013])\s?(\d+(?:\.\d+)?)\)?\s*$/;
/** The signed number a side label ends with ("TJ -2" -> -2, "Akhil (+2)" -> 2), else null. */
export function signedTail(label: string): number | null {
  const m = SIGNED_TAIL.exec(label);
  return m ? (m[1] === "+" ? 1 : -1) * Number(m[2]) : null;
}

/**
 * Spread sign convention: the side GIVING points is negative ("TJ -2, Akhil +2": TJ gives 2), the
 * market's `line` is the first outcome's signed number, and the two labels carry opposite signs.
 * Aligns a two-way head-to-head market from the model onto that: the first label's own sign wins
 * over a contradicting `line`; a second label that repeats (or lacks) the sign gets the opposite
 * one. With no signed label the market is a plain head-to-head and `line` is dropped.
 */
export function alignSpread<O extends { label: string }>(line: number | null, outcomes: O[]): { line: number | null; outcomes: O[] } {
  if (outcomes.length !== 2) return { line, outcomes };
  const a = signedTail(outcomes[0].label);
  const b = signedTail(outcomes[1].label);
  // No signed label: a bare `line` on a head-to-head is a stray number, not a spread (stated
  // spreads are put back by repairBet from the user's own text).
  if (a == null && b == null) return { line: null, outcomes };
  const signed = a ?? -b!;
  if (signed === 0 || !Number.isFinite(signed)) return { line: null, outcomes };
  const name = (l: string) => l.replace(SIGNED_TAIL, "").trim();
  return {
    line: signed,
    outcomes: [
      { ...outcomes[0], label: `${name(outcomes[0].label)} ${fmtSigned(signed)}` },
      { ...outcomes[1], label: `${name(outcomes[1].label)} ${fmtSigned(-signed)}` },
    ],
  };
}

/** Canonical participant list: the user for me/I, known names in their own case, no junk, no dupes. */
export function cleanParticipants(list: string[], text: string, ctx: RepairCtx, markets: Market[] = []): string[] {
  const known = [ctx.me, ...(ctx.friends ?? [])].filter((n): n is string => !!n);
  const out: string[] = [];
  for (const raw of list) {
    let p = raw.replace(/\s+/g, " ").trim();
    if (!p || p.length > 40 || /[:;]|,/.test(p) || /^group\b/i.test(p) || JUNK.test(p)) continue;
    if (/^(me|i|myself|i'm|im)$/i.test(p)) {
      if (!ctx.me) continue;
      p = ctx.me;
    }
    p = known.find((k) => k.toLowerCase() === p.toLowerCase()) ?? p;
    // "chiefs" -> "Chiefs": a real team in its own name.
    const team = /^[a-z]/.test(p) ? teamsMatching(p).filter((t) => t.nickname.toLowerCase() === p.toLowerCase())[0] : undefined;
    if (team) p = team.nickname;
    if (!out.some((o) => o.toLowerCase() === p.toLowerCase())) out.push(p);
  }
  // A solo claim about the speaker ("I always forget"): the user is the one side.
  if (!out.length && ctx.me && SPEAKER.test(text)) out.push(ctx.me);
  // The speaker is only a side when the text says so (I/me/we) or names them.
  if (ctx.me && out.length >= 2 && out.includes(ctx.me)) {
    const named = new RegExp(`\\b${ctx.me.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text);
    const usedInMarkets = markets.some((m) => m.outcomes.some((o) => sameName(o.label, ctx.me!)));
    if (!named && !SPEAKER.test(text) && !usedInMarkets) out.splice(out.indexOf(ctx.me), 1);
  }
  return out;
}

/** Market kind from what the outcomes say, not from what the model called it. */
export function normalizeKind(m: Market, participants: string[]): Market {
  if (isOverUnder(m)) {
    const outcomes = /^over/i.test(m.outcomes[0].label.trim()) ? m.outcomes : [m.outcomes[1], m.outcomes[0]];
    const line = m.line ?? [...outcomes.flatMap((o) => numbersIn(o.label)), ...numbersIn(m.label)].map(Math.abs).find((n) => n > 0);
    return { ...m, kind: "total", outcomes, ...(line != null ? { line } : {}) };
  }
  if (isYesNo(m)) {
    const outcomes = /^yes/i.test(m.outcomes[0].label.trim()) ? m.outcomes : [m.outcomes[1], m.outcomes[0]];
    return { ...m, kind: "prop", outcomes };
  }
  const allNames = m.outcomes.length >= 2 && m.outcomes.every((o) => participants.some((p) => sameName(o.label, p)));
  if (allNames && (m.kind === "prop" || m.kind === "custom" || m.kind === "winner" || m.kind === "moneyline")) {
    return { ...m, kind: m.outcomes.length === 2 ? "moneyline" : "winner" };
  }
  return m;
}

const isHeadToHead = (m: Market) => (m.kind === "moneyline" || m.kind === "winner") && m.outcomes.length >= 2 && !isYesNo(m) && !isOverUnder(m);

function relineTotal(m: Market, s: StatedTotal, vig: number): Market {
  if (m.dist && m.dist.length > s.line) return { ...repriceTotal(m, s.line, vig), oddsSource: m.oddsSource };
  const keepProbs = m.line == null || m.line === s.line || m.line === s.stated;
  const relabel = (label: string, side: "Over" | "Under") => {
    const rest = label.replace(/^(over|under)\s*[-+]?\d*(?:\.\d+)?/i, "").trim();
    return `${side} ${s.line}${rest ? ` ${rest}` : ""}`;
  };
  const probs = keepProbs ? m.outcomes.map((o) => o.prob) : [0.5, 0.5];
  const label = numbersIn(m.label).length ? m.label.replace(/\d+(?:\.\d+)?/, String(s.line)) : `${m.label} ${s.line}`.trim();
  return {
    ...buildMarket(
      m.key,
      "total",
      label,
      m.outcomes.map((o, i) => ({ key: o.key, label: relabel(o.label, i === 0 ? "Over" : "Under"), prob: probs[i] })),
      vig,
      { line: s.line, ...(m.unit || s.unit ? { unit: m.unit || s.unit } : {}) },
    ),
    oddsSource: m.oddsSource,
  };
}

function uniqueKey(markets: Market[], want: string): string {
  if (!markets.some((m) => m.key === want)) return want;
  for (let i = 2; ; i++) if (!markets.some((m) => m.key === `${want}${i}`)) return `${want}${i}`;
}

/** Probability that side A wins a two-way head-to-head, from text hints ("I am better", "AJ is way faster"). */
function hintedProb(a: string, b: string, text: string, ctx: RepairCtx): number {
  const fav = extract(text, ctx).favorite;
  if (!fav) return 0.5;
  const edge = fav.strength === 2 ? 0.7 : 0.6;
  return sameName(fav.name, a) ? edge : sameName(fav.name, b) ? 1 - edge : 0.5;
}

function resolveSubject(s: StatedSpread, participants: string[], text: string, ctx: RepairCtx): { subject: string; other: string } {
  const teams = proTeamsIn(text);
  let subject: string | null = null;
  if (s.subject === OTHER) subject = participants.find((p) => p !== ctx.me) ?? null;
  else {
    subject = participants.find((p) => sameName(p, s.subject)) ?? null;
    if (!subject) {
      const team = resolveTeam(s.subject, teams);
      if (team) subject = participants.find((p) => sameName(p, team.nickname)) ?? team.nickname;
    }
    subject ??= cap(s.subject);
  }
  if (!subject) subject = participants[0] ?? "Favorite";
  let other = participants.find((p) => !sameName(p, subject!)) ?? null;
  if (!other) {
    const t = teams.find((x) => !sameName(x.nickname, subject!));
    other = t?.nickname ?? (s.subject === OTHER ? "Opponent" : ctx.me && !sameName(ctx.me, subject) ? ctx.me : "Opponent");
  }
  return { subject, other };
}

const DRAW = /^(draw|a draw|the draw|tie|a tie|no winner|nobody|no goals?|no goal scored|neither|nobody scores|none)$/i;

/**
 * Video games: a head-to-head whose sides are the clubs or teams ("Barcelona" / "Real Madrid",
 * "Celtics" / "Lakers", "Man United -1.5") is really the two people. Each team goes to the person
 * the text gives it ("I got barca he got madrid", "me (Spurs) vs AJ (Gunners)", "I have Boston"),
 * else to the people in the order both are listed; the team stays as a label ("Akhil (BAR)") and a
 * signed handicap tail is kept. A "Draw" outcome on a two-person match is dropped (a draw pushes)
 * and the rest renormalised, so the people's market is a two-way moneyline (eval-012/013/063-066).
 */
export function teamsToPeople(m: Market, people: string[], text: string, ctx: RepairCtx, vig: number): Market {
  if (people.length !== 2 || isYesNo(m) || isOverUnder(m) || !(m.kind === "moneyline" || m.kind === "winner")) return m;
  const rest = m.outcomes.filter((o) => !DRAW.test(o.label.trim()));
  const isPerson = (l: string) => people.some((p) => sameName(l, p));
  // A field that mixes clubs and people ("Barca / Madrid / TJ", eval-012's math output): the two people.
  if (rest.length >= 3 && rest.some((o) => !isPerson(o.label) && teamKeyOf(o.label, text) != null)) {
    const [a, b] = people.map((p) => rest.find((o) => sameName(o.label, p)));
    const pA = a && b ? a.prob / (a.prob + b.prob || 1) : hintedProb(people[0], people[1], text, ctx);
    return {
      ...buildMarket(m.key, "moneyline", m.label, [
        { key: "a", label: people[0], prob: clampProb(pA) },
        { key: "b", label: people[1], prob: 1 - clampProb(pA) },
      ], vig),
      oddsSource: m.oddsSource,
    };
  }
  if (rest.length !== 2) return m;
  const tailOf = (l: string) => {
    const t = signedTail(l);
    return t == null ? "" : ` ${fmtSigned(t)}`;
  };
  let labels: string[];
  if (rest.every((o) => isPerson(o.label))) {
    if (rest.length === m.outcomes.length) return m;
    labels = rest.map((o) => o.label);
  } else {
    const keys = rest.map((o) => teamKeyOf(o.label, text));
    if (keys.some((k) => !k) || keys[0] === keys[1]) return m;
    const mentions: Mention[] = [...clubMentions(text), ...proMentions(text)].filter((x) => keys.includes(x.key));
    const owner = assignTeams(text, mentions, people, { me: ctx.me, resolve: (w) => people.find((p) => sameName(p, w)) ?? null });
    const who = keys.map((k, i) => owner.get(k!) ?? people[i]);
    if (who[0] === who[1]) return m;
    const short = (k: string, label: string) => mentions.find((x) => x.key === k)?.label ?? label.replace(SIGNED_TAIL, "").trim();
    labels = rest.map((o, i) => `${who[i]} (${short(keys[i]!, o.label)})${tailOf(o.label)}`);
  }
  const sum = rest.reduce((a, o) => a + o.prob, 0) || 1;
  return {
    ...buildMarket(
      m.key,
      "moneyline",
      m.label,
      rest.map((o, i) => ({ key: m.outcomes.length === 2 ? o.key : i === 0 ? "a" : "b", label: labels[i], prob: clampProb(o.prob / sum) })),
      vig,
      { ...(m.line != null ? { line: m.line } : {}), ...(m.unit ? { unit: m.unit } : {}) },
    ),
    oddsSource: m.oddsSource,
  };
}

/** Stock soccer extras a model adds unasked: [what the market says, what the text must say to want it]. */
const FC_EXTRAS: [RegExp, RegExp][] = [
  [/\b(both teams|btts)\b/i, /\b(both teams|btts)\b/i],
  [/\bclean sheet/i, /\bclean sheet/i],
  [/\bwins? by \d|\bby \d+\+|\bmargin\b/i, /\bby \d|\bmargin\b/i],
  [/\bdraw\b/i, /\bdraws?\b|\btie\b/i],
  [/\bcorners?\b/i, /\bcorners?\b/i],
  [/\b(yellow|red) cards?\b|\bcards?\b|\bbooking/i, /\bcards?\b|\bbooked\b|\bsent off\b/i],
  [/\bpossession\b/i, /\bpossession\b/i],
  [/\bshots?\b/i, /\bshots?\b/i],
];
const TOTAL_ASK = /\b(o\s*\/\s*u|ou|over|under|total|how many)\b/i;

/**
 * Video games: only the markets the text asks for. A model's stock soccer extras (both teams to
 * score, alt totals, "wins by 2+", clean sheet) go unless the text asks for them; a stated yes/no
 * leads; a coin-flip on a rare FC event (red card, penalty) takes the event's base rate.
 */
function videoGameAsks(markets: Market[], text: string, stated: number[], vig: number): Market[] {
  const askedTotal = stated.length > 0 || TOTAL_ASK.test(text);
  const unasked = (m: Market) => {
    if (m.kind === "total") return !askedTotal || (stated.length > 0 && !stated.includes(m.line ?? NaN));
    if (m.kind === "prop" || isYesNo(m)) return FC_EXTRAS.some(([says, wants]) => says.test(m.label) && !wants.test(text));
    return false;
  };
  let out = markets.filter((m) => !unasked(m));
  if (!out.length) out = markets;
  if (FC_TEXT.test(text)) {
    out = out.map((m) => {
      const ev = isYesNo(m) ? fcEvent(m.label) ?? (fcEvent(text) && !/\b(score|goal|win)/i.test(m.label) ? fcEvent(text) : null) : null;
      const yes = ev ? m.outcomes.find((o) => /^yes/i.test(o.label))! : null;
      if (!ev || !yes || Math.abs(yes.prob - 0.5) > 0.1) return m;
      return { ...buildMarket(m.key, m.kind, m.label, m.outcomes.map((o) => ({ key: o.key, label: o.label, prob: /^yes/i.test(o.label) ? ev.p : 1 - ev.p })), vig), oddsSource: m.oddsSource };
    });
  }
  if (YES_NO_ASK.test(text)) {
    const i = out.findIndex((m) => isYesNo(m));
    if (i > 0) out = [out[i], ...out.slice(0, i), ...out.slice(i + 1)];
  }
  return out;
}

export function repairBet(bet: ParsedBet, raw: string, ctx: RepairCtx = {}): ParsedBet {
  const text = raw.replace(/\s+/g, " ").trim();
  const vig = ctx.vig ?? 0;
  const stated = extractStatedLines(text, ctx);
  const totals = stated.filter((s): s is StatedTotal => s.type === "total");
  const spreads = stated.filter((s): s is StatedSpread => s.type === "spread");
  const videoGame = bet.category === "video_games" || VIDEO_GAME.test(text);

  // ---- 1. participants ----
  let participants = cleanParticipants(bet.participants, text, ctx, bet.markets);
  const teams = proTeamsIn(text);
  // Real pro teams go by the nickname the text uses ("Boston Celtics" -> "Celtics"; eval-009).
  const teamName = (s: string) => (videoGame ? s : canonTeams(s, teams));
  participants = [...new Set(participants.map(teamName))];
  if (!videoGame && teams.length >= 2 && (/\b(vs\.?|v\.?|versus|against|at|@)\b/i.test(text) || spreads.length)) {
    const names = teams.slice(0, 2).map((t) => t.nickname);
    if (!names.every((n) => participants.some((p) => sameName(p, n)))) participants = names;
  }

  // ---- 1b. video games: the people are the sides, never the clubs/teams (eval-012/018/063-066) ----
  if (videoGame) {
    const known = new Set([ctx.me, ...(ctx.friends ?? [])].filter(Boolean).map((k) => k!.toLowerCase()));
    const team = (p: string) => !known.has(p.toLowerCase()) && (isTeamName(p, text) || teamKeyOf(p, text) != null);
    const people = extract(text, ctx).participants.filter((p) => !team(p));
    const kept = participants.filter((p) => !team(p));
    participants = people.length >= 2 && kept.length < 2 ? [...people, ...kept.filter((p) => !people.some((q) => sameName(p, q)))] : kept;
  }

  // ---- 2. kinds by outcome shape ("Me" outcome -> the user's name first) ----
  const meLabel = (l: string) => (ctx.me && /^(me|i|myself)$/i.test(l.trim()) ? ctx.me : teamName(l));
  let markets = bet.markets.map((m) => normalizeKind({ ...m, label: teamName(m.label), outcomes: m.outcomes.map((o) => ({ ...o, label: meLabel(o.label) })) }, participants));
  if (videoGame && participants.length === 2) {
    markets = markets.map((m) => teamsToPeople(m, participants, text, ctx, vig));
    // Anything still sided by a club ("Celtics vs the field") cannot settle between the people.
    const clubSided = (m: Market) => !isYesNo(m) && !isOverUnder(m) && m.outcomes.some((o) => !participants.some((p) => sameName(o.label, p)) && teamKeyOf(o.label, text) != null);
    if (markets.some((m) => !clubSided(m))) markets = markets.filter((m) => !clubSided(m));
  }

  // ---- 2b. "I take the Celtics ... me vs Jordan" (eval-040): the side is the team, not the friends ----
  const backed = backedTeam(text, teams, videoGame);
  if (backed) {
    const isTeam = (l: string) => sameName(l, backed.nickname);
    const aboutPeople = (m: Market) => isHeadToHead(m) && m.outcomes.length === 2 && m.line == null && !m.outcomes.some((o) => isTeam(o.label));
    const src = markets.find(aboutPeople)?.oddsSource ?? "math";
    markets = markets.filter((m) => !aboutPeople(m));
    if (!markets.some((m) => isHeadToHead(m) && m.outcomes.some((o) => isTeam(o.label)))) {
      markets.unshift({
        ...buildMarket(uniqueKey(markets, "ml"), "moneyline", "Moneyline", [
          { key: "a", label: backed.nickname, prob: 0.5 },
          { key: "b", label: "Opponent", prob: 0.5 },
        ], vig),
        oddsSource: src,
      });
    }
    participants = [backed.nickname];
  }

  // ---- 3a. stated totals ----
  for (const s of totals) {
    const ts = markets.filter((m) => m.kind === "total");
    if (ts.some((m) => m.line === s.line)) continue;
    const target =
      ts.find((m) => m.line == null) ??
      ts.find((m) => m.line === s.stated) ??
      ts.find((m) => [m.label, ...m.outcomes.map((o) => o.label)].some((l) => numbersIn(l).some((n) => Math.abs(n) === s.stated || Math.abs(n) === s.line))) ??
      (totals.length === 1 && ts.length === 1 ? ts[0] : undefined);
    if (target) {
      markets = markets.map((m) => (m === target ? relineTotal(m, s, vig) : m));
    } else {
      const added: Market = { ...statedTotal(uniqueKey(markets, "total_user"), { line: s.line, unit: s.unit, of: null }, vig), oddsSource: "math" };
      markets.push(added);
    }
  }

  // ---- 3b. stated spreads / handicaps ----
  for (const s of spreads) {
    const { subject, other } = resolveSubject(s, participants, text, ctx);
    const abs = Math.abs(s.line);
    const carrier = markets.find(
      (m) => m.kind !== "total" && [m.label, ...m.outcomes.map((o) => o.label)].some((l) => numbersIn(l).some((n) => Math.abs(n) === abs)),
    );
    let p = 0.5;
    if (carrier) {
      if (isYesNo(carrier)) {
        const yes = carrier.outcomes.find((o) => /^yes/i.test(o.label))!.prob;
        p = sameName(carrier.label, other) && !sameName(carrier.label, subject) ? 1 - yes : yes;
      } else if (carrier.outcomes.length === 2) {
        const i = carrier.outcomes.findIndex((o) => sameName(o.label, subject));
        const j = carrier.outcomes.findIndex((o) => sameName(o.label, other));
        if (i >= 0) p = carrier.outcomes[i].prob;
        else if (j >= 0) p = 1 - carrier.outcomes[j].prob;
      }
    }
    // A user-quoted spread is a proposal near the fair number: never price it as a lock.
    p = Math.min(0.65, Math.max(0.35, clampProb(p)));
    const pro = teams.some((t) => sameName(t.nickname, subject) || sameName(t.nickname, other));
    const spread: Market = {
      ...buildMarket(
        "spread",
        "moneyline",
        pro ? "Spread" : "Handicap",
        [
          { key: "a", label: `${subject} ${fmtSigned(s.line)}`, prob: p },
          { key: "b", label: `${other} ${fmtSigned(-s.line)}`, prob: 1 - p },
        ],
        vig,
        { line: s.line, unit: "points" },
      ),
      oddsSource: carrier?.oddsSource ?? "math",
    };
    markets = markets.filter((m) => m !== carrier);
    spread.key = uniqueKey(markets, "spread");
    const mlAt = markets.findIndex((m) => isHeadToHead(m) && m.line == null);
    markets.splice(mlAt >= 0 ? mlAt + 1 : 0, 0, spread);
    for (const n of [subject, other]) if (n !== "Opponent" && !participants.some((x) => sameName(x, n))) participants.push(n);
  }

  // ---- 3c. a coin-flip moneyline next to a stated pro spread follows the spread (eval-009) ----
  markets = moneylineFromSpread(markets, teams, vig);

  // ---- 4. the head-to-head market ----
  const hasSpread = markets.some((m) => m.key.startsWith("spread"));
  const sides = participants.filter((p) => !JUNK.test(p));
  const competitive = ["sports", "video_games", "board_games", "fitness"].includes(bet.category) || videoGame;
  const h2h = H2H_SIGNAL.test(text) || (competitive && PAIR_WITH_ME.test(text));
  if (!hasSpread && sides.length >= 2 && h2h && !markets.some(isHeadToHead)) {
    const label = WINNER_LABEL[bet.category as keyof typeof WINNER_LABEL] ?? "Winner";
    if (sides.length === 2) {
      const [a, b] = sides;
      const disguised = markets.findIndex(
        (m) => isYesNo(m) && H2H_PROP.test(m.label) && (sameName(m.label, a) !== sameName(m.label, b) || [a, b].filter((n) => nameKey(m.label).split(" ").includes(nameKey(n))).length === 1),
      );
      let pA = hintedProb(a, b, text, ctx);
      let src: Market["oddsSource"] = "math";
      if (disguised >= 0) {
        const m = markets[disguised];
        const yes = m.outcomes.find((o) => /^yes/i.test(o.label))!.prob;
        const aNamed = nameKey(m.label).split(" ").includes(nameKey(a)) || sameName(m.label, a);
        pA = aNamed ? yes : 1 - yes;
        src = m.oddsSource;
        markets.splice(disguised, 1);
      }
      markets.unshift({
        ...buildMarket(
          uniqueKey(markets, "ml"),
          "moneyline",
          label,
          [
            { key: "a", label: a, prob: clampProb(pA) },
            { key: "b", label: b, prob: 1 - clampProb(pA) },
          ],
          vig,
        ),
        oddsSource: src,
      });
    } else {
      const field = sides.slice(0, 8);
      markets.unshift({
        ...buildMarket(
          uniqueKey(markets, "winner"),
          "winner",
          label,
          field.map((p, i) => ({ key: `p${i}`, label: p, prob: 1 })),
          vig,
        ),
        oddsSource: "math",
      });
    }
  }

  if (videoGame) markets = videoGameAsks(markets, text, totals.map((t) => t.line), vig);

  // ---- keys stay unique, at most 5 markets ----
  const seen = new Set<string>();
  markets = markets.slice(0, 5).map((m) => {
    if (!seen.has(m.key)) {
      seen.add(m.key);
      return m;
    }
    let k = 2;
    while (seen.has(`${m.key}${k}`)) k++;
    seen.add(`${m.key}${k}`);
    return { ...m, key: `${m.key}${k}` };
  });

  const title = cleanTitle(bet.title);
  const input = bet.input.template === "ANY" ? { ...bet.input, participants } : bet.input;
  return { ...bet, title, participants, markets, input };
}

/** "Boston Celtics" -> "Celtics" for the pro teams the text names (whole words, any case). */
export function canonTeams(s: string, teams: ProTeam[]): string {
  let out = s;
  for (const t of teams) {
    const full = `${t.city} ${t.nickname}`.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${full}(?![\\p{L}\\p{N}])`, "giu"), t.nickname);
  }
  return out;
}

/**
 * "I take the Celtics", "I got Boston", "I like the Eagles": the one pro team the user backs, when
 * the text names exactly one (with two named teams it's a matchup and the spread logic applies).
 */
export function backedTeam(text: string, teams: ProTeam[], videoGame: boolean): ProTeam | null {
  if (videoGame || teams.length !== 1) return null;
  const m = /\b(?:i|we)(?:'ll| will|'m| am)?\s+(?:take|taking|took|got|have|like|want|pick|picking|ride|riding|back|backing|on)\s+(?:the\s+)?([\p{L}][\p{L}\p{N}'.-]*)/iu.exec(text);
  if (!m) return null;
  const t = resolveTeam(m[1], teams);
  return t && t === teams[0] ? t : null;
}

/** Standard normal CDF (Abramowitz-Stegun 26.2.17, |error| < 7.5e-8). */
function normCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

/** Final-margin standard deviation by league (points), for spread -> win probability. */
const MARGIN_SD: Partial<Record<ProTeam["league"], number>> = { nba: 12, nfl: 13.5 };

/**
 * A pro game's moneyline left at a coin flip next to a stated spread contradicts it: the side giving
 * points is the favorite. Price the moneyline from the spread (P(win) = Phi(|spread| / sd)), so
 * "boston -3.5" reads Celtics ~62%, not 50%. Only NBA and NFL, only an uninformed (50/50) moneyline.
 */
export function moneylineFromSpread(markets: Market[], teams: ProTeam[], vig: number): Market[] {
  const spread = markets.find((m) => m.key.startsWith("spread") && m.line != null && m.outcomes.length === 2);
  if (!spread) return markets;
  const fav = spread.outcomes.find((o) => (signedTail(o.label) ?? 0) < 0);
  const dog = spread.outcomes.find((o) => o !== fav);
  if (!fav || !dog) return markets;
  const name = (l: string) => l.replace(SIGNED_TAIL, "").trim();
  const team = teams.find((t) => sameName(t.nickname, name(fav.label)) || sameName(t.nickname, name(dog.label)));
  const sd = team ? MARGIN_SD[team.league] : undefined;
  if (!sd) return markets;
  const pFav = Math.min(0.9, normCdf(Math.abs(signedTail(fav.label)!) / sd));
  return markets.map((m) => {
    if (m === spread || !isHeadToHead(m) || m.outcomes.length !== 2 || m.line != null || Math.abs(m.outcomes[0].prob - 0.5) > 0.02) return m;
    const i = m.outcomes.findIndex((o) => sameName(o.label, name(fav.label)));
    const j = m.outcomes.findIndex((o) => sameName(o.label, name(dog.label)));
    if (i < 0 || j < 0 || i === j) return m;
    const probs = m.outcomes.map((_, k) => (k === i ? pFav : 1 - pFav));
    return { ...buildMarket(m.key, m.kind, m.label, m.outcomes.map((o, k) => ({ key: o.key, label: o.label, prob: probs[k] })), vig, m.unit ? { unit: m.unit } : {}), oddsSource: m.oddsSource };
  });
}

/** Share-surface title: <= 80 chars, no emoji. */
export function cleanTitle(t: string): string {
  const s = t
    .replace(/\p{Extended_Pictographic}/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s.length <= 80) return s || "Custom bet";
  const cut = s.slice(0, 79);
  return `${cut.slice(0, cut.lastIndexOf(" ") > 50 ? cut.lastIndexOf(" ") : 79).trimEnd()}…`;
}
