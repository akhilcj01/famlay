import "server-only";
import type { SlipLeg } from "@/lib/books/slips";
import type { FamBet } from "./fam-bet";
import { freeEvents } from "@/lib/books/feed";
import { SPORT_KEYS, american, boardOf, localize, onlyBooks, type BoardEvent, type BoardPick } from "@/lib/books/odds";
import { legName, type Style } from "@/lib/books/parlay-builder";
import { americanToDecimal } from "@/lib/odds/american";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { asCall, logCalls } from "./calls";
import { PICK_STATS, ROLE, SCORE as PROP_SCORE, type PropPick } from "./prop-page";
import { slateCandidates } from "./prop-model";
import { NBA_FROZEN } from "@/lib/model/nba-params";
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
  /** Why Fam picked it, in one line, ahead of the facts in `why`. */
  pick?: string;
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
  const said = projectionSaid(p, label);
  if (said) out.push(said);
  out.push(`Market ${pct(p.chance)}, Fam ${pct(p.estimate)}.`);
  return out;
}

/** "Fam projects 24.3 points in 35 minutes tonight, which clears 19.5 about 78% of the time." */
export function projectionSaid(p: { projection?: { mean: number; minutes: number; chance: number; goodTo?: number | null }; line: number }, label: string): string | null {
  const pr = p.projection;
  if (!pr) return null;
  // Its own chance is only said once a held-out season showed it beats the market (lib/model/nba-params.ts).
  if (!NBA_FROZEN.trusted) return `Fam's projection: ${pr.mean} ${label} in about ${pr.minutes} minutes tonight.`;
  const worth = pr.goodTo != null ? ` Worth taking down to ${pr.goodTo > 0 ? `+${pr.goodTo}` : pr.goodTo}.` : "";
  return `Fam's projection: ${pr.mean} ${label} in about ${pr.minutes} minutes tonight, which gets past ${p.line} ${pct(pr.chance)} of the time.${worth}`;
}
const ord = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th");

/** One of Fam's player picks as a leg, with every reason, timed on the asker's clock. */
export function propLeg(p: PropPick, league: string, tz?: string | null, pick?: string): ReasonedLeg {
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
    ...(pick ? { pick } : {}),
    why: propReasons(p),
    key: propKey(p.name),
    start: p.start,
    bet: { prop: { league: p.league, day: p.day, name: p.name, stat: p.stat, line: p.line, under: false } },
  };
}

const STYLE_SAID: Record<Style, string> = { safer: "safer", balanced: "balanced", longshot: "longshot" };
/** "It fits balanced (42–68% a leg)." or how far outside it a leg sits when it was added to make the count. */
const fitSaid = (chance: number, style: Style) => {
  const [lo, hi] = BANDS[style];
  const range = `${Math.round(lo * 100)}–${Math.round(hi * 100)}% a leg`;
  return chance >= lo && chance <= hi ? `It fits ${STYLE_SAID[style]} (${range}).` : `It is a little ${chance < lo ? "riskier" : "safer"} than ${STYLE_SAID[style]} usually takes (${range}).`;
};

/**
 * How far past its first choice the builder had to go for a player leg, in order:
 * 0 Fam rates it above the market and it sits in the risk asked for, at most two players a team;
 * 1 the same, any number from a team (a one-game slate has only two teams);
 * 2 Fam and the market about agree (within 3 points);
 * 3 a little outside the risk asked for;
 * 4 a second stat for a player already in.
 */
export type PropStage = 0 | 1 | 2 | 3 | 4;

/** The one-line reason a player leg was picked, ahead of the facts behind it. */
export function propPickSaid(p: PropPick, style: Style, stage: PropStage, asked: number): string {
  const label = statLabel(p.stat as StatKey) ?? p.stat;
  // From the numbers as shown, so "2 points above" always matches the two percentages beside it.
  const gap = Number(pct(p.estimate).slice(0, -1)) - Number(pct(p.chance).slice(0, -1));
  const lead =
    gap >= 2 ? `Fam has it at ${pct(p.estimate)}, ${gap} points above the market's ${pct(p.chance)}` : gap >= 0 ? `Fam and the market both have it at about ${pct(p.estimate)}` : `Fam has it at ${pct(p.estimate)}, just under the market's ${pct(p.chance)}`;
  const backing: string[] = [];
  if (p.of && p.hit / p.of >= 0.7) backing.push(`he got there in ${p.hit} of his last ${p.of}`);
  if (p.defence && p.opp && p.defence.perGame > p.defence.league) backing.push(`${p.opp} gives up more ${label} than most`);
  const helped = p.without.find((w) => w.without > w.with);
  if (helped) backing.push(`${helped.name} being ${helped.status} has meant more for him`);
  const added = stage >= 2 ? `Added to reach the ${asked} legs you asked for${stage === 4 ? ", a second line on him" : ""}. ` : "";
  return `${added}${lead}${backing.length ? `, and ${backing.slice(0, 2).join(" and ")}` : ""}. ${fitSaid(p.estimate, style)}`;
}

