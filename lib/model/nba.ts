/**
 * Fam's own NBA projection: what a player should do tonight, as a whole distribution, built before
 * looking at any price. Pure: box score lines in, numbers out.
 *
 * Built the way the best public prop models are built (projexions.io, and the standard
 * minutes-times-rate approach):
 *  1. Minutes. His recent minutes, weighted toward the latest games, then the whole team's rotation
 *     is made to add up to a game's 240: when regulars are out, the minutes they leave go to the
 *     players who are actually playing.
 *  2. Rates. What he does per minute in each stat, weighted toward recent games and pulled toward
 *     his position's usual rate until he has played enough minutes to speak for himself.
 *  3. The team's budget. A team only takes so many shots and grabs so many boards: what the team
 *     usually gets, against what this opponent usually gives up, is shared out among tonight's
 *     players by their minutes and rates. A star sitting moves every teammate's number, not just one.
 *  4. The spread. Minutes are uncertain (foul trouble, blowouts) and so is what he does with them:
 *     a negative binomial count for each minutes outcome, mixed, gives the chance of any line.
 *
 * State is kept as running, decayed sums so a whole season can be replayed one day at a time, each
 * day projected only from the days before it.
 */
import { valueOf } from "@/lib/sports/box-read";
import type { Totals } from "@/lib/sports/box";

export const NBA_STATS = ["points", "rebounds", "assists", "threes", "steals", "blocks"] as const;
export type NbaStat = (typeof NBA_STATS)[number];
/** Lines that are a sum of the stats above. */
export const COMBOS: Record<string, NbaStat[]> = { pra: ["points", "rebounds", "assists"], pr: ["points", "rebounds"], pa: ["points", "assists"], ra: ["rebounds", "assists"] };

export type Params = {
  /** Games for a rate's weight to halve. */
  rateHalfLife: number;
  /** Games for a minutes weight to halve. */
  minutesHalfLife: number;
  /** Minutes of his position's usual rate mixed into his own. */
  shrink: number;
  /** How much of the mean comes from sharing out the team's budget (1) rather than his own rate times minutes (0). */
  share: number;
  /** How strongly the opponent's allowed numbers move the team's budget (0 none, 1 in full). */
  opponent: number;
  /** How hard the rotation's minutes are pushed toward 240 (0 not at all, 1 fully). */
  fill: number;
  /** What last season's numbers are worth once a new one starts, as a share of their weight. */
  carry: number;
  /** How much more a player does at home, as a share (0.02 is 2%). */
  home?: number;
  /** How much less a team's players play on the second night of a back-to-back, as a share of minutes. */
  tired?: number;
  /** Negative binomial size for each stat (higher is tighter); fitted to results. */
  size: Record<string, number>;
  /** How many of a stat usually come at once (points arrive in twos and threes): the count is of these units. */
  unit?: Record<string, number>;
};
export const DEFAULT_PARAMS: Params = {
  rateHalfLife: 20,
  minutesHalfLife: 7,
  shrink: 200,
  share: 0.5,
  opponent: 0.6,
  fill: 0.6,
  carry: 0.5,
  home: 0,
  tired: 0,
  size: { points: 30, rebounds: 25, assists: 20, threes: 12, steals: 8, blocks: 6 },
  unit: { points: 2 },
};

/** One stored line, as the model reads it. */
export type Line = { gameId: string; date: string; playerId: string; name: string; team: string; opp: string; home?: boolean; pos: string; starter: boolean; minutes: number | null; stats: Totals };

type Sums = { w: number; min: number; min2: number; stat: Record<string, number> };
const emptySums = (): Sums => ({ w: 0, min: 0, min2: 0, stat: {} });
type PlayerState = { id: string; name: string; team: string; pos: string; games: number; season: string; rate: Sums; mins: Sums; lastDate: string; starts: number };
type TeamState = { games: number; season: string; for: Record<string, number>; against: Record<string, number>; w: number; aw: number; lastDate?: string };

