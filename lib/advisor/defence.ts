import "server-only";
import { allowedLately, defenceTable, valueOf } from "@/lib/sports/box-read";
import { nextGameFor, slateOn } from "@/lib/sports/feed";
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
  // Football first: "tight ends" and "wide receivers" are never basketball.
  [/\b(tight ends?|tes?)\b/, ["TE"]],
  [/\b(wide receivers?|wideouts?|wrs?|receivers?)\b/, ["WR"]],
  [/\b(running backs?|rbs?|backs|tailbacks?)\b/, ["RB"]],
  [/\b(quarterbacks?|qbs?)\b/, ["QB"]],
  [/\b(point guards?|pgs?|1s|ones)\b/, ["PG"]],
  [/\b(shooting guards?|sgs?|2s|twos)\b/, ["SG"]],
  [/\b(small forwards?|sfs?|3s|wings?)\b/, ["SF"]],
  [/\b(power forwards?|pfs?|4s|fours)\b/, ["PF"]],
  [/\b(centers?|centres?|bigs?|big m[ae]n|5s|fives|posts?)\b/, ["C"]],
  [/\bguards?\b/, ["PG", "SG"]],
  [/\bforwards?\b/, ["SF", "PF"]],
];
const STAT_WORDS: [RegExp, string][] = [
  [/\b(receiving yards?|rec yards|yards receiving)\b/, "recYards"],
  [/\b(rushing yards?|rush yards|yards rushing|on the ground)\b/, "rushYards"],
  [/\b(passing yards?|pass yards|yards passing|through the air)\b/, "passYards"],
  [/\b(receptions?|catches)\b/, "receptions"],
  [/\b(touchdowns?|tds?)\b/, "touchdowns"],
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
    if (isTeamWord(w) && !/^(?:small|point|power|shooting|centers?|guards?|forwards?|bigs?|tight|ends?|wide|receivers?|running|backs?|quarterbacks?)$/.test(w)) run.push(w);
    else if (run.length) break;
  }
  const m =
    /\b(?:against|vs\.?|versus|by)\s+(?:the\s+)?([a-z0-9 ]{3,24}?)(?=\s+(?:tonight|today|this|in|at|on|so far|lately)\b|\s*[?.!,]|$)/.exec(t) ??
    /\b(?:do|does|did|will|would|the|is|are)\s+(?:the\s+)?([a-z0-9]{3,20}(?: [a-z0-9]{3,20})?)\s+(?=allow|give|gave|giving|defend|guard|let|bad|good)/.exec(t);
  const team = (run.length ? run.join(" ") : m?.[1])?.replace(/\b(the|a|lot|lots|alot|many|much|how|what|centers?|guards?|forwards?|bigs?|tight|ends?|wide|receivers?|running|backs?|quarterbacks?)\b/g, "").trim();
  if (!team || team.length < 3) return null;
  return { team, positions, stats: statsFor(positions, stats) };
}

/** A football position's own numbers ("tight ends": catches and receiving yards), else basketball's big three. */
export const FOOTBALL_POSITIONS = new Set(["QB", "RB", "WR", "TE"]);
export function defaultStats(positions: string[]): string[] {
  const p = positions[0];
  return p === "QB" ? ["passYards", "passTds"] : p === "RB" ? ["rushYards", "receptions"] : p === "WR" || p === "TE" ? ["receptions", "recYards"] : ["points", "rebounds", "assists"];
}
const FOOTBALL_STATS = new Set(["receptions", "recYards", "rushYards", "passYards", "passTds", "touchdowns"]);
const BASKETBALL_STATS = new Set(["points", "rebounds", "assists", "threes", "blocks", "steals"]);
/** Only the stats the positions' sport keeps ("points" for a tight end is dropped), else that position's own numbers. */
export function statsFor(positions: string[], stats: string[]): string[] {
  const keep = positions.some((p) => FOOTBALL_POSITIONS.has(p)) ? FOOTBALL_STATS : BASKETBALL_STATS;
  const fit = [...new Set(stats.filter((s) => keep.has(s)))];
  return fit.length ? fit : defaultStats(positions);
}
const STAT_SAID: Record<string, string> = { recYards: "receiving yards", rushYards: "rushing yards", passYards: "passing yards", passTds: "passing touchdowns" };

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
  // The positions say the sport: "denver" is the Nuggets for centers and the Broncos for tight ends.
  const football = ask.positions.some((p) => FOOTBALL_POSITIONS.has(p));
  const sport = football ? "nfl" : "nba";
  const names = (x: { name: string; location?: string | null; mascot?: string | null; short?: string | null }) => [x.name, x.location, x.mascot, x.short].filter((n): n is string => !!n);
  const match = (await nextGameFor(`${ask.team} ${sport}`, now).catch(() => null)) ?? (await nextGameFor(ask.team, now).catch(() => null));
  let g = match && (football ? /football\/nfl/ : /basketball/).test(match.game.league) ? match.game : null;
  let next = !!g;
  // A team between games (a bye, or it played last night) has no game ahead to find it by: its last one says who it is.
  if (!g) {
    const path = football ? "football/nfl" : "basketball/nba";
    for (let k = 0; k <= 8 && !g; k++) {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now - k * 86_400_000)).replace(/-/g, "");
      g = (await slateOn(path, day, now).catch(() => [])).find((x) => teamIn(ask.team, names(x.home)) || teamIn(ask.team, names(x.away))) ?? null;
    }
    next = false;
  }
  if (!g) return null;
  const side = [g.home, g.away].find((x) => teamIn(ask.team, names(x))) ?? (match?.home ? g.home : g.away);
  const ctx = await slateContext(sport, now);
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
      lines.push(`Opposing ${who} average ${a.perGame} ${STAT_SAID[stat] ?? stat} a game against the ${side.name}, against the league's ${league}: ${soft ? `${most}${ord(most)} most` : `${a.rank}${ord(a.rank)} fewest`} of ${a.of} teams${lately ? `. Over their last ${lately.games} games it is ${lately.perGame}` : ""} (${a.games} games this season).`);
    }
    // The biggest recent nights against them at that position, so the numbers have names.
    const stat = ask.stats[0];
    const recent = ctx.rows
      .filter((r) => r.opp === side.abbr && r.pos === pos)
      .slice(0, 40)
      .map((r) => ({ r, v: valueOf(r.stats, stat) ?? 0 }))
      .sort((x, y) => y.v - x.v)
      .slice(0, 3);
    if (recent.length) lines.push(`Biggest recent ${STAT_SAID[stat] ?? stat} games by ${who} against them: ${recent.map(({ r, v }) => `${r.name} ${v} (${r.team}, ${dayOf(r.date)})`).join(", ")}.`);
  }
  if (!lines.length) return null;
  const other = side === g.home ? g.away : g.home;
  if (next) lines.push(`The ${side.name} play ${side === g.home ? "the" : "at"} ${other.name} next${g.state === "in" ? " (under way now)" : ""}.`);
  else lines.push(`The ${side.name} last played ${side === g.home ? "the" : "at"} ${other.name}${g.state === "post" ? ` (${dayOf(g.start)})` : ""}; their next game is not on the schedule this week.`);
  return { team: side.name, lines };
}