/**
 * Player legs for a parlay, as many as asked when the slate has them: the best by the style's ranking
 * at each stage before going to the next (see PropStage). One line a player except at the last stage,
 * and one a game when "a leg from each game" was asked.
 */
export function fillProps(pool: PropPick[], need: number, o: { style: Style; perGame?: boolean; skip?: Set<string>; have?: PropPick[]; upTo?: PropStage }): { pick: PropPick; stage: PropStage }[] {
  const [lo, hi] = BANDS[o.style];
  const score = PROP_SCORE[o.style] ?? PROP_SCORE.balanced;
  const sorted = [...pool].sort((a, b) => score(b) - score(a));
  const inBand = (r: PropPick, wide = 0) => r.estimate >= lo - wide && r.estimate <= hi + wide;
  const stages: { ok: (r: PropPick) => boolean; teamCap: number; again: boolean }[] = [
    { ok: (r) => r.estimate >= r.chance && inBand(r), teamCap: 2, again: false },
    { ok: (r) => r.estimate >= r.chance && inBand(r), teamCap: 99, again: false },
    { ok: (r) => r.estimate >= r.chance - 0.03 && inBand(r), teamCap: 99, again: false },
    { ok: (r) => r.estimate >= r.chance - 0.03 && inBand(r, 0.07), teamCap: 99, again: false },
    { ok: (r) => r.estimate >= r.chance - 0.03 && inBand(r, 0.07), teamCap: 99, again: true },
  ];
  const out: { pick: PropPick; stage: PropStage }[] = [];
  for (const [k, s] of stages.entries()) {
    if (k > (o.upTo ?? 4)) break;
    for (const r of sorted) {
      if (out.length >= need) return out;
      const chosen = [...(o.have ?? []), ...out.map((x) => x.pick)];
      if (o.skip?.has(r.name)) continue;
      if (chosen.some((p) => p.name === r.name && (!s.again || p.stat === r.stat))) continue;
      if (chosen.filter((p) => p.team === r.team && p.name !== r.name).length >= s.teamCap) continue;
      if (o.perGame && chosen.some((p) => p.game === r.game)) continue;
      if (!s.ok(r)) continue;
      out.push({ pick: r, stage: k as PropStage });
    }
  }
  return out;
}

/** How a game leg came in: the first pass, a later day's games, or a second bet in a game already used. */
type GameMode = "fit" | "later" | "same";

