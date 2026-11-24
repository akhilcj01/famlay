import "server-only";
import { etDay } from "./fam-bet";
import { nameAmong } from "./names";
export { nameAmong };
import { PARLAY_LEAGUES, legFact, projectionSaid, type ReasonedLeg } from "./build-parlay";
import { slateCandidates, type Candidate } from "./prop-model";
import { propParlay, type ParlayLeg } from "./prop-page";
import { propLabel, statLabel, type PropAsk, type StatKey } from "./props";

/**
 * Player lines someone named themselves ("the parlay I placed is Tatum 20+ points, Sabonis a
 * double-double…", "should I take Kessler double-double"), each looked at the way Fam looks at its own
 * picks: who he plays tonight and when, his last ten and his season, what that opponent gives up to his
 * position, who is out, his own status, and the market's chance against Fam's. Names come as typed or
 * as speech heard them; they are matched against tonight's players first, where a garbled name has the
 * fewest look-alikes. A name that matches no one is said back with the likeliest players, never guessed.
 */
export type Missing = { said: string; label: string; options: string[] };
export type Review = { legs: ReasonedLeg[]; missing: Missing[]; /** Each leg's numbers as facts, for the write-up. */ facts: string[]; /** The legs found, as the game logs and the exchange have them (other lines, the ladder). */ looked: ParlayLeg[] };

