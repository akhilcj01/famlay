/**
 * Video-game head-to-heads (FC 26, 2K, Madden, any console game): the sides are the PEOPLE.
 *
 *   "FC 26, Barca vs Madrid, I am better than TJ, O/U 3.5 goals"  -> Akhil (BAR) vs TJ (RMA), O/U 3.5
 *   "TJ's the Red Devils, I'm the Citizens, FC 26 derby, TJ wins by 2+?" -> TJ (MUN) -1.5, Akhil (MCI) +1.5
 *
 * Clubs and teams ("Barca", "Spurs", "Los Blancos", "Celtics", "Boston") are labels and pricing
 * inputs, never sides (team/research/ai-eval-set.md, eval-012/013/018/063-066). This module finds the
 * clubs a text names (club nicknames included), works out which person has which club ("I got barca
 * he got madrid", "me (Spurs) vs AJ (Gunners)", "Rishi on the Blaugrana"), and prices the people's
 * match from the club gap, a stated squad-rating gap and "I am better" hints. Pure, no server deps.
 */
import { soccerProbabilities } from "../odds/models";
import { TEAMS, type TeamRating } from "../odds/teams";
import { proTeamsIn, resolveTeam as resolveProTeam, teamsMatching } from "./proteams";

/** Console / video game named in the text. */
export const VIDEO_GAME_TEXT = /\b(2k\d*|nba ?2k|madden|fifa|fc ?\d\d|ea ?fc|ea sports fc|nhl ?\d\d|mlb the show|the show \d\d|mario|smash|video ?game|xbox|ps5|playstation|switch|ultimate team)\b/i;
/** A football (soccer) video game: FC 26, FIFA, Ultimate Team. */
export const FC_TEXT = /\b(fc ?\d\d|fifa|ea ?fc|ea sports fc|ultimate team|fut)\b/i;

/**
 * Everyday club nicknames. These are unambiguous anywhere ("madrid" alone is Real, never Atlético;
 * see clubMentions).
 */
const CLUB_NICKNAMES: Record<string, string[]> = {
  barcelona: ["barca", "barça"],
  "real-madrid": ["madrid"],
  "man-city": ["man city"],
  "man-united": ["man united", "man utd"],
};
/**
 * Fan nicknames that mean something else outside football ("Spurs" is also San Antonio, "the
 * Citizens" is anyone): only read as clubs in an FC / FIFA text.
 */
const FC_NICKNAMES: Record<string, string[]> = {
  tottenham: ["spurs", "tottenham"],
  arsenal: ["gunners", "the gunners"],
  barcelona: ["blaugrana", "barça", "barca"],
  "real-madrid": ["los blancos", "los merengues"],
  "man-united": ["red devils", "the red devils"],
  "man-city": ["citizens", "cityzens", "sky blues"],
  juventus: ["bianconeri", "juve", "old lady"],
  "ac-milan": ["rossoneri"],
  inter: ["nerazzurri", "inter milan"],
  atletico: ["atleti", "colchoneros", "atletico madrid", "atlético madrid"],
  liverpool: ["the reds"],
  chelsea: ["the blues"],
  newcastle: ["magpies", "the toon"],
  "aston-villa": ["villans"],
  napoli: ["partenopei"],
  roma: ["giallorossi"],
  psg: ["les parisiens", "paris sg"],
  bayern: ["bayern munich"],
};

