/**
 * "Bet on anything" fallback parser. Turns one line of text into participants, markets and odds
 * with plain rules + the math models. Runs with zero API keys and is what the AI path falls back
 * to. Pure and framework-free (safe on server or client).
 *
 *   "AJ vs Rishi, who eats a burrito faster"     -> 2-way moneyline (+ props)
 *   "Catan game night tonight, 4 players"        -> 4-way winner market
 *   "O/U 15.5 threes out of 30"                  -> total at the stated line
 *   "AJ 8/20 vs Rishi 12/20, 15 threes each"     -> binomial shooting model
 *   "Akhil won 7 of the last 10 vs TJ at FIFA"   -> Bayesian H2H model
 *   "AJ vs Rishi FC 26, Real Madrid vs Barcelona" -> Poisson soccer model
 */
import { type Category, CATEGORIES, detectCategory } from "../categories";
import { formatPct } from "../odds/american";
import { buildMarket, h2hOdds, pooledRate, resolveTeam, shootingOdds, shrinkRate, totalMarket } from "../odds/models";
import type { TeamRating } from "../odds/teams";
import type { BetInput, H2HInput, Market, ParsedBet, Research, ShootingInput, VideoGameInput } from "../odds/types";
import { extractStatedLines, type StatedTotal } from "./lines";
import { PRO_TEAM_LIST, type ProTeam } from "./proteams";
import {
  assignTeams,
  BTTS_ASK,
  clubAliases,
  clubEdgeLogit,
  clubMentions,
  clubsIn,
  FC_GOALS_PER_SIDE,
  FC_TEXT,
  fcEvent,
  FIRST_SCORE,
  isTeamName,
  peopleMatch,
  proMentions,
  skillLogit,
  squadEdgeLogit,
  squadRatings,
  VIDEO_GAME_TEXT,
  WINNER_ASK,
  winsByAsk,
  YES_NO_ASK,
} from "./videogame";

export type ParseCtx = { me?: string; friends?: string[]; vig?: number };

const STOP = new Set(
  "midnight noon morning afternoon evening later now who which what whoever the a an and or but game games night tonight today tomorrow can will would does do did is are was first most more less fewer faster slower rematch dare o/u ou over under total combined each per with in on at to for of by from it this that these those my our your their his her me i we us they them friend friends players people player team teams squad squads side sides club clubs boys lads match round set best bo vs versus v time back again him catan chess fifa fc mario kart burrito pizza".split(
    " ",
  ),
);

/** Verbs and fillers between a shooter and their numbers ("I usually go 8/20", "aj been 8/20"). */
const STAT_FILLER = new Set(
  "is am are was been be usually normally typically always often goes go went shoots shoot shot shooting hits hit made makes make at about around like roughly maybe prob probably like averages averaging avg hitting from like n and".split(" "),
);

