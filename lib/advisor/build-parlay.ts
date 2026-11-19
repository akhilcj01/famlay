import "server-only";
import type { SlipLeg } from "@/lib/books/slips";
import type { FamBet } from "./fam-bet";
import { freeEvents } from "@/lib/books/feed";
import { SPORT_KEYS, american, boardOf, localize, onlyBooks, type BoardEvent, type BoardPick } from "@/lib/books/odds";
import { legName, type Style } from "@/lib/books/parlay-builder";
import { americanToDecimal } from "@/lib/odds/american";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { asCall, logCalls } from "./calls";
import { propPicks, type PropPick } from "./prop-page";
import { statLabel, type StatKey } from "./props";
import { plusLabel } from "./alert-plan";
import { prisma } from "@/lib/db";
import { exactScope, matcher, type SlateScope } from "./slate-scope";

/**
 * A parlay built to what someone asked for: which leagues, game lines or player props or both, how
 * many legs and how much risk. Every leg says why it is there, in plain facts (the price and the
 * chance it implies, the player's recent games, the opponent, who is out), so nothing is a black box.
 * Game lines are read from prices that cost nothing; props come from Fam's own picks (NBA and NFL).
 */
export const PARLAY_LEAGUES = [
  { key: "nba", path: "basketball/nba", name: "NBA", props: true },
  { key: "nfl", path: "football/nfl", name: "NFL", props: true },
  { key: "nhl", path: "hockey/nhl", name: "NHL", props: false },
  { key: "ncaaf", path: "football/college-football", name: "College football", props: false },
  { key: "ncaab", path: "basketball/mens-college-basketball", name: "College basketball", props: false },
  { key: "mlb", path: "baseball/mlb", name: "MLB", props: false },
  { key: "epl", path: "soccer/eng.1", name: "Premier League", props: false },
] as const;
export type ParlayLeague = (typeof PARLAY_LEAGUES)[number]["key"];
export type ParlayKind = "games" | "props" | "both";
export type ParlayRequest = {
  leagues: ParlayLeague[];
  kind: ParlayKind;
  legs: number;
  style: Style;
  /** Only games starting at these times (ISO, from the start times on offer); none means any time. */
  starts?: string[];
  /**
   * Legs already shown for these choices, so "Build another" picks around them: "p:Jalen Brunson" (a
   * player), "g:<game id>" (a game), or "m:Memphis at Cleveland" (a game by its teams, from the chat).
   */
  avoid?: string[];
};

export type ReasonedLeg = {
  kind: "game" | "prop";
  league: string;
  /** "Cleveland to win", "Brunson 25+ points". */
  title: string;
  /** "Memphis at Cleveland · Wed 7:00 PM". */
  game: string;
  /** The chance it hits that the leg is judged on (the books' fair chance, or Fam's for a prop). */
  chance: number;
  /** The market's own chance, for a prop. */
  market: number | null;
  price: number | null;
  book: string | null;
  why: string[];
  /** Board pick id, for putting a game leg on the slip. */
  pickId?: string;
  /** Who or what the leg is on ("p:<player>", "g:<game id>"), for building another without it. */
  key?: string;
  /** When its game starts (ISO), for listing legs in game order. */
  start?: string;
  /** Exactly what the leg is, so a user can say they placed it and it is graded for them (lib/advisor/fam-picks.ts). */
  bet?: FamBet;
};
export type ReasonedParlay = { legs: ReasonedLeg[]; chance: number; /** Paid by one book when every leg is posted there. */ price: number | null; book: string | null; notes: string[] };

const BANDS: Record<Style, [number, number]> = { safer: [0.6, 0.88], balanced: [0.42, 0.68], longshot: [0.15, 0.42] };
const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
const breakEven = (price: number) => (price < 0 ? -price / (-price + 100) : 100 / (price + 100));
const when = (iso: string, tz?: string | null) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Intl.DateTimeFormat("en-US", { timeZone: tz ?? "America/New_York", weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(t)) : "";
};

