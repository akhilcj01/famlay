import "server-only";
import { PROP_SERIES, propPrices } from "@/lib/books/player-props";
import { prisma } from "@/lib/db";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { allowedLately, defenceTable, nameKey, statValue, type Row } from "@/lib/sports/box-read";
import { seasonRows } from "@/lib/sports/box-store";
import { slateOn } from "@/lib/sports/feed";
import { POSITION_NAMES, sitChance, type Injury } from "@/lib/sports/roster";
import { depthOf, injuriesOf, positionOf, type Depth } from "@/lib/sports/roster-store";
import { START, dayOfEvent, estimate, trustCap, type Features, type Tuned, type Weights } from "./learn";
import { chances, tonight } from "@/lib/model/nba-live";
import { NBA_FROZEN } from "@/lib/model/nba-params";
import type { Projection } from "@/lib/model/nba";

/**
 * Every priced player line on the next slate, with what the app knows about it: his last ten and
 * his season, the opponent against his position (five basketball positions from the depth charts),
 * who is out on his team and what he has done without them, his own injury status, and the app's
 * own chance from those (lib/advisor/learn.ts). This is what Fam picks from and what is written
 * down each day to learn from.
 */
export type Candidate = {
  name: string;
  playerId: string;
  team: string;
  /** The opponent's abbreviation, "" when the game could not be matched. */
  opp: string;
  home: boolean | null;
  league: string;
  stat: string;
  /** Over this: "20+" is 19.5. */
  line: number;
  /** The market's chance. */
  chance: number;
  /** The app's own chance. */
  estimate: number;
  hit: number;
  of: number;
  seasonHit: number;
  seasonOf: number;
  average: number;
  /** Minutes a game this season (basketball), null in football. */
  minutes: number | null;
  day: string;
  features: Features;
  /** His own injury status, "" when not on the report. */
  status: string;
  note: string;
  /** His depth chart position and whether he is listed first there. */
  pos: string;
  starter: boolean;
  /** Teammates out, with his average with and without them in this stat. */
  without: { name: string; status: string; without: number; with: number; games: number }[];
  /** When his game starts (ISO): its scheduled start, or the market's close where the game was not found. */
  start: string;
  /** Which game it is, the same for both teams' players: for one pick a game. */
  game: string;
  /** Both teams' names as the game feed has them (full name, place, nickname), to match the game on another feed. */
  teams?: string[];
  /** What the opponent gives up to his position in this stat, and the league's average. */
  defence: { perGame: number; league: number; lately: number | null; rank: number; of: number; to: string } | null;
  /** Fam's own projection (NBA): his expected minutes and number in this stat, and the chance of this line from it alone. */
  projection?: { mean: number; minutes: number; chance: number; /** Once trusted: the worst American price still worth taking the over at. */ goodTo?: number | null };
};

const WEIGHTS_KEY = "weights:props";
let kept: { at: number; tuned: Tuned | null } | null = null;
/** The weights the morning job last fitted, or the starting ones. */
export async function currentWeights(): Promise<{ weights: Weights; tuned: Tuned | null }> {
  if (!kept || Date.now() - kept.at > 10 * 60_000) {
    const row = await prisma.modelState.findUnique({ where: { key: WEIGHTS_KEY } }).catch(() => null);
    let tuned: Tuned | null = null;
    try {
      tuned = row ? (JSON.parse(row.value) as Tuned) : null;
    } catch {
      tuned = null;
    }
    kept = { at: Date.now(), tuned };
  }
  return { weights: kept.tuned?.weights ?? START, tuned: kept.tuned };
}
export async function saveWeights(t: Tuned): Promise<void> {
  await prisma.modelState.upsert({ where: { key: WEIGHTS_KEY }, create: { key: WEIGHTS_KEY, value: JSON.stringify(t) }, update: { value: JSON.stringify(t) } });
  kept = { at: Date.now(), tuned: t };
}

/** American odds for a break-even chance, or null when no price is worth it. */
const goodTo = (p: number) => (p <= 0.02 || p >= 0.98 ? null : p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const clip = (n: number, lim: number) => Math.max(-lim, Math.min(lim, n));
const etDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)).replace(/-/g, "");

/** Rows with each player's depth chart position in place of the box score's G, F or C, where the depth chart has him. */
export function withPositions(rows: Row[], depth: Depth | null): Row[] {
  if (!depth) return rows;
  return rows.map((r) => {
    const pos = positionOf(depth, r.playerId);
    return pos ? { ...r, pos } : r;
  });
}

