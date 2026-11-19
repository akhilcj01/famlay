import "server-only";
import { allowedLately, defenceTable, valueOf } from "@/lib/sports/box-read";
import { nextGameFor } from "@/lib/sports/feed";
import { POSITION_NAMES } from "@/lib/sports/roster";
import { slateContext } from "./prop-model";
import { teamIn } from "./slate-scope";
import { isTeamWord } from "@/lib/sports/game";

/**
 * "How many rebounds do centers get against the Jazz", "does Phoenix give up a lot of points to bigs",
 * "how do the Lakers defend point guards": what a team gives up to a position, from every stored box
 * score this season, against the league's average and its rank, with what it has been lately and the
 * biggest recent games against it.
 */
export type DefenceAsk = { team: string; positions: string[]; stats: string[] };

const POSITIONS: [RegExp, string[]][] = [
  [/\b(point guards?|pgs?|1s|ones)\b/, ["PG"]],
  [/\b(shooting guards?|sgs?|2s|twos)\b/, ["SG"]],
  [/\b(small forwards?|sfs?|3s|wings?)\b/, ["SF"]],
  [/\b(power forwards?|pfs?|4s|fours)\b/, ["PF"]],
  [/\b(centers?|centres?|bigs?|big m[ae]n|5s|fives|posts?)\b/, ["C"]],
  [/\bguards?\b/, ["PG", "SG"]],
  [/\bforwards?\b/, ["SF", "PF"]],
];
const STAT_WORDS: [RegExp, string][] = [
  [/\b(points?|pts|scor\w*|buckets)\b/, "points"],
  [/\b(rebounds?|boards|rebs?|rebounding)\b/, "rebounds"],
  [/\b(assists?|dimes|asts?)\b/, "assists"],
  [/\b(threes|3s|three pointers|3 pointers|from three)\b/, "threes"],
  [/\b(blocks?)\b/, "blocks"],
  [/\b(steals?)\b/, "steals"],
];
const ASKS = /\b(allow\w*|give up|gives up|giving up|gave up|against|vs\.?|versus|defen[cs]e|defend\w*|guard(?:s|ed|ing)?|let|lets|letting|stop\w*|contain\w*|bad at|good at|weak|soft|tough|by the|on the)\b/;

/** The position words in a sentence, or none. */
export function positionsSaid(said: string): string[] {
  const t = said.toLowerCase();
  for (const [re, pos] of POSITIONS) if (re.test(t)) return pos;
  return [];
}

/** A question about what a team gives up to a position, read from the words. Null when it is not one. */
export function defenceAsk(said: string): DefenceAsk | null {
  // "Agaisnt", "aginst", "agianst": however it is typed, it is "against".
  const t = said.toLowerCase().replace(/[’']/g, "").replace(/\bag[a-z]{3,6}\b/g, (w) => (near(w, "against") ? "against" : w));
  const positions = positionsSaid(t);
  if (!positions.length || !ASKS.test(t)) return null;
  // A player's own line ("Kessler 10 rebounds against the jazz") is not this.
  if (/\b\d+(?:\.\d)?\s*\+?\s*(?:points|rebounds|assists|threes)\b/.test(t)) return null;
  const stats = STAT_WORDS.filter(([re]) => re.test(t)).map(([, s]) => s);
  // The team: after "against/vs/do/does/the", or before "allow/give up".
  // The team: its place or nickname words as said ("the knicks", "utah", "golden state"), else the words around "against" or "allow".
  const words = t.replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  let run: string[] = [];
  for (const w of words) {
    if (isTeamWord(w) && !/^(?:small|point|power|shooting|centers?|guards?|forwards?|bigs?)$/.test(w)) run.push(w);
    else if (run.length) break;
  }
  const m =
    /\b(?:against|vs\.?|versus|by)\s+(?:the\s+)?([a-z0-9 ]{3,24}?)(?=\s+(?:tonight|today|this|in|at|on|so far|lately)\b|\s*[?.!,]|$)/.exec(t) ??
    /\b(?:do|does|did|will|would|the|is|are)\s+(?:the\s+)?([a-z0-9]{3,20}(?: [a-z0-9]{3,20})?)\s+(?=allow|give|gave|giving|defend|guard|let|bad|good)/.exec(t);
  const team = (run.length ? run.join(" ") : m?.[1])?.replace(/\b(the|a|lot|lots|alot|many|much|how|what|centers?|guards?|forwards?|bigs?)\b/g, "").trim();
  if (!team || team.length < 3) return null;
  return { team, positions, stats: stats.length ? stats : ["points", "rebounds", "assists"] };
}

/** Two words a slip or two apart ("agaisnt" and "against"). */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 2) return false;
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return d[b.length] <= 2;
}

/** "Nov 9", on the East Coast's calendar, where the games are dated. */
const dayOf = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" }).format(new Date(t)) : iso.slice(0, 10);
};

const ord = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");

/** The answer, in plain lines. Null when the team cannot be found. */
export async function defenceFacts(ask: DefenceAsk, now = Date.now()): Promise<{ team: string; lines: string[] } | null> {
  // A basketball team: "denver" is the Nuggets here, not the Broncos.
  const match = (await nextGameFor(`${ask.team} nba`, now).catch(() => null)) ?? (await nextGameFor(ask.team, now).catch(() => null));
  const g = match?.game;
  if (!g || !/basketball/.test(g.league)) return null;
  const side = [g.home, g.away].find((x) => teamIn(ask.team, [x.name, x.location, x.mascot, x.short].filter(Boolean))) ?? (match.home ? g.home : g.away);
  const ctx = await slateContext("nba", now);
  if (!ctx.rows.length) return null;
  const lines: string[] = [];
  for (const pos of ask.positions) {
    const who = POSITION_NAMES[pos] ?? pos;
    for (const stat of ask.stats) {
      const table = defenceTable(ctx.rows, stat, pos);
      const a = table.get(side.abbr);
      if (!a) continue;
      const league = Math.round(([...table.values()].reduce((x, y) => x + y.perGame, 0) / table.size) * 10) / 10;
      const most = a.of - a.rank + 1;
      const soft = a.perGame > league;
      const lately = allowedLately(ctx.rows, side.abbr, stat, pos);
      lines.push(`Opposing ${who} average ${a.perGame} ${stat} a game against the ${side.name}, against the league's ${league}: ${soft ? `${most}${ord(most)} most` : `${a.rank}${ord(a.rank)} fewest`} of ${a.of} teams${lately ? `. Over their last ${lately.games} games it is ${lately.perGame}` : ""} (${a.games} games this season).`);
    }
    // The biggest recent nights against them at that position, so the numbers have names.
    const stat = ask.stats[0];
    const recent = ctx.rows
      .filter((r) => r.opp === side.abbr && r.pos === pos)
      .slice(0, 40)
      .map((r) => ({ r, v: valueOf(r.stats, stat) ?? 0 }))
      .sort((x, y) => y.v - x.v)
      .slice(0, 3);
    if (recent.length) lines.push(`Biggest recent ${stat} games by ${who} against them: ${recent.map(({ r, v }) => `${r.name} ${v} (${r.team}, ${dayOf(r.date)})`).join(", ")}.`);
  }
  if (!lines.length) return null;
  const other = side === g.home ? g.away : g.home;
  lines.push(`The ${side.name} play ${side === g.home ? "the" : "at"} ${other.name} next${g.state === "in" ? " (under way now)" : ""}.`);
  return { team: side.name, lines };
}