export const cleanRequest = (r: Partial<ParlayRequest> | null | undefined): ParlayRequest => {
  const leagues = (Array.isArray(r?.leagues) ? r!.leagues : []).filter((k): k is ParlayLeague => PARLAY_LEAGUES.some((l) => l.key === k));
  const kind: ParlayKind = r?.kind === "props" || r?.kind === "both" ? r.kind : "games";
  const style: Style = r?.style === "safer" || r?.style === "longshot" ? r.style : "balanced";
  const legs = Math.min(6, Math.max(2, Math.round(Number(r?.legs) || 3)));
  const avoid = (Array.isArray(r?.avoid) ? r!.avoid : []).filter((k): k is string => typeof k === "string" && /^[pgm]:.{1,160}$/.test(k)).slice(-120);
  const starts = (Array.isArray(r?.starts) ? r!.starts : []).filter((s): s is string => typeof s === "string" && s.length <= 40 && Number.isFinite(Date.parse(s))).slice(0, 24);
  return { leagues: leagues.length ? [...new Set(leagues)] : ["nba"], kind, legs, style, ...(starts.length ? { starts: [...new Set(starts)] } : {}), ...(avoid.length ? { avoid: [...new Set(avoid)] } : {}) };
};
const propKey = (name: string) => `p:${name}`;
/** A game leg's key: its game, then the bet ("g:<game>|<pick>"), so another build can skip the game or just that bet. */
const gameKey = (id: string, pick?: string) => `g:${id}${pick ? `|${pick}` : ""}`;

/** Why a game line is in: what its price says, and how that compares with the price on offer. */
export function gameReasons(e: BoardEvent, p: BoardPick): string[] {
  const best = p.prices[0];
  const fair = p.fair ?? 0;
  const need = breakEven(best.price);
  const gap = fair - need;
  const out = [
    p.prices.length >= 3 ? `The books together put it at ${pct(fair)} once their margin is taken out (${p.prices.length} books).` : `The exchange prices it at ${pct(fair)}.`,
    `Best price ${american(best.price)} at ${best.title}, which needs ${pct(need)} to break even: ${Math.abs(gap) < 0.01 ? "about a fair price" : gap > 0 ? `${Math.round(gap * 100)} points in your favour` : `${Math.round(-gap * 100)} points against you, the usual margin`}.`,
  ];
  if (p.group === "Spread" && p.point != null) out.push(`${nameOf(p.label)} has to ${p.point > 0 ? `lose by fewer than ${p.point} or win` : `win by more than ${-p.point}`}.`);
  if (p.group === "Total" && p.point != null) out.push(`Both teams together need ${p.label.startsWith("Over") ? `more than ${p.point}` : `fewer than ${p.point}`}.`);
  return out;
}
const nameOf = (label: string) => label.replace(/\s+[+−-]?\d+(?:\.\d+)?$/, "");

/** Why a player line is in: his games, the opponent, who is out, and Fam's number against the market's. */
export function propReasons(p: PropPick): string[] {
  const label = statLabel(p.stat as StatKey) ?? p.stat;
  const out = [`Got there in ${p.hit} of his last ${p.of} games and ${p.seasonHit} of ${p.seasonOf} this season, averaging ${p.average} ${label}.`];
  if (p.defence && p.opp) {
    const soft = p.defence.perGame > p.defence.league;
    out.push(`${p.opp} gives up ${p.defence.perGame} ${label} a game to ${p.defence.to}, ${soft ? "more" : "less"} than the league's ${p.defence.league} (${soft ? `${p.defence.of - p.defence.rank + 1}${ord(p.defence.of - p.defence.rank + 1)} most` : `${p.defence.rank}${ord(p.defence.rank)} fewest`} of ${p.defence.of}).`);
  }
  for (const w of p.without.slice(0, 2)) out.push(`${w.name} is ${w.status}: in ${w.games} games without him he averaged ${w.without}, against ${w.with} with him.`);
  if (p.status) out.push(`He is listed ${p.status.toLowerCase()} himself.`);
  out.push(`Market ${pct(p.chance)}, Fam ${pct(p.estimate)}.`);
  return out;
}
const ord = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");