const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
const ord = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");
const toAmerican = (p: number) => (p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100));
const timeOf = (iso: string, tz: string | null) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Intl.DateTimeFormat("en-US", { timeZone: tz ?? "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(t)) : "";
};
const YES_NO = new Set(["doubleDouble", "tripleDouble"]);

/** "PHX gives up 21.3 points a game to centers, more than the league's 18.9 (5th most of 30)." */
function defenceSaid(c: Candidate, label: string): string | null {
  const d = c.defence;
  if (!d || !c.opp) return null;
  const soft = d.perGame > d.league;
  const most = d.of - d.rank + 1;
  return `${c.opp} gives up ${d.perGame} ${label} a game to ${d.to}, ${soft ? "more" : "less"} than the league's ${d.league} (${soft ? `${most}${ord(most)} most` : `${d.rank}${ord(d.rank)} fewest`} of ${d.of})${d.lately != null ? `, ${d.lately} over their last ten` : ""}.`;
}

/** What a player's tonight looks like for a line someone named, with every reason, as a leg. */
function legOf(ask: PropAsk, found: ParlayLeg, mine: Candidate[], tz: string | null, mate: Candidate | null = null): ReasonedLeg {
  const yesNo = YES_NO.has(ask.stat);
  const label = statLabel(ask.stat as StatKey);
  const any = mine[0];
  // The exchange posts "N or more": 20+ is the 19.5 rung.
  const strike = ask.inclusive ? ask.line - 0.5 : ask.line;
  const rung = mine.find((c) => c.stat === ask.stat && Math.abs(c.line - strike) < 0.01) ?? null;
  const market = rung ? (ask.under ? 1 - rung.chance : rung.chance) : found.chance;
  const fam = rung ? (ask.under ? 1 - rung.estimate : rung.estimate) : null;
  const why: string[] = [];
  why.push(
    yesNo
      ? `Had ${ask.under ? "no " : "a "}${ask.stat === "doubleDouble" ? "double-double" : "triple-double"} in ${found.hit} of his last ${found.of} games and ${found.seasonHit} of ${found.seasonOf} this season.`
      : `Got there in ${found.hit} of his last ${found.of} games (${found.recent.slice(0, 5).join(", ")} in the last five) and ${found.seasonHit} of ${found.seasonOf} this season, averaging ${found.average} ${label}.`,
  );
  if (yesNo) {
    // A double-double is points and rebounds (or assists): what tonight's opponent gives up of each.
    for (const s of ["points", "rebounds", "assists"]) {
      const c = mine.find((x) => x.stat === s && x.defence);
      const said = c ? defenceSaid(c, s) : null;
      if (said && (s !== "assists" || /G$/.test(c!.pos))) why.push(said);
    }
  } else {
    const c = rung ?? mine.find((x) => x.stat === ask.stat && x.defence);
    const said = c ? defenceSaid(c, label) : null;
    if (said) why.push(said);
  }
  for (const w of (rung ?? mine.find((x) => x.stat === ask.stat) ?? any)?.without.slice(0, 2) ?? []) if (!yesNo) why.push(`${w.name} is ${w.status}: in ${w.games} games without him he averaged ${w.without}, against ${w.with} with him.`);
  if (yesNo) for (const w of any?.without.slice(0, 2) ?? []) why.push(`${w.name} is ${w.status} for ${any!.team}.`);
  if (any?.status) why.push(`He is listed ${any.status.toLowerCase()} himself${any.note ? `: ${any.note.replace(/\.$/, "")}` : ""}.`);
  if (rung && !ask.under) {
    const said = projectionSaid(rung, label);
    if (said) why.push(said);
  }
  why.push(
    market == null
      ? "No exchange price for this line, so there is no market chance to set it against."
      : fam != null
        ? `Market ${pct(market)}, Fam ${pct(fam)}.`
        : `Market about ${pct(market)}${found.between ? ", read between the two posted lines either side of it" : ""}. Fam has no number of its own at this exact line.`,
  );
  if (!any && !mate) why.push("I do not have his game among tonight's priced games, so the matchup is not in here.");
  else if (!any) why.push("The exchange has no line of its own for him at this number, so the matchup is not in here.");
  else if (Date.parse(any.start) < Date.now()) why.splice(why.length - 1, 0, "His game is under way, so the market's number is the live one.");
  // His league from his own games, never NBA by default.
  const leagueName = PARLAY_LEAGUES.find((l) => l.key === (any?.league ?? found.league ?? mate?.league ?? "nba"))?.name ?? "NBA";
  const at = any ?? mate;
  const title = `${found.name} ${yesNo ? propLabel(ask) : ask.under ? `under ${ask.line}` : ask.inclusive ? `${ask.line}+` : `over ${ask.line}`}${yesNo ? "" : ` ${label}`}`;
  return {
    kind: "prop",
    league: leagueName,
    title,
    game: at ? `${at.team}${at.opp ? ` ${at.home ? "vs" : "at"} ${at.opp}` : ""}${timeOf(at.start, tz) ? ` · ${timeOf(at.start, tz)}` : ""}` : found.team,
    chance: fam ?? market ?? (found.of ? found.hit / found.of : 0.5),
    market,
    price: market != null ? toAmerican(market) : null,
    book: market != null ? "Kalshi" : null,
    why,
    key: `p:${found.name}`,
    start: at?.start,
    ...(any?.start && found.name && Number.isFinite(Date.parse(any.start)) ? { bet: { prop: { league: any.league, day: etDay(Date.parse(any.start)), name: found.name, stat: ask.stat, line: yesNo ? 0.5 : strike, under: ask.under } } } : {}),
  };
}

/** Look at each named line. Never throws: a player not found is in `missing`. */
export async function reviewLines(asks: PropAsk[], o: { tz?: string | null; now?: number } = {}): Promise<Review> {
  const now = o.now ?? Date.now();
  const stats = [...new Set(asks.flatMap((a) => (YES_NO.has(a.stat) ? [a.stat, "points", "rebounds", "assists"] : [a.stat])))];
  // Tonight's players and lines, games under way included: a slip already placed is about them too.
  const slate: Candidate[] = [];
  for (const league of ["nba", "nfl"]) {
    slate.push(...(await slateCandidates(league, stats, { now, range: [0, 1], started: true }).catch(() => [] as Candidate[])));
    if (league === "nba" && asks.every((a) => nameAmong([...new Set(slate.map((c) => c.name))], a.name))) break;
  }
  const tonight = [...new Set(slate.map((c) => c.name))];
  const named = asks.map((a) => ({ a, who: nameAmong(tonight, a.name) }));
  const looked = await propParlay(named.map(({ a, who }) => ({ ...a, name: who ?? a.name })), now).catch(() => [] as ParlayLeg[]);
  const legs: ReasonedLeg[] = [];
  const missing: Missing[] = [];
  const facts: string[] = [];
  named.forEach(({ a, who }, k) => {
    const found = looked[k];
    if (!found?.name || !found.of) {
      // The likeliest players: in the same games as the other legs, with this line posted.
      const games = new Set(named.filter((x) => x.who).flatMap((x) => slate.filter((c) => c.name === x.who).map((c) => c.game)));
      const strike = a.inclusive ? a.line - 0.5 : a.line;
      const options = [...new Set(slate.filter((c) => c.stat === a.stat && Math.abs(c.line - strike) < 0.01 && (!games.size || games.has(c.game))).sort((x, y) => y.chance - x.chance).map((c) => c.name))].slice(0, 4);
      missing.push({ said: a.name, label: propLabel(a), options });
      facts.push(`"${a.name}" ${propLabel(a)}: no player by that name found${options.length ? `. Players in the same games with that line posted: ${options.join(", ")}` : ""}`);
      return;
    }
    const mine = slate.filter((c) => c.name === (who ?? found.name));
    // No priced line of his own tonight: his team's game is still known from a teammate's lines.
    const mate = mine.length ? null : slate.find((c) => c.team === found.team && (!found.league || c.league === found.league));
    const leg = legOf(a, found, mine, o.tz ?? null, mate);
    legs.push(leg);
    facts.push(legFact(leg, legs.length - 1));
  });
  return { legs, missing, facts, looked: looked.filter((l) => l.of > 0) };
}