export function clubAliases(t: TeamRating, fc: boolean): string[] {
  const base = [
    t.name,
    t.id.replace(/-/g, " "),
    t.name.replace(/^(fc|ac|as|sl|sc|afc)\s+|\s+(fc|cf|afc)$/i, ""),
    ...(CLUB_NICKNAMES[t.id] ?? []),
    ...(fc ? (FC_NICKNAMES[t.id] ?? []) : []),
  ];
  return [...new Set(base.map((n) => n.toLowerCase().trim()).filter((n) => n.length >= 4))];
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type Mention = { key: string; label: string; at: number; len: number };

/** Every place the text names an FC club (any alias), in order. `key` is "fc:<id>". */
export function clubMentions(text: string): (Mention & { team: TeamRating })[] {
  const lower = ` ${text.toLowerCase()} `;
  const fc = FC_TEXT.test(text);
  const out: (Mention & { team: TeamRating })[] = [];
  for (const t of TEAMS) {
    for (const n of clubAliases(t, fc)) {
      // "madrid" alone is Real, never "Atlético de Madrid".
      const guard = n === "madrid" ? "(?<!(atletico|atlético|de))" : "";
      for (const m of lower.matchAll(new RegExp(`${guard}[^a-z]${esc(n)}[^a-zç]`, "g"))) {
        const at = m.index!; // index of the char before the alias in `lower` == alias start in `text`
        if (!out.some((o) => o.team.id === t.id && o.at <= at && at < o.at + o.len)) out.push({ team: t, key: `fc:${t.id}`, label: t.short, at, len: n.length });
      }
    }
    // Upper-case 3-letter codes (PSG, MCI) only when written in caps.
    const code = new RegExp(`\\b${esc(t.short)}\\b`).exec(text);
    if (code && t.short.length >= 3 && !out.some((o) => o.team.id === t.id)) out.push({ team: t, key: `fc:${t.id}`, label: t.short, at: code.index, len: t.short.length });
  }
  // Overlaps ("real madrid" vs "madrid"): keep the longest mention at a spot.
  const kept = out.filter((o) => !out.some((p) => p !== o && p.len > o.len && p.at <= o.at && o.at + o.len <= p.at + p.len));
  return kept.sort((a, b) => a.at - b.at);
}

/** FC clubs named in the text, each once, in order of first mention. */
export function clubsIn(text: string): TeamRating[] {
  const seen = new Set<string>();
  return clubMentions(text)
    .map((m) => m.team)
    .filter((t) => (seen.has(t.id) ? false : (seen.add(t.id), true)));
}

/**
 * Pro teams named in a video-game text (2K, Madden): by nickname, alias or city ("I have Boston").
 * `key` is "pro:<nickname>", `label` the nickname.
 */
export function proMentions(text: string): Mention[] {
  const teams = proTeamsIn(text);
  const lower = text.toLowerCase();
  const out: Mention[] = [];
  const words = new Set<string>();
  for (const t of teams) for (const w of [t.nickname, t.city, ...(t.aliases ?? [])]) words.add(w.toLowerCase());
  for (const w of words) {
    if (w.length < 2) continue;
    for (const m of lower.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${esc(w)}(?![\\p{L}\\p{N}])`, "gu"))) {
      const t = resolveProTeam(w, teams);
      if (t && teams.includes(t) && !out.some((o) => o.at === m.index)) out.push({ key: `pro:${t.nickname}`, label: t.nickname, at: m.index!, len: w.length });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Is this word / label a club or pro team (or a pro team's city) rather than a person? */
export function isTeamName(s: string, text: string): boolean {
  const n = s
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[-+]?\d+(?:\.\d+)?/g, " ")
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!n) return false;
  const fc = FC_TEXT.test(text) || VIDEO_GAME_TEXT.test(text);
  if (TEAMS.some((t) => clubAliases(t, fc).includes(n) || t.short.toLowerCase() === n)) return true;
  return teamsMatching(n).length > 0;
}

/** Which club/team a side label means ("Barcelona -1.5", "Real Madrid", "Celtics"), as a Mention key. */
export function teamKeyOf(label: string, text: string): string | null {
  const n = label
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s*[-+−–]\s?\d+(?:\.\d+)?\s*$/, "")
    .replace(/[^\p{L}\p{N} ]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!n) return null;
  const fc = FC_TEXT.test(text) || VIDEO_GAME_TEXT.test(text);
  const club = TEAMS.find((t) => clubAliases(t, fc).includes(n) || t.short.toLowerCase() === n);
  if (club) return `fc:${club.id}`;
  const pro = resolveProTeam(n, proTeamsIn(text));
  return pro ? `pro:${pro.nickname}` : null;
}

const OTHER = "\u0000other";
const ME_WORD = /^(i|me|myself|my|mine|i'm|im)$/i;
const OTHER_WORD = /^(he|him|his|he's|hes|she|her|she's|they|them|their|opponent|bro)$/i;
/** Words between a person and their club: "I got barca", "Rishi on the Blaugrana", "TJ's the Red Devils". */
const CLUB_FILLER = new Set(
  "got get gets getting have has had having take takes took taking is am are was were be 's on as the a with playing plays play picked picks pick using uses use manage manages managing control controls controlling running runs run will 'll gonna rocking rocks main mains repping reps going goes went".split(" "),
);

/**
 * Who has which club/team. A mention is claimed by the nearest person before it in the same clause
 * ("I got barca he got madrid", "me (Spurs) vs AJ (Gunners)", "Jordan as the Bianconeri"), skipping
 * filler verbs; "he/his/him" is the other person. When only one is claimed the other team goes to the
 * other person; when none is, teams follow the people in the order both are listed.
 * Returns team key -> person, only for two people and two teams.
 */
export function assignTeams(text: string, mentions: Mention[], people: string[], ctx: { me?: string; resolve: (w: string) => string | null }): Map<string, string> {
  const out = new Map<string, string>();
  const keys = [...new Set(mentions.map((m) => m.key))];
  if (people.length !== 2 || keys.length !== 2) return out;
  const other = (p: string) => people.find((x) => x !== p)!;
  const meIn = ctx.me && people.includes(ctx.me) ? ctx.me : null;
  for (const m of mentions) {
    if (out.has(m.key)) continue;
    const toks = text.slice(0, m.at).split(/\s+/).filter(Boolean);
    let who: string | null = null;
    for (let i = toks.length - 1, seen = 0; i >= 0 && seen < 4; i--, seen++) {
      const tok = toks[i];
      if (/[,;.!?]$/.test(tok)) break; // clause boundary right before the club
      const core = tok.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}']+$/gu, "");
      if (!core) continue;
      const bare = core.replace(/['’]s$/i, "");
      if (ME_WORD.test(core)) who = meIn;
      else if (OTHER_WORD.test(core)) who = meIn ? OTHER : null;
      else if (CLUB_FILLER.has(core.toLowerCase())) continue;
      else {
        const p = ctx.resolve(bare);
        who = p && people.includes(p) ? p : null;
      }
      break;
    }
    if (who === OTHER) who = meIn ? other(meIn) : null;
    if (who && ![...out.values()].includes(who)) out.set(m.key, who);
  }
  if (out.size === 1) {
    const [k, p] = [...out.entries()][0];
    out.set(keys.find((x) => x !== k)!, other(p));
  } else if (out.size === 0) {
    keys.forEach((k, i) => out.set(k, people[i]));
  }
  return out;
}

/** "my 88 rated squad vs his 91" -> { mine: 88, theirs: 91 } (FC Ultimate Team squad ratings). */
export function squadRatings(text: string): { mine: number; theirs: number } | null {
  const R = String.raw`(\d{2})\s*(?:-?\s*(?:rated|ovr|overall|rating))?\s*(?:ut\s+)?(?:squad|team|side|club|lineup)?`;
  const a = new RegExp(String.raw`\bmy\s+${R}\s*(?:vs\.?|v\.?|versus|against)\s+(?:his|her|their|[\p{L}]+['’]s)\s+${R}`, "iu").exec(text);
  if (a) return { mine: Number(a[1]), theirs: Number(a[2]) };
  const b = new RegExp(String.raw`\b(?:his|her|their|[\p{L}]+['’]s)\s+${R}\s*(?:vs\.?|v\.?|versus|against)\s+my\s+${R}`, "iu").exec(text);
  if (b) return { mine: Number(b[2]), theirs: Number(b[1]) };
  return null;
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const logit = (p: number) => Math.log(p / (1 - p));
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * Club strength in a video game: a person drives the team, so the rating gap is a nudge, not the
 * result. Clubs within 2 OVR (the same star band) are even; beyond that 0.04 logit per OVR point,
 * capped at +-0.5 (~62%). Barca 85 vs Madrid 86 -> even; Man City 86 vs Man United 80 -> ~54%.
 */
export function clubEdgeLogit(ovrA: number, ovrB: number): number {
  const d = ovrA - ovrB;
  return clamp(Math.sign(d) * Math.max(0, Math.abs(d) - 2) * 0.04, -0.5, 0.5);
}
/** Stated Ultimate Team squad ratings: 0.08 logit per point, capped at +-0.6 (88 vs 91 -> ~44%). */
export function squadEdgeLogit(mine: number, theirs: number): number {
  return clamp((mine - theirs) * 0.08, -0.6, 0.6);
}
/** "I am better" (1) / "way better" (2): 60% / 70% before anything else. */
export const skillLogit = (strength: number) => (strength === 0 ? 0 : Math.sign(strength) * logit(Math.abs(strength) >= 2 ? 0.7 : 0.6));

/** Goals per side in a friends' FC match between even players (FC games run ~4-5 goals). */
export const FC_GOALS_PER_SIDE = 2.2;

/**
 * The people's match from one logit (A over B, draw-no-bet): win probability, the chance either
 * side wins by `n`+ goals, and who scores first (given a goal), from a Poisson model whose goal
 * rates split the logit (a 2x log-ratio reproduces the draw-no-bet probability closely).
 */
export function peopleMatch(edge: number, by = 2) {
  const lA = FC_GOALS_PER_SIDE * Math.exp(edge / 4);
  const lB = FC_GOALS_PER_SIDE * Math.exp(-edge / 4);
  const s = soccerProbabilities(lA, lB);
  let aBy = 0,
    bBy = 0;
  for (let i = 0; i < s.a.length; i++)
    for (let j = 0; j < s.b.length; j++) {
      if (i - j >= by) aBy += s.a[i] * s.b[j];
      if (j - i >= by) bBy += s.a[i] * s.b[j];
    }
  return { pA: sigmoid(edge), aBy, bBy, firstA: lA / (lA + lB), btts: s.btts };
}

/**
 * Base rates for yes/no events in a friends' FC match. Red cards are uncommon (eval-039: No
 * favored); a model's coin flip on one of these is replaced by the base rate.
 */
export const FC_EVENTS: { re: RegExp; label: string; p: number }[] = [
  { re: /\bred cards?\b|\bsent off\b|\bsending off\b/i, label: "Red card in the game", p: 0.25 },
  { re: /\bpenalt(y|ies)\b|\bpens?\b(?! shootout)/i, label: "Penalty in the game", p: 0.3 },
  { re: /\bown goals?\b/i, label: "Own goal in the game", p: 0.12 },
  { re: /\bhat[- ]?tricks?\b/i, label: "Hat trick in the game", p: 0.2 },
  { re: /\bextra time\b|\bgoes to pens\b|\bpenalty shootout\b/i, label: "Goes past 90 minutes", p: 0.2 },
];
export const fcEvent = (s: string) => FC_EVENTS.find((e) => e.re.test(s)) ?? null;

/** "TJ wins by 2+", "I win by 3 or more", "by 2+": who must win by how many (null if not asked). */
export function winsByAsk(text: string, resolve: (w: string) => string | null): { who: string | null; n: number } | null {
  const m = /\b([\p{L}][\p{L}\p{N}'’.-]*)\s+(?:wins?|winning|beats?\s+\S+)\s+by\s+(\d{1,2})\s*(?:\+|or more|\b)/iu.exec(text);
  if (m) return { who: resolve(m[1].replace(/['’]s$/i, "")), n: Number(m[2]) };
  const b = /\bby\s+(\d{1,2})\s*(?:\+|or more)/i.exec(text);
  return b ? { who: null, n: Number(b[1]) } : null;
}

export const BTTS_ASK = /\b(both teams (?:to )?score|btts)\b/i;
export const FIRST_SCORE = /\bfirst (?:to )?(?:score|scorer|goal)\b|\bscores? first\b|\bopens? the scoring\b/i;
export const WINNER_ASK = /\b(winner|who wins|wins? the (?:game|match)|match result|moneyline|ml|beats?)\b/i;
export const YES_NO_ASK = /\b(yes or no|yes\/no|y\/n|will there be|is there gonna be|any chance of)\b/i;