/** One of Fam's player picks as a leg, with every reason, timed on the asker's clock. */
export function propLeg(p: PropPick, league: string, tz?: string | null): ReasonedLeg {
  const at = p.start ? when(p.start, tz) : "";
  return {
    kind: "prop",
    league,
    title: `${p.name} ${plusLabel(p.line)} ${statLabel(p.stat as StatKey) ?? p.stat}`,
    game: `${p.team}${p.opp ? ` ${p.home ? "vs" : "at"} ${p.opp}` : ""}${at ? ` · ${at}` : ""}`,
    chance: p.estimate,
    market: p.chance,
    price: toAmerican(p.chance),
    book: "Kalshi",
    why: propReasons(p),
    key: propKey(p.name),
    start: p.start,
    bet: { prop: { league: p.league, day: p.day, name: p.name, stat: p.stat, line: p.line, under: false } },
  };
}

/** A board pick as a slip leg, for grading it like one: null when the pick id is not one a slip can follow. */
export function betOfGame(sport: string | undefined, e: BoardEvent, p: BoardPick): { bet: FamBet } | Record<string, never> {
  // The event's own id may hold a colon (the exchange's do): the market and side are the last two parts.
  const m = /^.+:(h2h|spreads|totals):(home|away|draw|over|under)$/.exec(p.id);
  if (!sport || !m || !p.prices.length) return {};
  const game: SlipLeg = { sport, eventId: e.id, pickId: p.id, market: m[1] as SlipLeg["market"], side: m[2] as SlipLeg["side"], point: p.point, label: p.group === "Winner" && p.label !== "Draw" ? `${p.label} to win` : p.label, home: e.home, away: e.away, start: e.start, price: p.prices[0].price };
  return { bet: { game } };
}

/** The best game legs for a style: one per game, games not yet started, a fair price or close to it. */
export function pickGameLegs(board: BoardEvent[], style: Style, count: number, now = Date.now(), markets: BoardPick["group"][] = [], side: "over" | "under" | "dog" | "favourite" | null = null): { event: BoardEvent; pick: BoardPick }[] {
  const sideOk = (p: BoardPick) =>
    side === "over" ? p.group === "Total" && p.label.startsWith("Over") : side === "under" ? p.group === "Total" && p.label.startsWith("Under") : side === "dog" ? p.group !== "Total" && (p.fair ?? 0.5) < 0.5 : side === "favourite" ? p.group !== "Total" && (p.fair ?? 0.5) > 0.5 : true;
  const [lo, hi] = BANDS[style];
  const target = style === "safer" ? 0.75 : style === "balanced" ? 0.55 : 0.3;
  const rows = board
    .filter((e) => !e.live && Date.parse(e.start) > now && Date.parse(e.start) < now + 36 * 3_600_000)
    .flatMap((event) => event.picks.filter((p) => p.fair != null && p.fair >= lo && p.fair <= hi && p.label !== "Draw" && (!markets.length || markets.includes(p.group)) && sideOk(p)).map((pick) => ({ event, pick })))
    .map((r) => {
      const edge = americanToDecimal(r.pick.prices[0].price) * (r.pick.fair as number) - 1;
      return { ...r, edge, score: edge * 4 - Math.abs((r.pick.fair as number) - target) };
    })
    .filter((r) => r.edge > -0.08 && r.edge < 0.2)
    .sort((a, b) => b.score - a.score);
  const out: { event: BoardEvent; pick: BoardPick }[] = [];
  for (const r of rows) {
    if (out.length >= count) break;
    if (out.some((x) => x.event.id === r.event.id)) continue;
    out.push(r);
  }
  return out;
}

