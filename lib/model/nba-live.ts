/**
 * Fam's NBA projection for tonight's games, from the stored box scores and the injury report:
 * the season replayed one day at a time into the model's state (lib/model/nba.ts), then each team's
 * rotation projected with anyone listed out (or doubtful) left out, so the minutes and shots they
 * leave go to the players who are playing. Kept in memory for five minutes per server.
 */
import { nameKey, type Row } from "@/lib/sports/box-read";
import type { Injury } from "@/lib/sports/roster";
import { sitChance } from "@/lib/sports/roster";
import { addGame, distribution, newState, overChance, projectTeam, type Params, type Projection, type State } from "./nba";
import { NBA_FROZEN } from "./nba-params";

const etDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)).replace(/-/g, "");

/** The model's state after every stored game, oldest first, one day at a time. */
export function stateFrom(rows: Row[], params: Params = NBA_FROZEN.params): State {
  const st = newState(params);
  const byDay = new Map<string, Row[]>();
  for (const r of rows) {
    const d = etDay(r.date);
    (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(r);
  }
  // The box score's G, F or C, as the backtest had them (the depth chart's five positions are finer).
  const group = (pos: string) => (/^(PG|SG|G)$/.test(pos) ? "G" : /^(SF|PF|F)$/.test(pos) ? "F" : pos === "C" ? "C" : pos);
  for (const d of [...byDay.keys()].sort()) addGame(st, byDay.get(d)!.map((r) => ({ ...r, pos: group(r.pos), starter: false })));
  return st;
}

/**
 * Who a team is expected to play tonight: anyone who played in one of its last ten games and is
 * still with it, less those listed out or doubtful.
 */
export function expectedToPlay(st: State, rows: Row[], team: string, injuries: Injury[]): { playing: string[]; out: string[] } {
  const games: string[] = [];
  const recent = new Set<string>();
  for (const r of rows) {
    if (r.team !== team) continue;
    if (!games.includes(r.gameId)) {
      if (games.length >= 10) break;
      games.push(r.gameId);
    }
    recent.add(r.playerId);
  }
  const hurt = new Map<string, number>();
  for (const i of injuries) {
    const s = sitChance(i.status);
    if (i.id) hurt.set(i.id, s);
    hurt.set(`n:${nameKey(i.name)}`, s);
  }
  const playing: string[] = [];
  const out: string[] = [];
  for (const id of recent) {
    const me = st.players.get(id);
    if (!me || me.team !== team) continue;
    const sit = hurt.get(id) ?? hurt.get(`n:${nameKey(me.name)}`) ?? 0;
    (sit >= 0.75 ? out : playing).push(id);
  }
  return { playing, out };
}

let kept: { at: number; size: number; st: State } | null = null;
/** Tonight's projection for every player on one team. */
export function tonight(rows: Row[], injuries: Injury[], team: string, opp: string, now = Date.now(), game: { home?: boolean | null; start?: string } = {}): Projection[] {
  if (!kept || now - kept.at > 5 * 60_000 || kept.size !== rows.length) kept = { at: now, size: rows.length, st: stateFrom(rows) };
  const { playing } = expectedToPlay(kept.st, rows, team, injuries);
  return projectTeam(kept.st, team, opp, playing, game);
}

/** The model's own chance of an over, and its chance after weighing the market the way the backtest chose. */
export function chances(pr: Projection, stat: string, line: number, market: number | null): { model: number; blended: number | null } {
  const model = overChance(distribution(pr, stat, NBA_FROZEN.params), line);
  if (market == null) return { model, blended: null };
  const lg = (p: number) => Math.log(Math.min(0.995, Math.max(0.005, p)) / (1 - Math.min(0.995, Math.max(0.005, p))));
  const b = NBA_FROZEN.blend;
  return { model, blended: 1 / (1 + Math.exp(-(b * lg(model) + (1 - b) * lg(market)))) };
}