export type State = { params: Params; players: Map<string, PlayerState>; teams: Map<string, TeamState>; /** League per-minute rates by position, decayed. */ pos: Map<string, Sums> };

export const newState = (params: Params = DEFAULT_PARAMS): State => ({ params, players: new Map(), teams: new Map(), pos: new Map() });

/** The season a date belongs to: "2025" for October 2025 to the next summer. */
export const seasonOf = (iso: string) => {
  const d = new Date(iso);
  return String(d.getUTCMonth() >= 7 ? d.getUTCFullYear() : d.getUTCFullYear() - 1);
};
const halve = (h: number) => Math.pow(0.5, 1 / Math.max(1, h));
const statOf = (t: Totals, s: string) => valueOf(t, s) ?? 0;
const decay = (s: Sums, f: number) => {
  s.w *= f;
  s.min *= f;
  s.min2 *= f;
  for (const k of Object.keys(s.stat)) s.stat[k] *= f;
};

/** Fold one finished game into the state. Call with every line of a day once that day is done. */
export function addGame(st: State, lines: Line[]): void {
  const p = st.params;
  const byTeam = new Map<string, Line[]>();
  for (const l of lines) {
    if (!l.minutes || l.minutes <= 0) continue;
    (byTeam.get(l.team) ?? byTeam.set(l.team, []).get(l.team)!).push(l);
  }
  for (const [team, ls] of byTeam) {
    const season = seasonOf(ls[0].date);
    // The team: what it got, and (for its opponent) what it gave up.
    const opp = ls[0].opp;
    for (const [key, side] of [[team, "for"], [opp, "against"]] as const) {
      const t = st.teams.get(key) ?? { games: 0, season, for: {}, against: {}, w: 0, aw: 0 };
      if (t.season !== season) {
        for (const k of Object.keys(t.for)) t.for[k] *= p.carry;
        for (const k of Object.keys(t.against)) t.against[k] *= p.carry;
        t.w *= p.carry;
        t.aw *= p.carry;
        t.season = season;
      }
      const f = halve(p.rateHalfLife);
      const bag = side === "for" ? t.for : t.against;
      for (const k of Object.keys(bag)) bag[k] *= f;
      if (side === "for") t.w = t.w * f + 1;
      else t.aw = t.aw * f + 1;
      for (const s of NBA_STATS) bag[s] = (bag[s] ?? 0) + ls.reduce((a, l) => a + statOf(l.stats, s), 0);
      if (side === "for") {
        t.games++;
        t.lastDate = ls[0].date;
      }
      st.teams.set(key, t);
    }
    for (const l of ls) {
      const me = st.players.get(l.playerId) ?? { id: l.playerId, name: l.name, team: l.team, pos: l.pos, games: 0, season, rate: emptySums(), mins: emptySums(), lastDate: l.date, starts: 0 };
      if (me.season !== season) {
        decay(me.rate, p.carry);
        decay(me.mins, p.carry * 0.6);
        me.starts *= p.carry;
        me.season = season;
      }
      decay(me.rate, halve(p.rateHalfLife));
      decay(me.mins, halve(p.minutesHalfLife));
      me.starts *= halve(p.minutesHalfLife);
      const m = l.minutes!;
      me.rate.w += 1;
      me.rate.min += m;
      me.mins.w += 1;
      me.mins.min += m;
      me.mins.min2 += m * m;
      if (l.starter) me.starts += 1;
      for (const s of NBA_STATS) me.rate.stat[s] = (me.rate.stat[s] ?? 0) + statOf(l.stats, s);
      me.games++;
      me.team = l.team;
      me.name = l.name;
      if (l.pos) me.pos = l.pos;
      me.lastDate = l.date;
      st.players.set(l.playerId, me);
      // The position's league rate, decayed slowly.
      const g = st.pos.get(me.pos) ?? emptySums();
      decay(g, 0.9995);
      g.min += m;
      for (const s of NBA_STATS) g.stat[s] = (g.stat[s] ?? 0) + statOf(l.stats, s);
      st.pos.set(me.pos, g);
    }
  }
}