/** Build it. Never throws: what could not be found is said in `notes`. */
export async function buildParlay(
  req: ParlayRequest,
  o: {
    region?: string | null;
    books?: Set<string> | null;
    now?: number;
    log?: boolean;
    /** Only these kinds of game line ("spreads", "totals"); none means any. */
    markets?: BoardPick["group"][];
    /** Only this side ("overs", "dogs"). */
    side?: "over" | "under" | "dog" | "favourite" | null;
    /** Only these games ("the 7:30 games"), read on the asker's clock; "each game" means one leg from every one of them. */
    scope?: SlateScope | null;
    tz?: string | null;
  } = {},
): Promise<ReasonedParlay & { /** Games in the scope asked for, and every start on offer. */ games: number; starts: string[] }> {
  const now = o.now ?? Date.now();
  const notes: string[] = [];
  const chosen = PARLAY_LEAGUES.filter((l) => req.leagues.includes(l.key));
  const wantProps = req.kind !== "games";
  const wantGames = req.kind !== "props";
  const propLeagues = chosen.filter((l) => l.props && BOX_LEAGUES[l.key]);
  if (wantProps && chosen.some((l) => !l.props)) notes.push(`Player props are NBA and NFL only for now, so ${chosen.filter((l) => !l.props).map((l) => l.name).join(" and ")} ${req.kind === "props" ? "had none" : "got game lines only"}.`);
  // Props and games share the legs: half each when both are wanted.
  const propTarget = !wantProps || !propLeagues.length ? 0 : wantGames ? Math.ceil(req.legs / 2) : req.legs;

  const avoid = new Set(req.avoid ?? []);
  // Start times picked in the builder are a scope like times said in the chat.
  if (req.starts?.length && !o.scope) o = { ...o, scope: exactScope(req.starts) };
  const [lo, hi] = BANDS[req.style];
  const props: ReasonedLeg[] = [];
  const taken = new Set<string>();
  // The games the player legs are in, so no game line is laid on top of one: a prop and a side or total
  // in the same game move together, and most books only take that as a same-game parlay.
  const propGames: { start: string; teams: string[] }[] = [];
  const shownPlayers = [...avoid].filter((k) => k.startsWith("p:")).map((k) => k.slice(2));
  /** Legs that were shown before, put back in only because nothing new fit. */
  let again = 0;
  // Players not shown yet first ("Build another"); only if there are too few, ones shown before.
  for (const fresh of avoid.size ? [true, false] : [false]) {
    for (const l of propLeagues) {
      const need = propTarget - props.length;
      if (need <= 0) break;
      const got = await propPicks({ league: l.key, stat: null, count: 60, style: req.style, skip: [...(fresh ? shownPlayers : []), ...taken], scope: o.scope ? { ...o.scope, perGame: false } : null, tz: o.tz }, now).catch(() => null);
      if (!got) continue;
      // Every line on the slate that fits (the filter below drops many), then Fam's own chance must sit
      // inside the risk asked for, not just the market's.
      const picks = got.picks
        .filter((p) => p.estimate >= p.chance && p.estimate >= lo && p.estimate <= hi && !taken.has(p.name))
        // "A leg from each game": no two legs from one game.
        .filter((p, k, all) => !o.scope?.perGame || all.findIndex((x) => x.game === p.game) === k)
        .slice(0, need);
      if (o.log && picks.length) await logCalls(prisma, picks.map((p) => asCall("fam", p)));
      for (const p of picks) {
        taken.add(p.name);
        if (p.teams?.length) propGames.push({ start: p.start, teams: p.teams.map((x) => x.toLowerCase()) });
        if (avoid.has(propKey(p.name))) again++;
        props.push(propLeg(p, l.name, o.tz));
      }
    }
    if (props.length >= propTarget) break;
  }

  const games: ReasonedLeg[] = [];
  let otherLines = 0;
  const starts: string[] = [];
  let inScope = 0;
  if (wantGames || props.length < req.legs) {
    const need = req.legs - props.length;
    const boards: BoardEvent[] = [];
    const leagueOf = new Map<string, string>();
    const sportOf = new Map<string, string>();
    // The exchange alone does not say which team is at home: those games are "A vs B", not "A at B".
    const fullBoard = new Set<string>();
    for (const l of chosen) {
      const free = await freeEvents(l.path, now).catch(() => ({ events: [], full: false }));
      const all = boardOf(localize(free.events, o.region ?? null), now);
      const mine = onlyBooks(all, o.books ?? null);
      for (const e of mine.length ? mine : all) (boards.push(e), leagueOf.set(e.id, l.name), SPORT_KEYS[l.path] && sportOf.set(e.id, SPORT_KEYS[l.path]), free.full && fullBoard.add(e.id));
    }
    starts.push(...boards.map((e) => e.start));
    const hasProp = (e: BoardEvent) =>
      propGames.some((g) => Math.abs(Date.parse(g.start) - Date.parse(e.start)) <= 15 * 60_000 && [e.home, e.away].some((side) => g.teams.some((t) => t.length >= 4 && side.toLowerCase().includes(t))));
    boards.splice(0, boards.length, ...boards.filter((e) => !hasProp(e)));
    if (o.scope) {
      const wanted = matcher(o.scope, boards.map((e) => ({ start: e.start, names: [e.home, e.away] })), o.tz ?? undefined, now);
      boards.splice(0, boards.length, ...boards.filter((e) => wanted(e.start, [e.home, e.away])));
      inScope = boards.filter((e) => !e.live && Date.parse(e.start) > now).length;
    }
    // Spread the legs over the leagues asked for, then fill from whichever has more.
    const choose = (pool: BoardEvent[], n: number) => {
      const per = Math.ceil(n / Math.max(1, chosen.length));
      const picked: { event: BoardEvent; pick: BoardPick }[] = [];
      for (const l of chosen) picked.push(...pickGameLegs(pool.filter((e) => leagueOf.get(e.id) === l.name), req.style, per, now, o.markets, o.side));
      const extra = pickGameLegs(pool.filter((e) => !picked.some((p) => p.event.id === e.id)), req.style, n, now, o.markets, o.side);
      return [...picked.sort((a, b) => (b.pick.fair ?? 0) - (a.pick.fair ?? 0)), ...extra].slice(0, n);
    };
    // Games not shown yet first ("Build another"); only if there are too few, ones shown before.
    const shownGames = [...avoid].filter((k) => k.startsWith("m:")).map((k) => k.slice(2));
    const gameKeys = [...avoid].filter((k) => k.startsWith("g:")).map((k) => k.slice(2));
    const shownEvents = new Set(gameKeys.map((k) => k.split("|")[0]));
    const shownPicks = new Set(gameKeys.map((k) => k.split("|")[1]).filter(Boolean));
    const shown = (e: BoardEvent) => shownEvents.has(e.id) || shownGames.some((g) => g.includes(e.away) && g.includes(e.home));
    // New games first; then another bet in a game already shown (the other side, the spread, the total);
    // only then the very same bet again.
    const rows = choose(boards.filter((e) => !shown(e)), need);
    if (rows.length < need && avoid.size) {
      const fresh = choose(boards.filter((e) => !rows.some((r) => r.event.id === e.id)).map((e) => ({ ...e, picks: e.picks.filter((p) => !shownPicks.has(p.id)) })), need - rows.length);
      otherLines = fresh.filter((r) => shown(r.event)).length;
      rows.push(...fresh);
    }
    if (rows.length < need && avoid.size) {
      const same = choose(boards.filter((e) => !rows.some((r) => r.event.id === e.id)), need - rows.length);
      again += same.length;
      rows.push(...same);
    }
    for (const r of rows)
      games.push({ kind: "game", league: leagueOf.get(r.event.id) ?? "", title: legName(r.pick), game: `${r.event.away} ${fullBoard.has(r.event.id) ? "at" : "vs"} ${r.event.home} · ${when(r.event.start, o.tz)}`, chance: r.pick.fair as number, market: null, price: r.pick.prices[0].price, book: r.pick.prices[0].title, why: gameReasons(r.event, r.pick), pickId: r.pick.id, key: gameKey(r.event.id, r.pick.id), start: r.event.start, ...betOfGame(sportOf.get(r.event.id), r.event, r.pick) });
  }

  const legs = [...props, ...games].slice(0, req.legs);
  if (again && again === legs.length) notes.push("These choices have nothing new right now, so this one repeats legs shown before. Add a league, switch the kind or change the risk for different ones.");
  else if (again) notes.push(`${legs.length - again} of these ${legs.length} ${legs.length - again === 1 ? "is" : "are"} new. The rest were shown before: nothing else fits these choices right now.`);
  else if (otherLines) notes.push(`Only ${new Set(games.map((g) => g.key?.split("|")[0])).size} ${req.starts?.length ? "games start at the times picked" : "games fit these choices"}, so ${otherLines === 1 ? "one leg is another bet" : `${otherLines} legs are other bets`} in a game you have seen.`);
  const more = req.starts?.length ? "Pick more start times, add a league or change the risk" : "Add a league or change the risk";
  if (legs.length < req.legs) notes.push(legs.length ? `Only ${legs.length} ${legs.length === 1 ? "leg fits" : "legs fit"} what you asked for right now. ${more} for more.` : `Nothing fits what you asked for right now${req.starts?.length ? " at the times picked" : ": no games still to start with a fair price"}. ${more}.`);
  const chance = legs.reduce((a, l) => a * l.chance, 1);
  const books = new Set(legs.map((l) => l.book));
  const oneBook = legs.length > 0 && books.size === 1 && legs.every((l) => l.price != null);
  const decimal = oneBook ? legs.reduce((a, l) => a * americanToDecimal(l.price as number), 1) : null;
  if (legs.length > 1 && !oneBook) notes.push("The legs' best prices are at different books. Your book prices the parlay itself, so check it there.");
  if (legs.length > 1) notes.push(`${legs.length === 2 ? "Both" : `All ${legs.length}`} have to hit: about ${(chance * 100).toFixed(chance < 0.1 ? 1 : 0)}% by these numbers. Most parlays lose.`);
  return { legs, chance, price: decimal ? decimalToAmericanSafe(decimal) : null, book: oneBook ? [...books][0] : null, notes, games: inScope, starts: [...new Set(starts)] };
}