/** A team's regulars (real minutes or yards in at least 40% of its games), by player id. */
function regulars(rows: Row[], team: string): Map<string, { name: string; games: Set<string>; first: string }> {
  const games = new Set<string>();
  const mates = new Map<string, { name: string; games: Set<string>; weight: number; first: string }>();
  for (const r of rows) {
    if (r.team !== team) continue;
    games.add(r.gameId);
    const m = mates.get(r.playerId) ?? { name: r.name, games: new Set<string>(), weight: 0, first: r.date };
    m.games.add(r.gameId);
    if (r.date < m.first) m.first = r.date;
    m.weight += r.minutes ?? (r.stats.passYards ?? 0) + (r.stats.rushYards ?? 0) + (r.stats.recYards ?? 0);
    mates.set(r.playerId, m);
  }
  const byMinutes = rows.some((r) => r.team === team && r.minutes != null);
  return new Map([...mates].filter(([, m]) => m.games.size >= games.size * 0.4 && m.weight / m.games.size >= (byMinutes ? 18 : 25)));
}

export type SlateContext = { rows: Row[]; injuries: Injury[]; depth: Depth | null; weights: Weights; /** How far the app's chance may sit from the market's (trustCap). */ cap?: number };

/** Load what the candidates are built from. */
export async function slateContext(league: string, now = Date.now()): Promise<SlateContext> {
  const [rows, injuries, depth, w] = await Promise.all([seasonRows(prisma, league, now).catch(() => [] as Row[]), injuriesOf(league, now).catch(() => [] as Injury[]), depthOf(prisma, league).catch(() => null), currentWeights()]);
  return { rows: withPositions(rows, depth), injuries, depth, weights: w.weights, cap: trustCap(w.tuned) };
}

/**
 * The next slate's priced lines for some stats, every rung whose market chance is inside `range`,
 * with the app's chance on each. Players listed out or doubtful are left out: their lines would be
 * voided anyway, and a pick on someone who sits is no pick. Games already under way are left out too.
 */
