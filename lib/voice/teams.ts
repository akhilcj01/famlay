/**
 * Team reading for the rules parser: N against N (2v2 through 10v10), spoken team names and the
 * in-game club or country each team plays as. Pure and client-safe; lib/voice/fallback.ts calls it
 * before it reads the rest of the sentence and takes its sides as given.
 *
 *   readTeams(text, me, pick, isFriend) -> TeamRead | null
 *   gameSize(text)                      -> "3v3" | "5v5" | ... | null
 *
 * What it reads:
 *   lists          "Akhil, AJ and TJ vs Rishi, Rohan and Nihal", "akhil aj and tj versus rishi rohan and nihal"
 *   named teams    "Team RN is Rohan and Nihal", "Rohan and Nihal are team RN", "RN is Rohan and Nihal"
 *                  (after "team RN" was said), "Rohan and Nihal are a team, we're calling them Team RN",
 *                  "we're calling ourselves the Goats"
 *   late teams     "Rohan and Nihal are a team. Roshan and Hitesh are the other team."
 *   in-game teams  "Roshan and Hitesh are Colombia", "RH are playing as Colombia", "we're Argentina",
 *                  "they picked Brazil": attached to the whole side, never a side of their own
 *
 * It answers only when there is a team to speak of (a side with two or more people, or a named
 * team with its people). A plain "A vs B" comes back null and the parser reads it as before.
 */
import { TEAMS, teamByName } from "../odds/teams";
import type { VoiceSide, VoiceTeamLabel } from "./types";

export type TeamRead = {
  /** Two or more sides when the matchup is complete, one when only one team is known so far. */
  sides: VoiceSide[];
  /** In-game clubs or countries, keyed by side label. */
  teams: VoiceTeamLabel[];
  /** People named, in display form (so the rest of the parse matches them in any case). */
  names: string[];
  /** Stretches of the text that define a team or its club: [start, end). */
  spans: [number, number][];
};

/** A person's display name for a word, or null. Supplied by the parser (it owns the name rules). */
export type PickName = (word: string) => string | null;