/**
 * When the coming games start, for the leagues chosen: each start time with how many games begin then
 * and in which leagues, the next 36 hours only, games not yet under way. What the builder's "When"
 * choices are made from.
 */
export async function parlayStarts(leagues: ParlayLeague[], o: { region?: string | null; books?: Set<string> | null; now?: number } = {}): Promise<{ at: string; games: number; leagues: string[] }[]> {
  const now = o.now ?? Date.now();
  const slots = new Map<string, { at: string; games: number; leagues: Set<string> }>();
  for (const l of PARLAY_LEAGUES.filter((x) => leagues.includes(x.key))) {
    const free = await freeEvents(l.path, now).catch(() => ({ events: [], full: false }));
    const all = boardOf(localize(free.events, o.region ?? null), now);
    const mine = onlyBooks(all, o.books ?? null);
    for (const e of mine.length ? mine : all) {
      const t = Date.parse(e.start);
      if (e.live || !(t > now) || t > now + 36 * 3_600_000) continue;
      // Two feeds can put the same tip a minute apart: those are one slot.
      const at = new Date(Math.round(t / 300_000) * 300_000).toISOString();
      const slot = slots.get(at) ?? slots.set(at, { at, games: 0, leagues: new Set() }).get(at)!;
      slot.games++;
      slot.leagues.add(l.name);
    }
  }
  return [...slots.values()].sort((a, b) => a.at.localeCompare(b.at)).map((x) => ({ at: x.at, games: x.games, leagues: [...x.leagues] }));
}