export type Projection = {
  playerId: string;
  name: string;
  team: string;
  opp: string;
  /** Minutes expected, and how unsure (one standard deviation). */
  minutes: number;
  minutesSd: number;
  /** Expected count for each stat. */
  mean: Record<string, number>;
  /** How many games of his the numbers rest on. */
  games: number;
};

const perMinute = (st: State, me: PlayerState, s: string) => {
  const g = st.pos.get(me.pos);
  const prior = g && g.min > 0 ? (g.stat[s] ?? 0) / g.min : 0;
  return ((me.rate.stat[s] ?? 0) + st.params.shrink * prior) / (me.rate.min + st.params.shrink);
};
const leagueFor = (st: State, s: string) => {
  const per = [...st.teams.values()].filter((t) => t.w > 0).map((t) => (t.for[s] ?? 0) / t.w);
  return per.length ? per.reduce((a, b) => a + b, 0) / per.length : 0;
};

/**
 * Tonight's numbers for one team's players. `playing` is who is expected to play (the ids); anyone
 * else in the rotation is treated as out, and his minutes and share go to those who play.
 */
export function projectTeam(st: State, team: string, opp: string, playing: string[], game: { home?: boolean | null; start?: string } = {}): Projection[] {
  const p = st.params;
  const last = st.teams.get(team)?.lastDate;
  // Played the night before: tip-offs under 30 hours apart.
  const tired = game.start && last && Date.parse(game.start) - Date.parse(last) < 30 * 3_600_000 ? 1 - (p.tired ?? 0) : 1;
  const venue = game.home == null ? 1 : game.home ? 1 + (p.home ?? 0) : 1 - (p.home ?? 0);
  const mine = playing.map((id) => st.players.get(id)).filter((x): x is PlayerState => !!x && x.mins.w > 0);
  if (!mine.length) return [];
  // 1. Minutes, then the rotation pushed toward a game's 240.
  const raw = new Map(mine.map((m) => [m.id, m.mins.min / m.mins.w]));
  const rotation = mine.filter((m) => raw.get(m.id)! >= 12);
  const total = rotation.reduce((a, m) => a + raw.get(m.id)!, 0);
  const scale = total > 0 ? Math.pow(240 / total, p.fill) : 1;
  const minutes = new Map(mine.map((m) => [m.id, Math.min(44, raw.get(m.id)! * (raw.get(m.id)! >= 12 ? scale : 1) * (raw.get(m.id)! >= 28 ? tired : 1))]));
  // 2 and 3. Each stat: his own rate times minutes, and his share of the team's budget against this opponent.
  const T = st.teams.get(team);
  const O = st.teams.get(opp);
  const out = mine.map((m) => {
    const v = m.mins.min2 / m.mins.w - (m.mins.min / m.mins.w) ** 2;
    const sd = Math.max(3, Math.sqrt(Math.max(0, (v * m.mins.w + 30 * 4) / (m.mins.w + 4))));
    return { playerId: m.id, name: m.name, team, opp, minutes: round(minutes.get(m.id)!, 1), minutesSd: round(sd, 1), mean: {} as Record<string, number>, games: m.games };
  });
  for (const s of NBA_STATS) {
    const lg = leagueFor(st, s);
    const allowed = O && O.aw > 0 && lg > 0 ? (O.against[s] ?? 0) / O.aw / lg : 1;
    const oppFactor = Math.pow(Math.max(0.6, Math.min(1.5, allowed)), p.opponent);
    const own = mine.map((m) => perMinute(st, m, s) * minutes.get(m.id)!);
    const sum = own.reduce((a, b) => a + b, 0);
    const budget = T && T.w > 0 ? ((T.for[s] ?? 0) / T.w) * oppFactor : sum * oppFactor;
    mine.forEach((m, i) => {
      const alone = own[i] * oppFactor;
      const shared = sum > 0 ? (budget * own[i]) / sum : alone;
      out[i].mean[s] = round((p.share * shared + (1 - p.share) * alone) * venue, 2);
    });
  }
  return out;
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

/** Ten equally likely minutes outcomes around the expected minutes, kept between 0 and 48. */
function minuteOutcomes(m: number, sd: number): number[] {
  const z = [-1.645, -1.036, -0.674, -0.385, -0.126, 0.126, 0.385, 0.674, 1.036, 1.645];
  return z.map((k) => Math.max(0, Math.min(48, m + k * sd)));
}

/** Negative binomial probabilities 0..max for a mean and size (size → ∞ is Poisson). */
function nbPmf(mu: number, size: number, max: number): number[] {
  const out = new Array(max + 1).fill(0);
  if (mu <= 0) {
    out[0] = 1;
    return out;
  }
  const q = mu / (size + mu);
  out[0] = Math.pow(size / (size + mu), size);
  for (let x = 1; x <= max; x++) out[x] = (out[x - 1] * (x - 1 + size) * q) / x;
  return out;
}

/**
 * The chance of each count, 0 to `max`, of one stat (or a sum of stats, treated as one count with
 * the parts' mean and the widest size among them, a conservative choice).
 */
export function distribution(pr: Projection, stat: string, params: Params = DEFAULT_PARAMS, max = 80): number[] {
  const parts = COMBOS[stat] ?? [stat];
  const mean = parts.reduce((a, s) => a + (pr.mean[s] ?? 0), 0);
  const size = Math.min(...parts.map((s) => params.size[s] ?? 15)) * (parts.length > 1 ? 1.4 : 1);
  // A sum with points in it moves in points' units, scaled by how much of it is points.
  const share = mean > 0 ? (pr.mean.points ?? 0) / mean : 0;
  const unit = parts.length > 1 ? 1 + ((params.unit?.points ?? 1) - 1) * (parts.includes("points") ? share : 0) : params.unit?.[stat] ?? 1;
  const out = new Array(max + 1).fill(0);
  if (!(pr.minutes > 0)) {
    out[0] = 1;
    return out;
  }
  for (const m of minuteOutcomes(pr.minutes, pr.minutesSd)) {
    const mu = (mean * m) / pr.minutes;
    if (unit <= 1) {
      const pmf = nbPmf(mu, size, max);
      for (let x = 0; x <= max; x++) out[x] += pmf[x] / 10;
      continue;
    }
    // Count units, then spread each unit total over the whole numbers within a unit of it (a
    // triangle, so the mean stays put): a 2-point unit lands on every total, odd ones included.
    const pmf = nbPmf(mu / unit, size, Math.ceil(max / unit));
    for (let y = 0; y < pmf.length; y++) {
      const c = y * unit;
      const from = Math.max(0, Math.ceil(c - unit + 1e-9));
      const to = Math.min(max, Math.floor(c + unit - 1e-9));
      let total = 0;
      for (let j = from; j <= to; j++) total += 1 - Math.abs(j - c) / unit;
      if (total <= 0) continue;
      for (let j = from; j <= to; j++) out[j] += (pmf[y] * (1 - Math.abs(j - c) / unit)) / total / 10;
    }
  }
  return out;
}

/** The chance he goes over a line ("20+" is over 19.5). */
export function overChance(dist: number[], line: number): number {
  let p = 0;
  for (let x = Math.floor(line) + 1; x < dist.length; x++) p += dist[x];
  return Math.min(0.999, Math.max(0.001, p));
}

/** The value of a stat in a stored line, sums included. */
export const lineValue = (stats: Totals, stat: string) => valueOf(stats, stat);