type Tok = { w: string; l: string; at: number; end: number };
const tokenize = (s: string): Tok[] => [...s.matchAll(/[\p{L}\p{N}_]+(?:['’.\-/][\p{L}\p{N}_]+)*|[,;:!?.&+]/gu)].map((m) => ({ w: m[0], l: m[0].toLowerCase().replace(/’/g, "'"), at: m.index!, end: m.index! + m[0].length }));

const COUNT: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11 };
const COUNT_RE = String.raw`(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven)`;
const count = (s: string): number | null => (/^\d+$/.test(s) ? Number(s) : (COUNT[s.toLowerCase()] ?? null));

/** "3v3", "5 v 5", "four on four", "3 versus 3", "5 a side": the format, or null. */
export function gameSize(text: string): string | null {
  const m = new RegExp(String.raw`(?<![\p{L}\p{N}.])${COUNT_RE}\s*-?\s*(v\.?|vs\.?|versus|on)\s*-?\s*${COUNT_RE}(?![\p{L}\p{N}])(?!\s*(?:%|percent|points?\b|goals?\b|of\b|to\b|times\b|games\b))`, "iu").exec(text);
  if (m) {
    const a = count(m[1]);
    const b = count(m[3]);
    const even = a === b;
    if (a && b && a <= 11 && b <= 11 && (even || /^v/i.test(m[2]))) return `${a}v${b}`;
  }
  const side = new RegExp(String.raw`(?<![\p{L}\p{N}.])${COUNT_RE}[\s-]+a[\s-]+side\b`, "iu").exec(text);
  const n = side ? count(side[1]) : null;
  return n && n <= 11 ? `${n}v${n}` : null;
}

const JOIN = new Set(["and", "&", "+", "plus"]);
const VS = /^(vs|v|versus|verse|verses|against)$/;
const WEAK_VS = /^(playing|play|plays|facing|face|faces)$/;
const AUX = /^(are|is|will|be|were|was|going|go|up)$/;
/** After a list, these keep reading it as a list ("... and Nihal in FIFA"), anything else may be its verb. */
const LIST_TAIL = /^(in|at|on|for|to|tonight|today|tomorrow|playing|game|games|first|best|1v1|2v2|3v3|4v4|5v5|vs|v|versus|against|fifa|fc|basketball|hoops|are|as|team)$/;
const REF_SKIP = new Set("is are was were vs v versus against and or with for the a an of to in on at that this who wins win will be has have had up name names game games sport sports rating ratings strength".split(" "));
const COPULA_F = new Set(["is", "are", "has", "have", "with", "will", "be", ":", ",", "includes", "got", "of", "consists"]);
const COPULA_B = new Set(["are", "is", "am", "on", "as", "called", "named", "be", "will", ",", "aka", "for", "in"]);
const NAMING = new Set(", we're we are they're they calling call called them us ourselves themselves it named aka and so known as name is that's thats let's lets".split(" "));
const SENTENCE_END = /^[.;!?]$/;

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const eq = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
/** "Team RN" for initials (typed in capitals, or a short word with no vowel), "Team Red" for a word. */
const teamLabel = (word: string) => `Team ${word.length <= 3 && (word === word.toUpperCase() || !/[aeiou]/i.test(word)) ? word.toUpperCase() : cap(word)}`;

/** "A + B", user first; long rosters are shortened so the label fits a ticket row. */
export function rosterLabel(members: string[]): string {
  const full = members.join(" + ");
  return full.length <= 44 || members.length < 3 ? full : `${members[0]} + ${members.length - 1} more`;
}

type Team = { key: string | null; label: string | null; members: string[] };

export function readTeams(text: string, me: string, pick: PickName, isFriend: (word: string) => boolean = () => false, opts: { /** A video game: "we're the Lakers" names what a team plays as even though no table lists it. */ videoGame?: boolean } = {}): TeamRead | null {
  const toks = tokenize(text);
  if (toks.length < 3) return null;
  const isWord = (t: Tok | undefined): t is Tok => Boolean(t && /^[\p{L}\p{N}_]/u.test(t.w));
  const used = new Map<number, Team>();
  const spans: [number, number][] = [];
  const teams: Team[] = [];

  /** An exact country or club name starting at token i (never a nickname: "Paris" can be a person). */
  const exactClub = (i: number): boolean => {
    for (let k = 3; k >= 1; k--) {
      const ws = toks.slice(i, i + k);
      if (ws.length < k || !ws.every(isWord)) continue;
      const said = ws.map((t) => t.l).join(" ");
      if (TEAMS.some((t) => t.name.toLowerCase() === said || t.id.replace(/-/g, " ") === said)) return true;
    }
    return false;
  };
  const person = (i: number): string | null => {
    const t = toks[i];
    if (!isWord(t) || t.l === "team") return null;
    if (!isFriend(t.w) && exactClub(i)) return null;
    // "my brother Ben", "uncle Rick": the relation is a title for the name that follows, not a second person.
    if (/^(?:brother|sister|dad|mom|mum|father|mother|uncle|aunt|auntie|cousin|grandpa|grandma|buddy|friend|roommate|coach|boss|neighbor|coworker|wife|husband|girlfriend|boyfriend)$/.test(t.l) && toks[i + 1] && isWord(toks[i + 1]) && !JOIN.has(toks[i + 1].l) && pick(toks[i + 1].w)) return null;
    // "We're playing Kemps", "a game called Blitz": the word after these is the game, not a player.
    if (!isFriend(t.w) && toks[i - 1] && /^(?:playing|play|plays|played|called|named|of)$/.test(toks[i - 1].l) && JOIN.has(toks[i + 1]?.l ?? "") === false && toks[i + 1]?.l !== "vs") return null;
    return pick(t.w);
  };

  /** Names from token i onward: "A, B and C", "A and B", "a b and c" (speech drops the commas). */
  const listFwd = (i: number, exclude: string[] = []): { names: string[]; next: number } => {
    const names: string[] = [];
    let j = i;
    let closed = false; // an "and" item ends the list (another "and" may still follow)
    for (;;) {
      const p = used.has(j) ? null : person(j);
      if (!p || names.some((x) => eq(x, p)) || exclude.some((x) => eq(x, p))) break;
      names.push(p);
      j++;
      const t = toks[j];
      if (!t) break;
      if (JOIN.has(t.l) && person(j + 1)) {
        j++;
        closed = true;
        continue;
      }
      if (closed) break;
      if (t.l === "," && toks[j + 1] && JOIN.has(toks[j + 1].l) && person(j + 2)) {
        j += 2;
        closed = true;
        continue;
      }
      const item = t.l === "," ? j + 1 : j;
      if (!person(item)) break;
      // A further item with no "and" must itself be followed by more list, the end, or a preposition.
      const after = toks[item + 1];
      const listy = !after || SENTENCE_END.test(after.l) || after.l === "," || JOIN.has(after.l) || LIST_TAIL.test(after.l) || Boolean(person(item + 1));
      if (!listy) break;
      j = item;
    }
    return { names, next: j };
  };

  /** Names ending at token i, read backward: "A, B and C" from C. */
  const listBack = (i: number): { names: string[]; start: number } => {
    const names: string[] = [];
    let j = i;
    let start = i + 1;
    let ands = true; // "and" joins come last in a list, so they are met first going backward
    for (;;) {
      const p = used.has(j) ? null : person(j);
      if (!p || names.some((x) => eq(x, p))) break;
      names.unshift(p);
      start = j;
      const prev = toks[j - 1];
      if (!prev) break;
      if (JOIN.has(prev.l)) {
        if (!ands) break;
        j -= toks[j - 2]?.l === "," ? 3 : 2;
        continue;
      }
      ands = false;
      if (prev.l === ",") j -= 2;
      else j -= 1;
    }
    return { names, start };
  };

  const refAt = (i: number): { key: string; label: string; next: number } | null => {
    if (toks[i]?.l !== "team") return null;
    const t = toks[i + 1];
    if (!isWord(t) || REF_SKIP.has(t.l)) return null;
    return { key: t.l.replace(/'s$/, ""), label: teamLabel(t.w.replace(/['’]s$/i, "")), next: i + 2 };
  };
  const keys = new Map<string, string>();
  toks.forEach((_, i) => {
    const r = refAt(i);
    if (r) keys.set(r.key, r.label);
  });
  const bareKeyAt = (i: number): { key: string; label: string; next: number } | null => {
    const t = toks[i];
    if (!isWord(t) || toks[i - 1]?.l === "team") return null;
    const label = keys.get(t.l);
    return label ? { key: t.l, label, next: i + 1 } : null;
  };

  const teamOfPeople = (names: string[]): Team | "clash" | null => {
    const hits = teams.filter((t) => t.members.some((m) => names.some((n) => eq(n, m))));
    if (hits.length > 1) return "clash";
    return hits[0] ?? null;
  };
  const define = (key: string | null, label: string | null, names: string[]): Team | null => {
    let team = (key ? teams.find((t) => t.key === key) : null) ?? null;
    const byPeople = names.length ? teamOfPeople(names) : null;
    if (byPeople === "clash") return null;
    if (team && byPeople && byPeople !== team) {
      // The same people were listed before the name was given: fold the two together.
      if (team.members.length) return null;
      teams.splice(teams.indexOf(team), 1);
      byPeople.key = team.key;
      byPeople.label = team.label ?? label;
      team = byPeople;
    }
    team ??= byPeople;
    if (!team) {
      team = { key, label, members: [] };
      teams.push(team);
    }
    if (key && !team.key) team.key = key;
    if (label && !team.label) team.label = label;
    for (const n of names) if (!team.members.some((m) => eq(m, n))) team.members.push(n);
    return team;
  };
  const mark = (from: number, to: number, team: Team) => {
    for (let k = from; k < to; k++) used.set(k, team);
    if (toks[from] && toks[to - 1]) spans.push([toks[from].at, toks[to - 1].end]);
  };

  // ---- 1. definitions, left to right ----
  let pending: { team: Team; endTok: number } | null = null;
  const sameSentence = (from: number, to: number) => !toks.slice(from, to).some((t) => SENTENCE_END.test(t.l));
  for (let i = 0; i < toks.length; i++) {
    if (used.has(i)) continue;
    const ref = refAt(i) ?? bareKeyAt(i);
    if (ref) {
      const named = toks[i].l === "team";
      // "team RN is Rohan and Nihal", "RN: Rohan, Nihal"
      let j = ref.next;
      let cop = 0;
      let verb = false;
      while (cop < 3 && toks[j] && COPULA_F.has(toks[j].l)) {
        if (/^(is|are|has|have|:)$/.test(toks[j].l)) verb = true;
        j++;
        cop++;
      }
      const fwd = !named && !verb ? { names: [], next: j } : listFwd(j);
      if (fwd.names.length >= 2 || (fwd.names.length === 1 && verb)) {
        const team = define(ref.key, ref.label, fwd.names);
        if (team) {
          mark(i, fwd.next, team);
          i = fwd.next - 1;
          pending = null;
        }
        continue;
      }
      if (!named) continue;
      // "Rohan and Nihal are team RN", "Rohan and Nihal on team RN"
      let b = i - 1;
      let back = 0;
      let linked = false;
      while (back < 3 && toks[b] && COPULA_B.has(toks[b].l)) {
        if (toks[b].l !== ",") linked = true;
        b--;
        back++;
      }
      // "... versus Roshan and Hitesh, team RN and team RH" lists both teams' names: neither is an apposition.
      const listing = (toks[ref.next] && JOIN.has(toks[ref.next].l) && refAt(ref.next + 1) != null) || (toks[i - 1] && JOIN.has(toks[i - 1].l) && toks[i - 3]?.l === "team");
      const lb = !listing && toks[b] && !VS.test(toks[b].l) ? listBack(b) : { names: [], start: b + 1 };
      if (lb.names.length >= 2 || (lb.names.length === 1 && linked)) {
        const team = define(ref.key, ref.label, lb.names);
        if (team) mark(lb.start, ref.next, team);
        continue;
      }
      // "... are the other team, Team RH", "... are a team, we're calling them team RN"
      const between = pending ? toks.slice(pending.endTok, i) : [];
      const hasMe = Boolean(pending?.team.members.some((m) => eq(m, me)));
      // "we're calling ourselves ..." names the speaker's team, "they're ..." the other one.
      const whose = between.some((t) => /^(we|we're|us|ourselves)$/.test(t.l)) ? hasMe : between.some((t) => /^(they|they're|them|themselves)$/.test(t.l)) ? !hasMe : true;
      if (pending && whose && !pending.team.label && sameSentence(pending.endTok, i) && between.every((t) => NAMING.has(t.l))) {
        pending.team.key = ref.key;
        pending.team.label = ref.label;
        mark(pending.endTok, ref.next, pending.team);
        pending = null;
      }
      continue;
    }
    if (!person(i)) continue;
    const list = listFwd(i);
    const lastTok = toks[list.next - 1];
    const rest = text.slice(lastTok.end);
    if (list.names.length >= 2) {
      // "Rohan and Nihal are a team", "... are on the other team", "... are partners"
      const cue = /^\s*,?\s*(?:(?:are|is|will be|were|both|playing|play)\s+)*(?:(?:on|in|as)\s+)?(?:(?:(?:a|one|the other|another|the first|the second|the same|the opposing)\s+)(?:team|side)\b|(?:team|side)\s+(?:one|two|1|2)\b|on the other(?:\s+one)?\b(?!\s+(?:hand|day|end))|teammates\b|partners\b|together\b|paired(?: up)?\b|teamed up\b|teaming up\b)/i.exec(rest);
      if (cue) {
        const team = define(null, null, list.names);
        if (team) {
          const cueEnd = lastTok.end + cue[0].length;
          let endTok = list.next;
          while (toks[endTok] && toks[endTok].at < cueEnd) endTok++;
          mark(i, endTok, team);
          pending = { team, endTok };
          // "... we're calling them the Goats"
          const tail = /^\s*(?:,|and|so)?\s*(?:(?:we(?:'re| are)?|they(?:'re| are)?|let'?s|i'?m)\s+)?(?:call(?:ed|ing)?|named?|aka|known as|go(?:ing)? by)\s+(?:them|us|ourselves|themselves|it|that)?\s*(the\s+)?((?!team\b)\p{Lu}[\p{L}\p{N}']*(?:\s+\p{Lu}[\p{L}\p{N}']*){0,2})/iu.exec(text.slice(cueEnd));
          if (tail && /^\p{Lu}/u.test(tail[2]) && !team.label) {
            team.label = `${tail[1] ? "The " : ""}${tail[2]}`.slice(0, 40);
            pending = null;
          }
          i = endTok - 1;
          continue;
        }
      }
    } else {
      // "Rohan is paired with Nihal", "I'm teamed up with Sam"
      const pair = /^\s*(?:(?:is|am|are)\s+)?(?:paired(?: up)?|teamed up|teaming up|partnered|partnering|on a team|on the same team|teammates)\s+with\s+/i.exec(rest);
      if (pair) {
        const from = toks.findIndex((t) => t.at >= lastTok.end + pair[0].length);
        const mates = from >= 0 ? listFwd(from, list.names) : { names: [], next: from };
        if (mates.names.length) {
          const team = define(null, null, [...list.names, ...mates.names]);
          if (team) {
            mark(i, mates.next, team);
            pending = { team, endTok: mates.next };
            i = mates.next - 1;
            continue;
          }
        }
      }
    }
    i = Math.max(i, list.next - 1);
  }

  // ---- 2. the matchup ----
  type Operand = { team?: Team; ref?: { key: string; label: string }; names?: string[] };
  const operandBack = (j: number): Operand | null => {
    const t = toks[j];
    if (!isWord(t)) return null;
    if (used.has(j)) return { team: used.get(j)! };
    const ref = toks[j - 1]?.l === "team" ? refAt(j - 1) : bareKeyAt(j);
    if (ref) return { ref };
    const lb = listBack(j);
    return lb.names.length ? { names: lb.names } : null;
  };
  const operandFwd = (j: number, exclude: string[]): Operand | null => {
    if (!isWord(toks[j])) return null;
    if (used.has(j)) return { team: used.get(j)! };
    const ref = refAt(j) ?? bareKeyAt(j);
    if (ref) return { ref };
    const lf = listFwd(j, exclude);
    return lf.names.length ? { names: lf.names } : null;
  };
  const resolve = (o: Operand): Team | null => {
    if (o.team) return o.team;
    if (o.ref) return teams.find((t) => t.key === o.ref!.key) ?? define(o.ref.key, o.ref.label, []);
    const hit = teamOfPeople(o.names!);
    if (hit === "clash") return null;
    return hit ? define(hit.key, hit.label, o.names!) : define(null, null, o.names!);
  };
  let matchup: Team[] | null = null;
  for (let i = 1; i < toks.length - 1 && !matchup; i++) {
    const strong = VS.test(toks[i].l);
    if (!strong && !WEAK_VS.test(toks[i].l)) continue;
    if (count(toks[i - 1].l) != null && count(toks[i + 1].l) != null) continue; // "5 v 5"
    let j = i - 1;
    while (j >= 0 && AUX.test(toks[j].l)) j--;
    const L = operandBack(j);
    if (!L) continue;
    const R = operandFwd(i + 1, L.names ?? L.team?.members ?? []);
    if (!R) continue;
    const size = (o: Operand) => o.names?.length ?? (o.team ? Math.max(2, o.team.members.length) : 0);
    const teamish = size(L) >= 2 || size(R) >= 2 || Boolean((L.ref && teams.some((t) => t.key === L.ref!.key && t.members.length)) || (R.ref && teams.some((t) => t.key === R.ref!.key && t.members.length)));
    if (!teamish || (!strong && !(L.names && R.names))) continue;
    const before = teams.length;
    const a = resolve(L);
    const b = a ? resolve(R) : null;
    if (a && b && a !== b) matchup = [a, b];
    else teams.length = Math.min(teams.length, before);
  }

  // "we're calling ourselves the Goats", "call them the Bricks"
  const NAME = String.raw`(team\s+[\p{L}\p{N}]+|(?:the\s+)?\p{Lu}[\p{L}\p{N}']*(?:\s+\p{Lu}[\p{L}\p{N}']*){0,2})`;
  const ours = new RegExp(String.raw`\b(?:we(?:'re| are) calling ourselves|we call ourselves|call us|we go by|our team is called|our team name is|our name is|we(?:'re| are) called)\s+${NAME}`, "iu").exec(text) ?? /\b(?:we(?:'re| are)|our team is)\s+(team\s+[\p{L}\p{N}]+)/iu.exec(text);
  const theirs = new RegExp(String.raw`\b(?:they(?:'re| are) calling themselves|they call themselves|call them|they go by|their team is called|their team name is|they(?:'re| are) called)\s+${NAME}`, "iu").exec(text) ?? /\b(?:they(?:'re| are)|the other team is|the others are)\s+(team\s+[\p{L}\p{N}]+)/iu.exec(text);
  const spokenName = (raw: string) => {
    const t = /^team\s+(\S+)/i.exec(raw);
    if (t) return teamLabel(t[1]);
    return raw.replace(/^the\s+/i, "The ").slice(0, 40);
  };

  let chosen = matchup ?? teams.filter((t) => t.members.length || t.label);
  if (!matchup && chosen.length > 8) chosen = chosen.slice(0, 8);
  if (!chosen.length) return null;
  const everyone = chosen.flatMap((t) => t.members);
  if (everyone.some((p, i) => everyone.findIndex((x) => eq(x, p)) !== i)) return null;
  if (!chosen.some((t) => t.members.length >= 2 || (t.label && t.members.length >= 1))) return null;

  const mine = chosen.find((t) => t.members.some((m) => eq(m, me))) ?? null;
  if (ours && mine && !mine.label) mine.label = spokenName(ours[1]);
  if (theirs && mine && chosen.length === 2) {
    const other = chosen.find((t) => t !== mine)!;
    if (!other.label) other.label = spokenName(theirs[1]);
  }

  const ordered = (t: Team) => (t.members.some((m) => eq(m, me)) ? [me, ...t.members.filter((m) => !eq(m, me))] : t.members);
  const sideFor = new Map<Team, VoiceSide>();
  for (const t of chosen) {
    const members = ordered(t).slice(0, 12);
    const label = (t.label ?? rosterLabel(members)).slice(0, 80);
    sideFor.set(t, members.length >= 2 || (t.label && members.length === 1) ? { label, members } : { label });
  }
  const sides = chosen.map((t) => sideFor.get(t)!);
  if (sides.some((s, i) => sides.findIndex((x) => eq(x.label, s.label)) !== i)) return null;

  // ---- 3. in-game teams ----
  const clubs: VoiceTeamLabel[] = [];
  const clubAt = (i: number, explicit: boolean): { label: string; next: number } | null => {
    for (let k = 3; k >= 1; k--) {
      const ws = toks.slice(i, i + k);
      if (ws.length < k || !ws.every(isWord)) continue;
      const said = ws.map((t) => t.w).join(" ");
      if (k === 1 && isFriend(said)) continue;
      const lower = said.toLowerCase();
      const exact = TEAMS.some((t) => t.name.toLowerCase() === lower || t.id.replace(/-/g, " ") === lower);
      // A nickname ("City", "Real") needs a capital or an explicit "playing as"; a short code needs capitals.
      if (!exact && !explicit && !/^\p{Lu}/u.test(said)) continue;
      if (teamByName(said) && !(k === 1 && said.length <= 3 && said !== said.toUpperCase())) return { label: ws.map((t) => (t.w.length <= 3 && t.w === t.w.toUpperCase() ? t.w : cap(t.w))).join(" "), next: i + k };
    }
    // A name the ratings table does not have still counts after "playing as" / "picked".
    const t = toks[i];
    if (explicit && isWord(t) && /^\p{Lu}/u.test(t.w) && !isFriend(t.w) && !everyone.some((p) => eq(p, t.w))) {
      const two = isWord(toks[i + 1]) && /^\p{Lu}/u.test(toks[i + 1].w) && !everyone.some((p) => eq(p, toks[i + 1].w));
      return { label: two ? `${t.w} ${toks[i + 1].w}` : t.w, next: i + (two ? 2 : 1) };
    }
    return null;
  };
  const WEAK_LINK = /^(is|are|am|be|will|got|gets|has|have|with|playing|play|plays|going|went)$/;
  const STRONG_LINK = /^(as|picked|pick|picks|chose|choose|took|take|takes|using|use|uses|selected|select|mains|main)$/;
  const WE = /^(we|we're|we'll|i|i'm|i'll|us|our|my)$/;
  const THEY = /^(they|they're|they'll|them|their|he|he's|she|she's|his|her)$/;
  let lastSide: VoiceSide | null = null;
  const otherThan = (s: VoiceSide | null) => (s && sides.length === 2 ? sides.find((x) => x !== s) ?? null : null);
  const mySide = mine ? sideFor.get(mine)! : null;
  for (let i = 1; i < toks.length; i++) {
    // Walk back over "the" and the linking words to whoever this is said of.
    let j = i - 1;
    if (toks[j]?.l === "the") j--;
    let strong = false;
    let linked = false;
    let steps = 0;
    while (j >= 0 && steps < 4 && (WEAK_LINK.test(toks[j].l) || STRONG_LINK.test(toks[j].l))) {
      if (STRONG_LINK.test(toks[j].l)) strong = true;
      linked = true;
      j--;
      steps++;
    }
    const subj = toks[j];
    if (!subj) continue;
    const contraction = /^(we're|they're|i'm|he's|she's)$/.test(subj.l);
    if (!linked && !contraction) continue;
    const club = clubAt(i, strong || Boolean(opts.videoGame && toks[i - 1]?.l === "the"));
    if (!club) continue;
    let side: VoiceSide | null = null;
    let from = j;
    if (WE.test(subj.l)) side = mySide;
    else if (THEY.test(subj.l)) side = otherThan(mySide) ?? otherThan(lastSide);
    else if (subj.l === "team" && toks[j - 1]) {
      side = /^(our|my)$/.test(toks[j - 1].l) ? mySide : /^(other|their|his|her)$/.test(toks[j - 1].l) ? otherThan(mySide) ?? otherThan(lastSide) : null;
      from = j - 1;
    } else {
      const ref = toks[j - 1]?.l === "team" ? refAt(j - 1) : bareKeyAt(j);
      const team = ref ? chosen.find((t) => t.key === ref.key) : null;
      if (team) {
        side = sideFor.get(team)!;
        from = toks[j - 1]?.l === "team" ? j - 1 : j;
      } else if (used.has(j) && chosen.includes(used.get(j)!)) {
        side = sideFor.get(used.get(j)!)!;
      } else {
        const who = person(j) ?? pick(subj.w);
        const t = who ? chosen.find((x) => x.members.some((m) => eq(m, who))) : null;
        if (t) {
          side = sideFor.get(t)!;
          from = Math.min(j, listBackStart(j));
        }
      }
    }
    if (!side) continue;
    lastSide = side;
    if (!clubs.some((c) => eq(c.side, side!.label))) clubs.push({ side: side.label, label: club.label.slice(0, 60) });
    if (toks[from]) spans.push([toks[from].at, toks[club.next - 1].end]);
    i = club.next - 1;
  }
  function listBackStart(j: number): number {
    // The whole "Roshan and Hitesh" before "are Colombia", even where a definition already used it.
    let k = j;
    while (k - 2 >= 0 && (JOIN.has(toks[k - 1].l) || toks[k - 1].l === ",") && isWord(toks[k - 2]) && pick(toks[k - 2].w)) k -= 2;
    return k;
  }

  // "We're calling them team RN and team RH": a team name that is its members' initials names that
  // side even when nobody said which is which.
  const sortKey = (x: string) => [...x.toLowerCase()].sort().join("");
  for (const m of text.matchAll(/\bteam\s+([\p{L}]{2,6})\b/giu)) {
    const said = m[1];
    const hit = sides.filter((sd) => (sd.members?.length ?? 0) === said.length && sd.label === (sd.members ?? []).join(" + ") && sortKey((sd.members ?? []).map((x) => x[0]).join("")) === sortKey(said));
    if (hit.length !== 1 || sides.some((sd) => eq(sd.label, teamLabel(said)))) continue;
    const old = hit[0].label;
    hit[0].label = teamLabel(said);
    for (const c of clubs) if (eq(c.side, old)) c.side = hit[0].label;
  }
  return { sides, teams: clubs, names: [...new Set(everyone)], spans };
}