/**
 * One leg as a line of facts that reads plainly and can be read back on a later turn ("swap the
 * Denver leg"): "Leg 1: Denver to win (NBA, Boston at Denver · Wed 9:00 PM), 63% to hit, −178 at Kalshi. Why: …".
 */
export const legFact = (l: ReasonedLeg, k: number) => `Leg ${k + 1}: ${l.title} (${l.league}, ${l.game}), ${pct(l.chance)} to hit${l.price != null ? `, ${american(l.price)}${l.book ? ` at ${l.book}` : ""}` : ""}. Why: ${l.why.join(" ")}`;
const LEG_FACT = /^Leg \d+: (.+?) \(([^,()]+), (.+)\), (\d+)% to hit(?:, ([+−-]\d+)(?: at ([^.]+))?)?\. Why: (.*)$/;
/** A player line's title ("Cedric Coward 6+ rebounds", "Domantas Sabonis a double-double"), as opposed to a game line's. */
export const isPropTitle = (title: string) => /\d\+ [a-z]| (?:a|no) (?:double|triple)-double$/.test(title);
/** The player a player line's title is about: "Cedric Coward 6+ rebounds" is Cedric Coward. */
export const playerOfTitle = (title: string) => title.replace(/\s+(?:\d+(?:\.\d+)?\+|over \d|under \d|a double-double|a triple-double|no double-double|no triple-double).*$/, "").trim();
/** The legs written by legFact, read back. */
export function legsFromFacts(facts: string[]): ReasonedLeg[] {
  return facts.flatMap((f): ReasonedLeg[] => {
    const m = LEG_FACT.exec(f);
    if (!m) return [];
    const price = m[5] ? Number(m[5].replace("−", "-")) : null;
    const why = m[7].split(/(?<=\.)\s+(?=[A-Z])/).filter(Boolean);
    return [{ kind: isPropTitle(m[1]) ? "prop" : "game", league: m[2], title: m[1], game: m[3], chance: Number(m[4]) / 100, market: null, price, book: m[6] ?? null, why }];
  });
}