/** The one-line reason a game leg was picked. */
export function gamePickSaid(e: BoardEvent, p: BoardPick, style: Style, mode: GameMode, asked: number, tz?: string | null): string {
  const best = p.prices[0];
  const fair = p.fair ?? 0;
  const edge = americanToDecimal(best.price) * fair - 1;
  const price = edge > 0.01 ? `${best.title}'s ${american(best.price)} pays a bit more than that` : edge > -0.03 ? `${best.title}'s ${american(best.price)} is about a fair price` : `${best.title}'s ${american(best.price)} carries the usual margin`;
  const lead = `The books make it ${pct(fair)} and ${price}. ${fitSaid(fair, style)}`;
  if (mode === "later") return `Added to reach the ${asked} legs you asked for: the next day and a half did not have enough, so this one is on ${new Intl.DateTimeFormat("en-US", { timeZone: tz ?? "America/New_York", weekday: "long" }).format(new Date(e.start))}. ${lead}`;
  if (mode === "same") return `Added to reach the ${asked} legs you asked for. It shares a game with another leg, so they tend to win or lose together, and most books only take that as a same-game parlay. ${lead}`;
  return lead;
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
export function pickGameLegs(
  board: BoardEvent[],
  style: Style,
  count: number,
  now = Date.now(),
  markets: BoardPick["group"][] = [],
  side: "over" | "under" | "dog" | "favourite" | null = null,
  x: { hours?: number; perGame?: number; widen?: number; have?: { event: BoardEvent; pick: BoardPick }[] } = {},
): { event: BoardEvent; pick: BoardPick }[] {
  const sideOk = (p: BoardPick) =>
    side === "over" ? p.group === "Total" && p.label.startsWith("Over") : side === "under" ? p.group === "Total" && p.label.startsWith("Under") : side === "dog" ? p.group !== "Total" && (p.fair ?? 0.5) < 0.5 : side === "favourite" ? p.group !== "Total" && (p.fair ?? 0.5) > 0.5 : true;
  const [lo, hi] = BANDS[style].map((v, k) => v + (k ? 1 : -1) * (x.widen ?? 0));
  const target = style === "safer" ? 0.75 : style === "balanced" ? 0.55 : 0.3;
  const rows = board
    .filter((e) => !e.live && Date.parse(e.start) > now && Date.parse(e.start) < now + (x.hours ?? 36) * 3_600_000)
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
    const all = [...(x.have ?? []), ...out];
    const here = all.filter((y) => y.event.id === r.event.id);
    // One bet a game, or with more allowed, never two of one kind there (both sides, two spreads).
    if (here.length >= (x.perGame ?? 1) || here.some((y) => y.pick.id === r.pick.id || y.pick.group === r.pick.group)) continue;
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
  const perGame = !!o.scope?.perGame;
  const props: ReasonedLeg[] = [];
  const propsTaken: PropPick[] = [];
  const shownPlayers = new Set([...avoid].filter((k) => k.startsWith("p:")).map((k) => k.slice(2)));
  /** Legs that were shown before, put back in only because nothing new fit. */
  let again = 0;
  /** Legs that came in past the first choices, to say so once. */
  let stretched = 0;

  // Every priced player line in scope for each league, weighed once.
  const pools = new Map<string, PropPick[]>();
  const poolOf = async (league: string) => {
    if (!pools.has(league)) {
      const weighed = await slateCandidates(league, PICK_STATS[league] ?? [], { now }).catch(() => [] as PropPick[]);
      const wanted = matcher(o.scope ? { ...o.scope, perGame: false } : null, weighed.map((r) => ({ start: r.start, names: r.teams ?? [] })), o.tz ?? undefined, now);
      pools.set(league, weighed.filter((r) => wanted(r.start, r.teams) && ROLE(r) && !(req.style === "safer" && r.features.sit > 0)));
    }
    return pools.get(league)!;
  };
  /** Player legs until there are `target`, going no further than stage `upTo`; players not shown yet first. */
  const addProps = async (target: number, upTo: PropStage) => {
    for (const fresh of shownPlayers.size ? [true, false] : [false])
      // A fair share for each league first, then whichever has more.
      for (const share of propLeagues.length > 1 ? [true, false] : [false])
        for (const l of propLeagues) {
          const need = target - props.length;
          if (need <= 0) return;
          const mine = props.filter((p) => p.league === l.name).length;
          const n = share ? Math.min(need, Math.ceil(target / propLeagues.length) - mine) : need;
          if (n <= 0) continue;
          const got = fillProps(await poolOf(l.key), n, { style: req.style, perGame, skip: fresh ? shownPlayers : undefined, have: propsTaken, upTo });
          if (o.log && got.length) await logCalls(prisma, got.map((g) => asCall("fam", g.pick))).catch(() => 0);
          for (const { pick, stage } of got) {
            propsTaken.push(pick);
            if (avoid.has(propKey(pick.name))) again++;
            if (stage >= 2) stretched++;
            props.push(propLeg(pick, l.name, o.tz, propPickSaid(pick, req.style, stage, req.legs)));
          }
        }
  };

  const games: ReasonedLeg[] = [];
  const gamesTaken: { event: BoardEvent; pick: BoardPick }[] = [];
  let otherLines = 0;
  const starts: string[] = [];
  let inScope = 0;
  let boards: BoardEvent[] | null = null;
  const leagueOf = new Map<string, string>();
  const sportOf = new Map<string, string>();
  // The exchange alone does not say which team is at home: those games are "A vs B", not "A at B".
  const fullBoard = new Set<string>();
  const loadBoards = async () => {
    if (boards) return boards;
    boards = [];
    for (const l of chosen) {
      const free = await freeEvents(l.path, now).catch(() => ({ events: [], full: false }));
      const all = boardOf(localize(free.events, o.region ?? null), now);
      const mine = onlyBooks(all, o.books ?? null);
      for (const e of mine.length ? mine : all) (boards.push(e), leagueOf.set(e.id, l.name), SPORT_KEYS[l.path] && sportOf.set(e.id, SPORT_KEYS[l.path]), free.full && fullBoard.add(e.id));
    }
    starts.push(...boards.filter((e) => Date.parse(e.start) < now + 36 * 3_600_000).map((e) => e.start));
    if (o.scope) {
      const wanted = matcher(o.scope, boards.map((e) => ({ start: e.start, names: [e.home, e.away] })), o.tz ?? undefined, now);
      boards = boards.filter((e) => wanted(e.start, [e.home, e.away]));
      inScope = boards.filter((e) => !e.live && Date.parse(e.start) > now).length;
    }
    return boards;
  };
  // The games the player legs are in, so no game line is laid on top of one unless nothing else is left:
  // a prop and a side or total in the same game move together, and most books only take that as a same-game parlay.
  const hasProp = (e: BoardEvent) =>
    propsTaken.some((g) => Math.abs(Date.parse(g.start) - Date.parse(e.start)) <= 15 * 60_000 && [e.home, e.away].some((side) => (g.teams ?? []).some((t) => t.length >= 4 && side.toLowerCase().includes(t.toLowerCase()))));
  const shownGames = [...avoid].filter((k) => k.startsWith("m:")).map((k) => k.slice(2));
  const gameKeys = [...avoid].filter((k) => k.startsWith("g:")).map((k) => k.slice(2));
  const shownEvents = new Set(gameKeys.map((k) => k.split("|")[0]));
  const shownPicks = new Set(gameKeys.map((k) => k.split("|")[1]).filter(Boolean));
  const shown = (e: BoardEvent) => shownEvents.has(e.id) || shownGames.some((g) => g.includes(e.away) && g.includes(e.home));
  const addGames = async (mode: GameMode) => {
    const need = req.legs - props.length - games.length;
    if (need <= 0) return;
    const all = await loadBoards();
    // A day or times asked for already narrow the games; then no clock limit of its own (Sunday's games on a Friday).
    const x = mode === "fit" ? (o.scope ? { hours: 24 * 8 } : {}) : mode === "later" ? { hours: 24 * 7 } : { hours: 24 * 8, perGame: 2, widen: 0.07 };
    const pool = mode === "same" ? all : all.filter((e) => !hasProp(e));
    // Spread the legs over the leagues asked for, then fill from whichever has more.
    const choose = (list: BoardEvent[], n: number) => {
      const per = Math.ceil(n / Math.max(1, chosen.length));
      const picked: { event: BoardEvent; pick: BoardPick }[] = [];
      for (const l of chosen) picked.push(...pickGameLegs(list.filter((e) => leagueOf.get(e.id) === l.name), req.style, per, now, o.markets, o.side, { ...x, have: [...gamesTaken, ...picked] }));
      const extra = pickGameLegs(list, req.style, n, now, o.markets, o.side, { ...x, have: [...gamesTaken, ...picked] });
      return [...picked.sort((a, b) => (b.pick.fair ?? 0) - (a.pick.fair ?? 0)), ...extra].slice(0, n);
    };
    // New games first; then another bet in a game already shown (the other side, the spread, the total);
    // only then the very same bet again.
    const rows = choose(pool.filter((e) => !shown(e)), need);
    if (rows.length < need && avoid.size) {
      const fresh = choose(pool.filter((e) => !rows.some((r) => r.event.id === e.id)).map((e) => ({ ...e, picks: e.picks.filter((p) => !shownPicks.has(p.id)) })), need - rows.length);
      otherLines += fresh.filter((r) => shown(r.event)).length;
      rows.push(...fresh);
    }
    if (rows.length < need && avoid.size) {
      const same = choose(pool.filter((e) => !rows.some((r) => r.event.id === e.id)), need - rows.length);
      again += same.length;
      rows.push(...same);
    }
    for (const r of rows) {
      gamesTaken.push(r);
      const later = mode !== "fit" && !o.scope && Date.parse(r.event.start) > now + 36 * 3_600_000;
      const how: GameMode = mode === "same" && (hasProp(r.event) || gamesTaken.filter((g) => g.event.id === r.event.id).length > 1) ? "same" : later ? "later" : "fit";
      if (how !== "fit" || mode === "same") stretched++;
      games.push({ kind: "game", league: leagueOf.get(r.event.id) ?? "", title: legName(r.pick), game: `${r.event.away} ${fullBoard.has(r.event.id) ? "at" : "vs"} ${r.event.home} · ${when(r.event.start, o.tz)}`, chance: r.pick.fair as number, market: null, price: r.pick.prices[0].price, book: r.pick.prices[0].title, pick: gamePickSaid(r.event, r.pick, req.style, how, req.legs, o.tz), why: gameReasons(r.event, r.pick), pickId: r.pick.id, key: gameKey(r.event.id, r.pick.id), start: r.event.start, ...betOfGame(sportOf.get(r.event.id), r.event, r.pick) });
    }
  };

  // What was asked first, then whatever gets closest to the count: more player lines (props asked
  // for), the next days' games (no times picked), and last a second bet in a game already used.
  await addProps(propTarget, wantGames ? 1 : 4);
  if (wantGames || props.length < req.legs) await addGames("fit");
  // A mix asked for gets at least one game line, even one sharing a game with a player leg (a one-game night).
  if (wantGames && wantProps && !games.length) await addGames("same");
  if (wantProps && propLeagues.length) await addProps(req.legs - games.length, 4);
  if (!o.scope) await addGames("later");
  await addGames("same");
  if (!boards) await loadBoards();

  const legs = [...props, ...games].slice(0, req.legs);
  if (again && again === legs.length) notes.push("These choices have nothing new right now, so this one repeats legs shown before. Add a league, switch the kind or change the risk for different ones.");
  else if (again) notes.push(`${legs.length - again} of these ${legs.length} ${legs.length - again === 1 ? "is" : "are"} new. The rest were shown before: nothing else fits these choices right now.`);
  else if (otherLines) notes.push(`Only ${new Set(games.map((g) => g.key?.split("|")[0])).size} ${req.starts?.length ? "games start at the times picked" : "games fit these choices"}, so ${otherLines === 1 ? "one leg is another bet" : `${otherLines} legs are other bets`} in a game you have seen.`);
  // Legs from one game win or lose together, and most books only take them as a same-game parlay.
  const gameOfLeg = (l: ReasonedLeg) => (l.kind === "game" ? l.key?.split("|")[0] : (propsTaken.find((p) => propKey(p.name) === l.key)?.game ?? l.game));
  const sameGame = legs.length - new Set(legs.map(gameOfLeg)).size;
  if (sameGame > 0 && propsTaken.length) notes.push(new Set(legs.map(gameOfLeg)).size === 1 ? `All ${legs.length} legs are in one game, so they tend to win or lose together, and most books only take them as a same-game parlay.` : "Some legs share a game, so they tend to win or lose together, and most books only take those as a same-game parlay.");
  if (stretched && legs.length >= req.legs) notes.push(`Not every leg was a first choice: to reach ${req.legs}, Fam went past its best picks, and each added leg says how.`);
  const more = req.starts?.length ? "Pick more start times, add a league or change the risk" : "Add a league or change the risk";
  if (legs.length < req.legs) notes.push(legs.length ? `Only ${legs.length} ${legs.length === 1 ? "leg is" : "legs are"} on offer for what you asked, even counting near misses. ${more} for more.` : `Nothing fits what you asked for right now${req.starts?.length ? " at the times picked" : ": no games still to start with a fair price"}. ${more}.`);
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
export const legFact = (l: ReasonedLeg, k: number) => `Leg ${k + 1}: ${l.title} (${l.league}, ${l.game}), ${pct(l.chance)} to hit${l.price != null ? `, ${american(l.price)}${l.book ? ` at ${l.book}` : ""}` : ""}. Why: ${[l.pick, ...l.why].filter(Boolean).join(" ")}`;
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
    ...legs.map((l, k) => `${k + 1}. ${l.title}${l.league ? ` (${l.league})` : ""}, ${l.game}${l.price != null ? ` (${american(l.price)}${l.book ? ` at ${l.book}` : ""})` : ""}. ${[l.pick, ...l.why].filter(Boolean).join(" ")}`),
    together != null ? `Together at ${[...books][0]}: about ${american(together)}, and ${legs.length === 2 ? "both" : `all ${legs.length}`} hit about ${(chance * 100).toFixed(chance < 0.1 ? 1 : 0)}% of the time by these numbers.` : legs.length > 1 ? `${legs.length === 2 ? "Both" : `All ${legs.length}`} hit about ${(chance * 100).toFixed(chance < 0.1 ? 1 : 0)}% of the time by these numbers. Your book prices the parlay itself.` : "",
    ...notes.filter((n) => !/^(?:All \d+|Both) have to hit/.test(n) && !/different books/.test(n)),
  ].filter(Boolean);
  const brief = [answer[0], ...answer.slice(1 + legs.length)];
  return { answer: answer.join("\n\n"), brief: brief.join("\n\n"), facts: legs.map(legFact), chance };
}

const toAmerican = (p: number) => (p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100));
const decimalToAmericanSafe = (d: number) => (d >= 2 ? Math.round((d - 1) * 100) : -Math.round(100 / Math.max(0.0001, d - 1)));