export async function slateCandidates(league: string, stats: string[], o: { now?: number; range?: [number, number]; ctx?: SlateContext; /** Keep games already under way (only for checking the pipeline by hand). */ started?: boolean } = {}): Promise<Candidate[]> {
  const now = o.now ?? Date.now();
  const range = o.range ?? [0.12, 0.92];
  if (!BOX_LEAGUES[league]) return [];
  const ctx = o.ctx ?? (await slateContext(league, now));
  const { rows, injuries, depth, weights } = ctx;
  const cap = ctx.cap ?? trustCap(null);
  if (!rows.length) return [];
  const byName = new Map<string, Row[]>();
  for (const r of rows) {
    const k = nameKey(r.name);
    (byName.get(k) ?? byName.set(k, []).get(k)!).push(r);
  }
  const hurt = new Map<string, Injury>();
  for (const i of injuries) {
    if (i.id) hurt.set(i.id, i);
    hurt.set(`n:${nameKey(i.name)}`, i);
  }
  const injuryOf = (id: string, name: string) => hurt.get(id) ?? hurt.get(`n:${nameKey(name)}`) ?? null;
  const games = new Map<string, Awaited<ReturnType<typeof slateOn>>>();
  const gameOf = async (day: string, team: string) => {
    if (!games.has(day)) games.set(day, await slateOn(`${BOX_LEAGUES[league].sport}/${BOX_LEAGUES[league].path}`, day, now).catch(() => []));
    return games.get(day)!.find((g) => g.home.abbr === team || g.away.abbr === team) ?? null;
  };
  const regularsOf = new Map<string, ReturnType<typeof regulars>>();
  const tables = new Map<string, { table: ReturnType<typeof defenceTable>; league: number }>();
  const tableFor = (stat: string, pos: string) => {
    const key = `${stat}|${pos}`;
    if (!tables.has(key)) {
      const table = defenceTable(rows, stat, pos);
      tables.set(key, { table, league: mean([...table.values()].map((a) => a.perGame)) });
    }
    return tables.get(key)!;
  };

  const projected = new Map<string, Projection[]>();
  const projectionOf = (team: string, opp: string, id: string, game: { home?: boolean | null; start?: string }) => {
    if (league !== "nba" || !opp) return null;
    if (!projected.has(team)) projected.set(team, tonight(rows, injuries, team, opp, now, game));
    return projected.get(team)!.find((p) => p.playerId === id) ?? null;
  };
  const out: Candidate[] = [];
  for (const stat of stats) {
    if (!PROP_SERIES[league]?.[stat]) continue;
    const prices = await propPrices(league, stat, now).catch(() => new Map());
    if (!prices.size) continue;
    const soonest = Math.min(...[...prices.values()].map((p) => Date.parse(p.closes)).filter(Number.isFinite));
    for (const [key, p] of prices) {
      if (Date.parse(p.closes) - soonest > 36 * 3_600_000) continue;
      const mine = byName.get(key) ?? [];
      const values = mine.map((r) => statValue(league, r.stats, stat)).filter((v): v is number => v != null);
      if (values.length < (league === "nfl" ? 4 : 6)) continue;
      const me = mine[0];
      const injury = injuryOf(me.playerId, me.name);
      const sit = injury ? sitChance(injury.status) : 0;
      if (sit >= 0.75) continue;
      const day = dayOfEvent(p.event) ?? etDay(now);
      const game = await gameOf(day, me.team);
      if (game && game.state !== "pre" && !o.started) continue;
      const opp = game ? (game.home.abbr === me.team ? game.away.abbr : game.home.abbr) : "";
      // Teammates out tonight who are regulars, and what he has done in the games they missed.
      if (!regularsOf.has(me.team)) regularsOf.set(me.team, regulars(rows, me.team));
      const without: Candidate["without"] = [];
      let matesShift = 0;
      for (const [id, mate] of regularsOf.get(me.team)!) {
        if (id === me.playerId) continue;
        const inj = injuryOf(id, mate.name);
        if (!inj || sitChance(inj.status) < 0.75) continue;
        // Only games since he joined the team: before a trade he was not "out", he was elsewhere.
        const a = mine.filter((r) => !mate.games.has(r.gameId) && r.date >= mate.first).map((r) => statValue(league, r.stats, stat)).filter((v): v is number => v != null);
        const b = mine.filter((r) => mate.games.has(r.gameId)).map((r) => statValue(league, r.stats, stat)).filter((v): v is number => v != null);
        if (a.length < 3 || b.length < 3) continue;
        const w = { name: mate.name, status: inj.status.toLowerCase(), without: round1(mean(a)), with: round1(mean(b)), games: a.length };
        without.push(w);
        matesShift += ((w.without - w.with) / Math.max(1, w.with)) * (a.length / (a.length + 8));
      }
      // The opponent against his position: the depth chart's where it has him, else the box score's group.
      const pos = positionOf(depth, me.playerId) || (league === "nba" ? me.pos : "");
      let defence: Candidate["defence"] = null;
      let defShift = 0;
      if (opp) {
        const t = tableFor(stat, pos);
        const a = t.table.get(opp);
        if (a && a.of >= 20 && a.games >= 3 && t.league > 0) {
          const lately = a.games > 10 ? allowedLately(rows, opp, stat, pos) : null;
          const given = lately ? (a.perGame + lately.perGame) / 2 : a.perGame;
          defShift = clip((given - t.league) / t.league, 0.5);
          defence = { perGame: a.perGame, league: round1(t.league), lately: lately?.perGame ?? null, rank: a.rank, of: a.of, to: POSITION_NAMES[pos] ?? "everyone" };
        }
      }
      const last = values.slice(0, 10);
      const pr = projectionOf(me.team, opp, me.playerId, { home: game ? game.home.abbr === me.team : null, start: game?.start });
      for (const rung of p.rungs) {
        if (rung.chance < range[0] || rung.chance > range[1]) continue;
        const features: Features = { m: rung.chance, hit: last.filter((v) => v > rung.line).length, of: last.length, seasonHit: values.filter((v) => v > rung.line).length, seasonOf: values.length, def: Math.round(defShift * 1000) / 1000, mates: Math.round(clip(matesShift, 0.4) * 1000) / 1000, sit };
        const sim = pr && pr.mean.points != null && stat !== "doubleDouble" && stat !== "tripleDouble" ? chances(pr, stat, rung.line, rung.chance) : null;
        const parts = stat === "pra" ? ["points", "rebounds", "assists"] : stat === "pr" ? ["points", "rebounds"] : stat === "pa" ? ["points", "assists"] : stat === "ra" ? ["rebounds", "assists"] : [stat];
        out.push({
          name: me.name,
          playerId: me.playerId,
          team: me.team,
          opp,
          home: game ? game.home.abbr === me.team : null,
          league,
          stat,
          line: rung.line,
          chance: rung.chance,
          // The projection takes over Fam's chance only once a held-out season showed it adds to the market.
          estimate: sim?.blended != null && NBA_FROZEN.trusted ? Math.round(Math.min(rung.chance + 0.1, Math.max(rung.chance - 0.1, sim.blended)) * 1000) / 1000 : estimate(features, weights, cap),
          hit: features.hit,
          of: features.of,
          seasonHit: features.seasonHit,
          seasonOf: features.seasonOf,
          average: round1(mean(values)),
          minutes: mine.some((r) => r.minutes != null) ? round1(mean(mine.map((r) => r.minutes ?? 0))) : null,
          day,
          start: game?.start ?? p.closes,
          game: game?.id ?? [me.team, opp || "?"].sort().join("|"),
          teams: game ? [game.home, game.away].flatMap((t) => [t.name, t.location, t.mascot, t.short]).filter(Boolean) : [],
          features,
          status: injury?.status ?? "",
          note: injury?.note ?? "",
          pos,
          starter: depth?.players[me.playerId]?.rank === 0,
          without,
          defence,
          ...(sim && pr ? { projection: { mean: round1(parts.reduce((a, k) => a + (pr.mean[k] ?? 0), 0)), minutes: Math.round(pr.minutes), chance: Math.round(sim.model * 1000) / 1000, goodTo: NBA_FROZEN.trusted && sim.blended != null ? goodTo(sim.blended - NBA_FROZEN.edgeBar) : null } } : {}),
        });
      }
    }
  }
  return out;
}