const SIDE_NOUN = "(team|squad|side|crew|five|group)";
const TEAM_SIDE = String.raw`(?:(our|my|their|his|her)\s+${SIDE_NOUN}|([\p{L}][\p{L}\p{N}.-]*)['’]s(?:\s+${SIDE_NOUN})?)`;
/** "our team vs Akhil's", "my squad against TJ's team". At least one side is "<pronoun> <team noun>" or "<Name>'s". */
const TEAM_PAIR = new RegExp(String.raw`\b${TEAM_SIDE}\s+(?:vs\.?|v\.?|versus|against)\s+${TEAM_SIDE}`, "iu");
/** "Maya takes the over", "TJ has the under". */
const PICKER = /\b([\p{L}][\p{L}\p{N}'.-]*)\s+(?:takes|took|has|gets|picks|is on|wants)\s+(?:the\s+)?(?:over|under|yes|no)\b/iu;
const SPEAKER_RE = /\b(i|me|my|i'm|im|i'll|ill)\b/i;

export type Extracted = {
  text: string;
  category: Category;
  participants: string[];
  nPlayers: number | null;
  ou: { line: number; unit: string; of: number | null } | null;
  stats: { name: string; made: number; attempts: number }[];
  record: { name: string; wins: number; games: number } | null;
  bestOf: number | null;
  timeLimit: { value: number; unit: string } | null;
  teams: TeamRating[];
  favorite: { name: string; strength: 1 | 2 } | null;
  /** A console / video game: clubs and teams are labels, the people are the sides. */
  videoGame: boolean;
  /** "my 88 rated squad vs his 91" (FC Ultimate Team). */
  squads: { mine: number; theirs: number } | null;
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function canonicalName(raw: string, ctx: ParseCtx): string | null {
  const n = raw.replace(/[’']s$/i, "").replace(/[^\p{L}\p{N}'.\- ]/gu, "").trim();
  if (!n) return null;
  if (/^(me|i|myself)$/i.test(n)) return ctx.me ?? null;
  const known = [ctx.me, ...(ctx.friends ?? [])].filter(Boolean) as string[];
  const hit = known.find((k) => k.toLowerCase() === n.toLowerCase());
  if (hit) return hit;
  if (STOP.has(n.toLowerCase()) || /^\d/.test(n)) return null;
  if (n.length > 24) return null;
  return n;
}

export function extract(raw: string, ctx: ParseCtx = {}): Extracted {
  const text = raw.replace(/\s+/g, " ").trim().slice(0, 280);
  const category = detectCategory(text);

  // Over/under: "O/U 15.5 threes out of 30", "over/under 3.5 goals", "I like over 220.5" (lib/nl/lines.ts)
  let ou: Extracted["ou"] = null;
  const st = extractStatedLines(text, ctx).find((l): l is StatedTotal => l.type === "total");
  if (st) {
    const ofM = new RegExp(`${st.stated.toString().replace(".", "\\.")}\\s*(?:[a-z]+\\s+)?(?:out of|of)\\s+(\\d+)`, "i").exec(text.slice(st.index));
    const unit = /^(combined|total|made|makes)$/i.test(st.unit) ? "" : st.unit;
    ou = { line: st.line, unit, of: ofM ? Number(ofM[1]) : null }; // whole numbers are already hooked to .5
  }

  // Shooting-style stats: "AJ 8/20", "Rishi hits 12 for 20", "rishi 12 of 20", "I usually go 8/20", "TJ goes about 6/20".
  // The shooter is the nearest real name/pronoun before the numbers, skipping verbs and fillers.
  const stats: Extracted["stats"] = [];
  const statRe = /(\d{1,3})\s*(?:\/|\bfor\b|\bof\b|\bout of\b)\s*(\d{1,3})\b/giu;
  for (const m of text.matchAll(statRe)) {
    const before = text.slice(0, m.index).split(/[^\p{L}\p{N}'.-]+/u).filter(Boolean);
    const prev = before[before.length - 1]?.toLowerCase() ?? "";
    // "won 7 of 10", "late 3 of last 5", "4 of us" are records/counts, not shooting.
    if (/^(won|wins|win|beat|beaten|lost|loses|late|early|missed|best|last)$/.test(prev)) continue;
    const bySlash = /\/|\bfor\b/i.test(m[0]);
    if (!bySlash && !/\b(shoot\w*|shot|shots|hits?|makes?|made|threes?|3s|free throws?|layups?|jumpers?|from (three|deep|the line))\b|\d\s*\/\s*\d/i.test(text)) continue;
    let name: string | null = null;
    for (let i = before.length - 1, seen = 0; i >= 0 && seen < 4 && !name; i--, seen++) {
      const w = before[i];
      if (/^\d/.test(w)) break;
      if (STAT_FILLER.has(w.toLowerCase())) continue;
      name = canonicalName(w, ctx);
      if (!name) break;
    }
    const made = Number(m[1]);
    const attempts = Number(m[2]);
    if (name && attempts > 0 && made <= attempts && !stats.some((s) => s.name === name)) stats.push({ name, made, attempts });
  }

  // H2H record: "Akhil won 7 of the last 10", "AJ has beaten TJ 6 of 9"
  let record: Extracted["record"] = null;
  const recM = /([\p{L}][\p{L}\p{N}'.-]*)\s+(?:has\s+)?(?:won|wins|beat|beaten|has beaten)\s+(?:[\p{L}][\p{L}\p{N}'.-]*\s+)?(\d{1,3})\s+(?:of|out of)\s+(?:the\s+)?(?:last\s+)?(\d{1,3})/iu.exec(text);
  if (recM) {
    const name = canonicalName(recM[1], ctx);
    const wins = Number(recM[2]);
    const games = Number(recM[3]);
    if (name && games > 0 && wins <= games) record = { name, wins, games };
  }

  const boM = /\bbest of (\d{1,2})\b|\bbo(\d)\b/i.exec(text);
  const bestOf = boM ? Number(boM[1] ?? boM[2]) : null;

  const nM = /\b(\d{1,2})\s*(?:-?\s*way|players|people|ppl|friends|teams|of us|person)\b/i.exec(text);
  const nPlayers = nM ? Math.min(12, Math.max(2, Number(nM[1]))) : null;

  const tM = /\bunder\s+(\d+(?:\.\d+)?)\s*(min(?:ute)?s?|sec(?:ond)?s?|hours?|hrs?)\b/i.exec(text);
  const timeLimit = tM ? { value: Number(tM[1]), unit: tM[2].toLowerCase().startsWith("s") ? "sec" : tM[2].toLowerCase().startsWith("h") ? "hr" : "min" } : null;

  const teams = clubsIn(text);
  const fcText = FC_TEXT.test(text);
  const teamWords = new Set(teams.flatMap((t) => [...clubAliases(t, fcText), t.short.toLowerCase()].flatMap((a) => [a, ...a.split(" ")])));
  // Video games (FC 26, 2K, Madden): clubs, pro teams and their cities are labels, never people.
  const videoGame = category === "video_games" || VIDEO_GAME_TEXT.test(text);
  const known = new Set([ctx.me, ...(ctx.friends ?? [])].filter(Boolean).map((k) => k!.toLowerCase()));
  const isTeam = (n: string) => !known.has(n.toLowerCase()) && (teamWords.has(n.toLowerCase()) || (videoGame && isTeamName(n, text)));

  // Participants: "A vs B (vs C)", "A, B, C and D", plus any known friend mentioned.
  const found: { name: string; at: number }[] = [];
  const add = (rawName: string | undefined, at: number) => {
    if (!rawName) return;
    const n = canonicalName(rawName, ctx);
    if (!n || isTeam(n)) return;
    if (!found.some((f) => f.name.toLowerCase() === n.toLowerCase())) found.push({ name: n, at });
  };
  const vsRe = /([\p{L}][\p{L}\p{N}'.-]*)\s+(?:vs\.?|v\.?|versus|against)\s+([\p{L}][\p{L}\p{N}'.-]*)/giu;
  for (const m of text.matchAll(vsRe)) {
    // "I got him this time vs rishi": no name on the left of "vs", so the speaker is that side.
    // "I have Boston vs AJ" (2K): a team on the left of "vs" a person is the speaker's side too.
    const named = canonicalName(m[1], ctx);
    const right = canonicalName(m[2], ctx);
    const left = named && !isTeam(named) ? named : ctx.me && SPEAKER_RE.test(text.slice(0, m.index)) && right && !isTeam(right) ? ctx.me : undefined;
    add(left, m.index ?? 0);
    add(m[2], (m.index ?? 0) + m[0].length - m[2].length);
  }
  // "..., vs TJ" / "laundry folded before midnight vs TJ" with no named left side: the speaker.
  const loneVs = /(?:^|[,;.!?]\s*|\b(?:tonight|today|tomorrow|tn|midnight|noon|\d{1,2}(?:am|pm)))\s*(?:vs\.?|v\.?|versus|against)\s+([\p{L}][\p{L}\p{N}'.-]*)/iu.exec(text);
  if (loneVs && ctx.me) {
    add(ctx.me, loneVs.index ?? 0);
    add(loneVs[1], (loneVs.index ?? 0) + loneVs[0].length - loneVs[1].length);
  }
  // "me n tj", "me or jordan", "tj and me"
  for (const m of text.matchAll(/\b(me|i)\s+(?:n|and|&|or)\s+([\p{L}][\p{L}\p{N}'.-]*)|\b([\p{L}][\p{L}\p{N}'.-]*)\s+(?:n|and|&|or)\s+(me)\b/giu)) {
    if (m[1]) {
      add(m[1], m.index ?? 0);
      add(m[2], (m.index ?? 0) + m[0].length - m[2].length);
    } else {
      add(m[3], m.index ?? 0);
      add(m[4], (m.index ?? 0) + m[0].length - 2);
    }
  }
  const listRe = /([\p{Lu}][\p{L}\p{N}'-]*)((?:\s*,\s*[\p{Lu}][\p{L}\p{N}'-]*)+)\s*,?\s+(?:and|&)\s+([\p{Lu}][\p{L}\p{N}'-]*)/gu;
  for (const m of text.matchAll(listRe)) {
    add(m[1], m.index ?? 0);
    m[2]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .forEach((s) => add(s, (m.index ?? 0) + 1));
    add(m[3], (m.index ?? 0) + 2);
  }
  const pairRe = /\b([\p{Lu}][\p{L}\p{N}'-]*)\s+(?:and|&)\s+([\p{Lu}][\p{L}\p{N}'-]*)\b/gu;
  if (found.length < 2)
    for (const m of text.matchAll(pairRe)) {
      add(m[1], m.index ?? 0);
      add(m[2], (m.index ?? 0) + 1);
    }
  for (const k of [ctx.me, ...(ctx.friends ?? [])].filter(Boolean) as string[]) {
    const re = new RegExp(`(^|[^\\p{L}])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[^\\p{L}])`, "iu");
    const m = re.exec(text);
    if (m) add(k, m.index);
  }
  for (const s of stats) add(s.name, text.indexOf(s.name));
  if (record) add(record.name, text.indexOf(record.name));
  // A video-game head-to-head names one friend and the speaker ("I am better than TJ", "me (Spurs)
  // vs AJ (Gunners)", "I'm the Citizens"): the speaker is the other side, where they first appear.
  if (videoGame && ctx.me && found.length === 1 && found[0].name !== ctx.me) {
    const sp = new RegExp(SPEAKER_RE.source, "gi").exec(text);
    if (sp) found.push({ name: ctx.me, at: sp.index });
  }
  let participants = found.sort((a, b) => a.at - b.at).map((f) => f.name);

  // Team sides: "our team vs Akhil's", "my squad vs TJ's team" -> "Our team" / "Akhil's team".
  const teamPair = TEAM_PAIR.exec(text);
  if (teamPair) {
    const g = teamPair.slice(1);
    const noun = (g[1] ?? g[3] ?? g[5] ?? g[7] ?? "team").toLowerCase();
    const side = (pron?: string, n?: string, owner?: string, n2?: string) =>
      pron ? cap(`${pron.toLowerCase()} ${(n ?? noun).toLowerCase()}`) : `${canonicalName(owner!, ctx) ?? cap(owner!)}'s ${(n2 ?? noun).toLowerCase()}`;
    const a = side(g[0], g[1], g[2], g[3]);
    const b = side(g[4], g[5], g[6], g[7]);
    if (a.toLowerCase() !== b.toLowerCase()) participants = [a, b];
  }
  // "Maya takes the over": a friend who picks a side is a bettor, not what the bet is about.
  else if (participants.length === 1) {
    const picker = PICKER.exec(text)?.[1];
    if (picker && canonicalName(picker, ctx) === participants[0] && participants[0] !== ctx.me) participants = ctx.me && SPEAKER_RE.test(text) ? [ctx.me] : [];
  }

  // "AJ is way better", "Rishi is favored"
  let favorite: Extracted["favorite"] = null;
  const favM = /([\p{L}][\p{L}\p{N}'.-]*)\s*(?:\s(?:is|am|are)|'s|'m|'re)\s+(way |much |a lot |clearly |so much )?(better|favored|the favorite|faster|stronger|quicker|bigger|taller)\b/iu.exec(text);
  const usualM = /\b([\p{L}][\p{L}\p{N}'.-]*)\s+(?:usually|always|normally|typically|mostly)\s+(?:win|wins|beat|beats|smoke|smokes|cook|cooks)\b/iu.exec(text);
  if (favM) {
    const ours = participants.find((p) => /^(our|my) /i.test(p));
    const n = /^(we|us|our|i|me)$/i.test(favM[1]) && ours ? ours : canonicalName(favM[1], ctx);
    if (n) favorite = { name: n, strength: favM[2] ? 2 : 1 };
  } else if (usualM) {
    const n = canonicalName(usualM[1], ctx);
    if (n) favorite = { name: n, strength: 1 };
  }

  return { text, category, participants, nPlayers, ou, stats, record, bestOf, timeLimit, teams, favorite, videoGame, squads: squadRatings(text) };
}

const HIST_NEG = "late|missed|forgot|failed|skipped|bailed|flaked|cancell?ed|no[- ]showed|overslept|lost";
const HIST_RE = new RegExp(String.raw`\b(${HIST_NEG}|on time|early|made it|showed(?: up)?|did it|done|finished|won|remembered)\s+(\d{1,2})\s+(?:of|out of|\/)\s+(?:the\s+)?(?:last\s+)?(\d{1,2})\b`, "i");

/**
 * A stated track record behind a yes/no claim ("he was late 3 of last 5", "missed 4 of 6"):
 * k = past results that went the claim's way. A record word of the opposite polarity to the claim
 * counts against it ("shows up on time ... late 3 of last 5" -> 2 of 5 for Yes), the same polarity
 * for it ("TJ is late again, yes or no, late 3 of last 5" -> 3 of 5). Smoothed
 * (k+2)/(n+4) toward 50/50 so a 5-game sample never reads as certain.
 */
export function yesNoHistory(text: string): { k: number; n: number; p: number } | null {
  const m = HIST_RE.exec(text);
  if (!m) return null;
  const hits = Number(m[2]);
  const n = Number(m[3]);
  if (n <= 0 || hits > n) return null;
  const word = m[1].toLowerCase();
  const claim = text.slice(0, m.index).toLowerCase();
  // Same polarity (late / late, on time / on time) counts for Yes; opposite polarity against.
  const wordNegative = new RegExp(`^(${HIST_NEG})$`).test(word);
  const claimNegative = new RegExp(`\\b(${HIST_NEG})\\b`).test(claim);
  const k = wordNegative === claimNegative ? hits : n - hits;
  return { k, n, p: (k + 2) / (n + 4) };
}

/** Prior that a yes/no "will it happen" claim comes true, by category. */
export const YES_PRIOR: Record<Category, number> = {
  sports: 0.5,
  video_games: 0.5,
  board_games: 0.5,
  eating: 0.45,
  chores: 0.4,
  fitness: 0.45,
  dares: 0.35,
  other: 0.5,
};

export const WINNER_LABEL: Record<Category, string> = {
  sports: "Winner",
  video_games: "Match winner",
  board_games: "Who wins the game",
  eating: "Finishes first",
  chores: "Gets it done first",
  fitness: "Winner",
  dares: "Who does it",
  other: "Winner",
};

export function titleFrom(text: string): string {
  const t = cap(text.replace(/[\s.!?,;]+$/, ""));
  return t.length <= 80 ? t : `${t.slice(0, 78).trimEnd()}…`;
}

function unitLabel(unit: string) {
  return unit ? cap(unit) : "Total";
}

/**
 * A total at the user's stated line with no rates to price it: the line is the fair number. A
 * symmetric pmf around it keeps the editor's ± buttons working.
 */
export function statedTotal(key: string, ou: NonNullable<Extracted["ou"]>, vig: number): Market {
  const unit = ou.unit || "total";
  const center = Math.max(0.5, ou.line);
  const n = Math.max(Math.ceil(center * 2) + 2, ou.of ?? 0);
  const dist = Array.from({ length: n + 1 }, (_, k) => Math.exp(-((k - center) ** 2) / (2 * Math.max(1, center * 0.35) ** 2)));
  const s = dist.reduce((a, b) => a + b, 0);
  return totalMarket(key, `${unitLabel(unit)} ${ou.line}`, dist.map((d) => d / s), ou.line, unit, vig);
}

/**
 * The two people of an FC / FIFA head-to-head, or null when the bet is not one: an FC text (or a
 * video game naming two clubs) with exactly two people, or at most one person and either two clubs
 * or an FC market fcPeopleBet prices (a red card / penalty / own goal..., both teams to score, first
 * to score, "my 88 rated squad vs his 91"): the user, else "Opponent", fills the open seat ("FC 26, O/U 8.5 corners and will there
 * be a red card" is still you vs a friend). Clubs never fill a seat (eval-012/063-066).
 */
function fcSides(x: Extracted, ctx: ParseCtx): string[] | null {
  const fc = FC_TEXT.test(x.text) || (x.videoGame && x.teams.length >= 2);
  if (!fc || x.stats.length >= 2 || x.record) return null;
  const people = [...x.participants];
  const fcAsk = FC_TEXT.test(x.text) && (fcEvent(x.text) != null || BTTS_ASK.test(x.text) || FIRST_SCORE.test(x.text) || x.squads != null);
  if ((x.teams.length >= 2 || fcAsk) && people.length < 2) {
    if (ctx.me && !people.includes(ctx.me)) people.unshift(ctx.me);
    if (people.length < 2) people.push("Opponent");
    if (people.length < 2) people.unshift("Player A");
  }
  return people.length === 2 ? people : null;
}

/**
 * An FC head-to-head between two people, with only the markets the text asks for:
 *   - the people's match winner (draw-no-bet; first unless something else was asked),
 *   - "TJ wins by 2+" -> a handicap TJ -1.5 / Akhil +1.5 (eval-065),
 *   - "first to score" -> a two-way between the people (eval-066), instead of the winner,
 *   - "will there be a red card, yes or no" -> a Yes/No at the event's base rate, first (eval-039),
 *   - a stated O/U at the user's number as the fair line.
 * Clubs label the people's outcomes ("Akhil (BAR)") and, with stated squad ratings and "I am
 * better" hints, price the winner (lib/nl/videogame.ts). Research ratings, when given, replace the
 * seeded club ratings. Two clubs -> a VIDEO_GAME input (research can re-rate them), else ANY.
 */
function fcPeopleBet(x: Extracted, people: string[], title: string, ctx: ParseCtx, vig: number, research: Research | null): { markets: Market[]; why: string[]; input: BetInput } {
  const why: string[] = [];
  const [a, b] = people;
  const resolve = (w: string) => canonicalName(w, ctx);
  const mentions = x.teams.length >= 2 ? clubMentions(x.text).filter((m) => x.teams.slice(0, 2).some((t) => t.id === m.team.id)) : proMentions(x.text);
  const owner = assignTeams(x.text, mentions, people, { me: ctx.me, resolve });
  const clubOf = (p: string) => [...owner.entries()].find(([, who]) => who === p)?.[0] ?? null;
  const tag = (p: string) => {
    const k = clubOf(p);
    const m = k ? mentions.find((mm) => mm.key === k) : null;
    return m ? `${p} (${m.label})` : p;
  };

  // ---- the edge (logit, A over B) ----
  let edge = 0;
  let teamA: TeamRating | null = null;
  let teamB: TeamRating | null = null;
  if (x.teams.length >= 2) {
    const idA = clubOf(a)?.slice(3) ?? x.teams[0].id;
    const idB = clubOf(b)?.slice(3) ?? x.teams.find((t) => t.id !== idA)!.id;
    teamA = resolveTeam(idA, research?.teamA);
    teamB = resolveTeam(idB, research?.teamB);
    const ovr = (t: TeamRating) => (t.att + t.mid + t.def) / 3;
    const club = clubEdgeLogit(ovr(teamA), ovr(teamB));
    edge += club;
    why.push(
      `${tag(a)} has ${teamA.name} (${Math.round(ovr(teamA))}), ${tag(b)} has ${teamB.name} (${Math.round(ovr(teamB))})${research?.teamA ? ", ratings from research" : ""}: ${
        club === 0 ? "same star band, so the clubs barely matter" : `a small edge to ${club > 0 ? a : b}`
      }. The players decide it.`,
    );
  }
  if (x.squads && ctx.me && people.includes(ctx.me)) {
    const s = squadEdgeLogit(x.squads.mine, x.squads.theirs) * (a === ctx.me ? 1 : -1);
    edge += s;
    why.push(`Squads rated ${x.squads.mine} vs ${x.squads.theirs}: ${x.squads.mine === x.squads.theirs ? "even" : `an edge to ${x.squads.mine > x.squads.theirs ? ctx.me : people.find((p) => p !== ctx.me)}`}.`);
  }
  if (x.favorite && people.includes(x.favorite.name)) {
    edge += skillLogit(x.favorite.strength) * (x.favorite.name === a ? 1 : -1);
    why.push(`${x.favorite.name} is ${x.favorite.strength === 2 ? "way " : ""}better, so ${x.favorite.name} is the favorite.`);
  }
  const g = peopleMatch(edge);

  // ---- what was asked ----
  const by = winsByAsk(x.text, resolve);
  const first = FIRST_SCORE.test(x.text);
  const event = fcEvent(x.text);
  const yesNo = YES_NO_ASK.test(x.text) || (event != null && /\b(will|any|is there)\b/i.test(x.text));
  const markets: Market[] = [];
  if (by && by.n >= 1) {
    const subj = by.who && people.includes(by.who) ? by.who : a;
    const other = subj === a ? b : a;
    const gb = peopleMatch(edge, by.n);
    const p = subj === a ? gb.aBy : gb.bBy;
    const line = -(by.n - 0.5);
    markets.push(
      buildMarket(
        "spread",
        "moneyline",
        `${subj} wins by ${by.n}+`,
        [
          { key: "a", label: `${tag(subj)} ${line}`, prob: p },
          { key: "b", label: `${tag(other)} +${-line}`, prob: 1 - p },
        ],
        vig,
        { line, unit: "goals" },
      ),
    );
    why.push(`${subj} winning by ${by.n} or more is a ${line} handicap: ${formatPct(p)} from a Poisson goals model of this matchup.`);
  }
  if (yesNo) {
    const p = event?.p ?? YES_PRIOR.video_games;
    markets.push(
      buildMarket(
        "yn",
        "prop",
        event?.label ?? title,
        [
          { key: "yes", label: "Yes", prob: p },
          { key: "no", label: "No", prob: 1 - p },
        ],
        vig,
      ),
    );
    why.push(event ? `${event.label} happens in about ${formatPct(p)} of friendly FC games, so No is the favorite.` : "A yes/no call with no data opens at 50/50.");
  }
  if (BTTS_ASK.test(x.text)) {
    markets.push(
      buildMarket(
        "btts",
        "prop",
        "Both teams score",
        [
          { key: "yes", label: "Yes", prob: g.btts },
          { key: "no", label: "No", prob: 1 - g.btts },
        ],
        vig,
      ),
    );
    why.push(`Both teams score: ${formatPct(g.btts)} at about ${(2 * FC_GOALS_PER_SIDE).toFixed(1)} goals a game.`);
  }
  if (first) {
    markets.push(
      buildMarket(
        "first",
        "moneyline",
        "First to score",
        [
          { key: "a", label: tag(a), prob: g.firstA },
          { key: "b", label: tag(b), prob: 1 - g.firstA },
        ],
        vig,
      ),
    );
    why.push("First to score: a 0-0 is rare in FC (about 1%) and pushes.");
  }
  if (!first || WINNER_ASK.test(x.text) || by || yesNo) {
    markets.push(
      buildMarket(
        "ml",
        "moneyline",
        WINNER_LABEL.video_games,
        [
          { key: "a", label: tag(a), prob: g.pA },
          { key: "b", label: tag(b), prob: 1 - g.pA },
        ],
        vig,
      ),
    );
    why.push(edge === 0 ? `No edge given, so ${a} vs ${b} opens even. A draw pushes.` : `${a} ${formatPct(g.pA)}, ${b} ${formatPct(1 - g.pA)}; a draw pushes.`);
  }
  if (x.ou) {
    // A goals line unless the text names another count ("O/U 8.5 corners" stays corners).
    const unit = x.ou.unit || "goals";
    markets.push(statedTotal("total", { ...x.ou, unit }, vig));
    if (/^goals?$/i.test(unit)) markets[markets.length - 1].label = `Total goals ${x.ou.line}`;
    why.push(`O/U ${x.ou.line} ${unit} is your number, treated as the fair line.`);
  }

  const game = /\bfc ?(\d\d)\b/i.exec(x.text);
  const input: BetInput =
    teamA && teamB
      ? ({
          template: "VIDEO_GAME",
          game: game ? `FC ${game[1]}` : /fifa/i.test(x.text) ? "FIFA" : "FC 26",
          playerA: a,
          playerB: b,
          teamA: teamA.id === "custom" ? teamA.name : teamA.id,
          teamB: teamB.id === "custom" ? teamB.name : teamB.id,
          skill: x.favorite && people.includes(x.favorite.name) ? (x.favorite.name === a ? 1 : -1) * x.favorite.strength : 0,
        } satisfies VideoGameInput)
      : { template: "ANY", prompt: x.text, participants: people, category: x.category };
  return { markets, why, input };
}

const THREE_WAY = /\b(?:3|three)[- ]?way\b/i;
const NAME = String.raw`[\p{Lu}][\p{L}\p{N}.'’-]*(?:\s+[\p{Lu}][\p{L}\p{N}.'’-]*){0,2}`;
const VS_PAIR = new RegExp(String.raw`(?:^|[,;]\s*)(${NAME})\s+(?:vs\.?|v\.?|versus|at|@)\s+(${NAME})`, "u");
/** A typical full-game total per league: the draft's line when the text asks for "the under" with no number. */
const LEAGUE_TOTAL: Record<ProTeam["league"], number> = { nfl: 44.5, nba: 224.5, mlb: 8.5, nhl: 6.5 };
const TOTAL_WORD = /\b(over|under|total|o\s*\/\s*u)\b/i;

/**
 * A matchup between two real teams with no people on the sides ("Cowboys at Eagles this Sunday",
 * "City vs Arsenal, 3-way"): two pro teams the text names (lib/nl/proteams.ts), or any "A vs B" pair
 * when the text asks for a 3-way result. Never a video game (there the people are the sides), and
 * never beside a stated spread.
 */
function teamMatchup(x: Extracted, ctx: ParseCtx): { a: string; b: string; threeWay: boolean; league: ProTeam["league"] | null } | null {
  if (x.videoGame || FC_TEXT.test(x.text) || x.participants.length >= 2 || x.stats.length || x.record) return null;
  // A stated spread ("I will take Boston -3.5") already has its own path (repair builds it).
  if (extractStatedLines(x.text, ctx).some((l) => l.type === "spread")) return null;
  const threeWay = THREE_WAY.test(x.text);
  const pros = [...new Map(proMentions(x.text).map((m) => [m.key, m])).values()];
  if (pros.length >= 2) {
    const team = PRO_TEAM_LIST.find((t) => t.nickname === pros[0].label);
    return { a: pros[0].label, b: pros[1].label, threeWay, league: team?.league ?? null };
  }
  const m = threeWay ? VS_PAIR.exec(x.text) : null;
  return m ? { a: m[1].trim(), b: m[2].trim(), threeWay, league: null } : null;
}

/** "I throw at least one" -> "Zoe throws at least one" (third person once the user has a name). */
function asSubject(clause: string, me: string | undefined): string {
  const m = /^i\s+(\S+)(.*)$/i.exec(clause);
  if (!m || !me) return cap(clause);
  const v = m[1].toLowerCase();
  const verb = /(?:s|sh|ch|x|z)$/.test(v) ? `${v}es` : `${v}s`;
  return `${me} ${verb}${m[2]}`;
}

const CLAIM = /^(?:can\s+)?(we|i|our team|my team)\s+(?:still\s+)?(win|wins|finish|throw|beat|clear|break|make|hit|get)\b/i;

/**
 * Extra yes/no markets the text states next to its main market: a first-person claim in its own
 * clause ("our team wins", "can we finish top 10", "I throw at least one", "I beat Akhil's score").
 * Only beside a real market (a stated line, a winner), never as the bet itself, and never the clause
 * that holds the line.
 */
function statedClaims(text: string, me: string | undefined): string[] {
  const out: string[] = [];
  for (const raw of text.split(/\s*(?:[,;]|\band\b)\s*/i)) {
    const c = raw.trim().replace(/[.!?]+$/, "");
    if (!CLAIM.test(c) || TOTAL_WORD.test(c)) continue;
    const label = asSubject(c.replace(/^can\s+/i, ""), me);
    if (!out.includes(label)) out.push(label);
  }
  return out.slice(0, 2);
}

export function parseBetText(raw: string, ctx: ParseCtx = {}, opts: { research?: Research | null } = {}): ParsedBet {
  const x = extract(raw, ctx);
  const vig = ctx.vig ?? 0;
  const title = titleFrom(x.text) || "Custom bet";
  const why: string[] = [];
  let markets: Market[] = [];
  let input: BetInput | null = null;
  let people: string[] | null = null;
  const [pA, pB] = x.participants;
  const fcPeople = fcSides(x, ctx);
  const matchup = fcPeople ? null : teamMatchup(x, ctx);

  // 1) Shooting challenge with stats -> binomial model
  if (x.stats.length >= 2) {
    const [a, b] = x.stats;
    const shotType = (x.ou?.unit || /\b(threes?|3s|three pointers?|free throws?|layups?|penalties|half court)\b/i.exec(x.text)?.[0] || "shots").toLowerCase();
    const eachM = /(\d{1,3})\s+(?:[a-z ]+\s)?each/i.exec(x.text);
    // Volume: "out of 30" -> 15 each; "20 attempts each"; else a stated combined line implies it
    // (the fair half-line sits just above the mean); else the larger sample size.
    const rateSum = (() => {
      const base = pooledRate({ aMade: a.made, aAttempts: a.attempts, bMade: b.made, bAttempts: b.attempts }) ?? 0.4;
      return shrinkRate(a.made, a.attempts, base) + shrinkRate(b.made, b.attempts, base);
    })();
    const shotsEach = x.ou?.of
      ? Math.max(1, Math.round(x.ou.of / 2))
      : eachM
        ? Number(eachM[1])
        : x.ou
          ? Math.max(1, Math.min(200, Math.round((x.ou.line - 0.5) / rateSum)))
          : Math.max(a.attempts, b.attempts, 10);
    const si: ShootingInput = { template: "SHOOTING", shotType, playerA: a.name, playerB: b.name, aMade: a.made, aAttempts: a.attempts, bMade: b.made, bAttempts: b.attempts, shotsEach };
    const r = shootingOdds(si, vig);
    // The NL box answers the question asked: who makes more, plus the combined total. Per-shooter
    // totals stay in the shooting template.
    markets = r.markets.filter((m) => m.key === "ml" || (m.key === "total" && x.ou));
    why.push(...r.why);
    if (x.ou) {
      const base = markets.find((m) => m.key === "total");
      if (base?.dist) {
        markets = markets.map((m) => (m.key === "total" ? totalMarket("total", `Combined makes ${x.ou!.line}`, base.dist!, x.ou!.line, "makes", vig) : m));
        why.push(`Your line of ${x.ou.line} is priced off the same binomial model.`);
      }
    }
    input = si;
  }
  // 2) Head-to-head with a record -> Bayesian
  else if (x.record && x.participants.length >= 2) {
    const other = x.participants.find((p) => p !== x.record!.name) ?? pB;
    const activity = /\b(?:at|in|playing)\s+([\p{L}][\p{L}\p{N} '-]{1,24}?)(?=$|[,.;!?]|\s+(?:best|bo\d|tonight|today))/iu.exec(x.text)?.[1] ?? CATEGORIES[x.category].label;
    const hi: H2HInput = {
      template: "H2H",
      activity,
      playerA: x.record.name,
      playerB: other,
      wins: x.record.wins,
      games: x.record.games,
      skill: x.favorite ? (x.favorite.name === x.record.name ? 1 : -1) * x.favorite.strength : 0,
      bestOf: x.bestOf ?? 1,
    };
    const r = h2hOdds(hi, vig);
    // The series / match winner only; game-1 and goes-the-distance props stay in the H2H template.
    markets = r.markets.filter((m) => m.key === "ml");
    why.push(...r.why);
    // A stated line is frozen even when the record drives the moneyline ("also O/U 3.5").
    if (x.ou) {
      markets.push(statedTotal("total_user", x.ou, vig));
      why.push(`O/U ${x.ou.line} is your number, treated as the fair line.`);
    }
    input = hi;
  }
  // 3) FC / FIFA head-to-head between two people (clubs, squad ratings and skill only price it)
  else if (fcPeople) {
    const r = fcPeopleBet(x, fcPeople, title, ctx, vig, opts.research ?? null);
    markets = r.markets;
    why.push(...r.why);
    input = r.input;
    people = fcPeople;
  }
  // 4) Two real teams, nobody named on the sides: the result (2-way, or 3-way with the draw), the
  //    asked total (the stated number, else a typical one for the league), both teams to score.
  else if (matchup) {
    const { a, b } = matchup;
    if (matchup.threeWay) {
      markets.push(
        buildMarket(
          "result",
          "winner",
          "Result (3-way)",
          [
            { key: "a", label: a, prob: 0.37 },
            { key: "draw", label: "Draw", prob: 0.26 },
            { key: "b", label: b, prob: 0.37 },
          ],
          vig,
        ),
      );
      why.push(`3-way: ${a}, a draw or ${b}. With no odds given it opens near a typical match (draw about 26%).`);
    } else {
      markets.push(
        buildMarket(
          "ml",
          "moneyline",
          "Winner",
          [
            { key: "a", label: a, prob: 0.5 },
            { key: "b", label: b, prob: 0.5 },
          ],
          vig,
        ),
      );
      why.push(`${a} vs ${b} with no odds given opens even. Edit the line to the price you want.`);
    }
    if (x.ou) {
      markets.push(statedTotal("total", x.ou, vig));
      why.push(`O/U ${x.ou.line} is your number, treated as the fair line.`);
    } else if (matchup.league && TOTAL_WORD.test(x.text)) {
      const line = LEAGUE_TOTAL[matchup.league];
      markets.push(statedTotal("total", { line, unit: "points", of: null }, vig));
      markets[markets.length - 1].label = `Total ${line}`;
      why.push(`No number given for the total, so it opens at ${line}, a typical ${matchup.league.toUpperCase()} game. Edit it to your line.`);
    }
    if (BTTS_ASK.test(x.text)) {
      markets.push(
        buildMarket(
          "btts",
          "prop",
          "Both teams score",
          [
            { key: "yes", label: "Yes", prob: 0.5 },
            { key: "no", label: "No", prob: 0.5 },
          ],
          vig,
        ),
      );
    }
    input = { template: "ANY", prompt: x.text, participants: [a, b], category: x.category };
    people = [a, b];
  }
  // 5) Generic: winner market among N players, or a yes/no claim, plus any stated line.
  else {
    let people = [...x.participants];
    if (x.nPlayers && people.length < x.nPlayers) {
      const pool = [ctx.me, ...(ctx.friends ?? [])].filter((p): p is string => !!p && !people.includes(p));
      while (people.length < x.nPlayers) people.push(pool.shift() ?? `Player ${people.length + 1}`);
      why.push(`${x.nPlayers} players — rename anyone in the editor.`);
    }
    people = people.slice(0, 8);

    if (people.length >= 3) {
      markets.push(
        buildMarket(
          "winner",
          "winner",
          WINNER_LABEL[x.category],
          people.map((p, i) => ({ key: `p${i}`, label: p, prob: 1 })),
          vig,
        ),
      );
      if (x.favorite && people.includes(x.favorite.name)) {
        const m = markets[0];
        const boost = x.favorite.strength === 2 ? 2 : 1.5;
        markets[0] = buildMarket(
          "winner",
          "winner",
          m.label,
          m.outcomes.map((o) => ({ key: o.key, label: o.label, prob: o.label === x.favorite!.name ? boost : 1 })),
          vig,
        );
        why.push(`${x.favorite.name} is favored, so they're priced ${boost}× everyone else.`);
      }
      why.unshift(`${people.length}-way field with no history yet, so everyone starts even (${formatPct(1 / people.length)} each, before any edge).`);
      if (people.length >= 4)
        markets.push(
          buildMarket(
            "field",
            "prop",
            `${people[0]} vs the field`,
            [
              { key: "yes", label: people[0], prob: markets[0].outcomes[0].prob },
              { key: "no", label: "The field", prob: 1 - markets[0].outcomes[0].prob },
            ],
            vig,
          ),
        );
    } else if (people.length === 2) {
      let p = 0.5;
      if (x.favorite) {
        const edge = x.favorite.strength === 2 ? 0.7 : 0.6;
        p = x.favorite.name === people[0] ? edge : x.favorite.name === people[1] ? 1 - edge : 0.5;
        why.push(`${x.favorite.name} is ${x.favorite.strength === 2 ? "way " : ""}better → ${formatPct(Math.max(p, 1 - p))}.`);
      } else why.push("No record or stats given, so it opens as a coin flip. Drag the slider if someone has an edge.");
      markets.push(
        buildMarket(
          "ml",
          "moneyline",
          WINNER_LABEL[x.category],
          [
            { key: "a", label: people[0], prob: p },
            { key: "b", label: people[1], prob: 1 - p },
          ],
          vig,
        ),
      );
      if (x.bestOf && x.bestOf > 1) why.push(`Best of ${x.bestOf}: add a record like "won 6 of 10" for series math.`);
    } else if (!x.ou) {
      const hist = yesNoHistory(x.text);
      const p = hist ? hist.p : YES_PRIOR[x.category];
      markets.push(
        buildMarket(
          "yn",
          "custom",
          title,
          [
            { key: "yes", label: "Yes", prob: p },
            { key: "no", label: "No", prob: 1 - p },
          ],
          vig,
        ),
      );
      why.push(
        hist
          ? `${hist.k} of the last ${hist.n} went the "Yes" way, so "Yes" opens at ${formatPct(p)} (smoothed toward 50/50).`
          : p === 0.5
          ? "A yes/no call with no data opens at 50/50."
          : `${CATEGORIES[x.category].label} claims like this come true a bit less often than not, so "Yes" opens at ${formatPct(p)}.`,
      );
    }
    if (x.ou) {
      const unit = x.ou.unit || "total";
      markets.push(statedTotal("total", x.ou, vig));
      why.push(
        `O/U ${x.ou.line} ${unit}${x.ou.of ? ` out of ${x.ou.of}` : ""}: with no shooting rates given, your number is treated as the fair line. Add stats like "AJ 8/20" to price it from data.`,
      );
    }
    input = { template: "ANY", prompt: x.text, participants: people, category: x.category };
  }

  // "first scorer", "who scores first": a yes/no on the first side, leaning with the moneyline.
  if (!fcPeople && /\bfirst (?:to )?(?:score|scorer|goal|basket|bucket|point)\b|\bscores? first\b/i.test(x.text) && markets.length) {
    const ml = markets.find((m) => m.kind === "moneyline" && m.outcomes.length >= 2);
    const who = ml?.outcomes[0].label ?? pA;
    if (who) {
      const lean = ml ? 0.5 + (ml.outcomes[0].prob / (ml.outcomes[0].prob + ml.outcomes[ml.outcomes.length - 1].prob) - 0.5) * 0.6 : 0.5;
      markets.push(
        buildMarket(
          "first_score",
          "prop",
          `${who} scores first`,
          [
            { key: "yes", label: "Yes", prob: lean },
            { key: "no", label: "No", prob: 1 - lean },
          ],
          vig,
        ),
      );
    }
  }
  if (x.timeLimit) {
    const p = YES_PRIOR[x.category] === 0.5 ? 0.5 : 0.45;
    markets.push(
      buildMarket(
        "time",
        "prop",
        `Done in under ${x.timeLimit.value} ${x.timeLimit.unit}`,
        [
          { key: "yes", label: "Yes", prob: p },
          { key: "no", label: "No", prob: 1 - p },
        ],
        vig,
      ),
    );
  }
  // A claim stated next to a real market ("O/U 8.5 turns, our team wins") is its own yes/no.
  if (markets.length && !markets.some((m) => m.kind === "custom")) {
    for (const [i, label] of statedClaims(x.text, ctx.me).entries()) {
      if (markets.some((m) => m.label.toLowerCase() === label.toLowerCase())) continue;
      const p = YES_PRIOR[x.category];
      markets.push(
        buildMarket(
          `claim${i ? i + 1 : ""}`,
          "prop",
          label,
          [
            { key: "yes", label: "Yes", prob: p },
            { key: "no", label: "No", prob: 1 - p },
          ],
          vig,
        ),
      );
    }
  }
  if (x.category === "eating" && x.participants.length >= 2 && markets.length < 3) {
    markets.push(
      buildMarket(
        "tapout",
        "prop",
        "Somebody taps out",
        [
          { key: "yes", label: "Yes", prob: 0.2 },
          { key: "no", label: "No", prob: 0.8 },
        ],
        vig,
      ),
    );
  }

  return {
    title,
    category: x.category,
    participants: people ?? (input && "participants" in input ? input.participants : x.participants),
    markets,
    why,
    source: "math",
    research: null,
    input: input!,
  };
}

// ---------------- Web search gating ----------------

const PRO_LEAGUES =
  /\b(nba|wnba|nfl|mlb|nhl|mls|ncaa|epl|premier league|la liga|serie a|bundesliga|ligue 1|champions league|world cup|super bowl|world series|stanley cup|nba finals|playoffs?|march madness|ufc|boxing match|f1|formula 1|grand prix|wimbledon|us open|french open|australian open|the masters|olympics|euro 20\d\d|copa am[eé]rica|ryder cup)\b/i;
const PRO_TEAMS =
  /\b(lakers|celtics|warriors|knicks|bulls|heat|nuggets|bucks|suns|mavericks|mavs|76ers|sixers|thunder|timberwolves|cavaliers|cavs|clippers|spurs|rockets|grizzlies|chiefs|eagles|cowboys|49ers|niners|packers|bills|ravens|patriots|lions|bengals|steelers|dolphins|jets|yankees|dodgers|red sox|mets|cubs|astros|braves|phillies|padres|blue jays|maple leafs|oilers|bruins|panthers|man city|manchester city|man united|manchester united|liverpool|arsenal|chelsea|tottenham|spurs|barcelona|real madrid|atletico|psg|bayern|dortmund|juventus|inter milan|ac milan|inter miami)\b/i;
const PRO_PLAYERS =
  /\b(lebron|steph curry|curry|giannis|jokic|wembanyama|luka|doncic|shai|tatum|caitlin clark|messi|ronaldo|mbapp[eé]|haaland|salah|bellingham|mahomes|josh allen|lamar|ohtani|judge|djokovic|alcaraz|sinner|scheffler|verstappen|hamilton)\b/i;

/**
 * Only spend a web search when the bet names real-world teams, leagues or athletes (where
 * reference odds or ratings actually help). Friends eating burritos never need one.
 */
export function needsWebSearch(text: string): boolean {
  return PRO_LEAGUES.test(text) || PRO_TEAMS.test(text) || PRO_PLAYERS.test(text);
}