/** A parlay written out for the chat: each leg, its price and its reasons, then what they come to together. */
export function parlayText(legs: ReasonedLeg[], intro: string, notes: string[] = []): { answer: string; /** The same without the legs, for when each leg is shown with its reasons beside it. */ brief: string; facts: string[]; chance: number } {
  const chance = legs.reduce((a, l) => a * l.chance, 1);
  const books = new Set(legs.map((l) => l.book));
  const oneBook = legs.length > 1 && books.size === 1 && legs.every((l) => l.price != null);
  const together = oneBook ? decimalToAmericanSafe(legs.reduce((a, l) => a * americanToDecimal(l.price as number), 1)) : null;
  const answer = [
    intro,
    ...legs.map((l, k) => `${k + 1}. ${l.title}${l.league ? ` (${l.league})` : ""}, ${l.game}${l.price != null ? ` (${american(l.price)}${l.book ? ` at ${l.book}` : ""})` : ""}. ${l.why.join(" ")}`),
    together != null ? `Together at ${[...books][0]}: about ${american(together)}, and ${legs.length === 2 ? "both" : `all ${legs.length}`} hit about ${(chance * 100).toFixed(chance < 0.1 ? 1 : 0)}% of the time by these numbers.` : legs.length > 1 ? `${legs.length === 2 ? "Both" : `All ${legs.length}`} hit about ${(chance * 100).toFixed(chance < 0.1 ? 1 : 0)}% of the time by these numbers. Your book prices the parlay itself.` : "",
    ...notes.filter((n) => !/^(?:All \d+|Both) have to hit/.test(n) && !/different books/.test(n)),
  ].filter(Boolean);
  const brief = [answer[0], ...answer.slice(1 + legs.length)];
  return { answer: answer.join("\n\n"), brief: brief.join("\n\n"), facts: legs.map(legFact), chance };
}

const toAmerican = (p: number) => (p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100));
const decimalToAmericanSafe = (d: number) => (d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / Math.max(0.0001, d - 1)));
