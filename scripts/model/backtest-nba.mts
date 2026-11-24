/**
 * Walk-forward backtest of Fam's NBA projection (lib/model/nba.ts) against Kalshi's real pre-game
 * prices. Rules, frozen before the held-out season is looked at:
 *  - Every day is projected only from the days before it; prices are the last quote before tip-off.
 *  - Who plays is who appeared in the box score (the lineup is known at tip-off, as the market knows it).
 *  - Settings are tuned on 2025-26 only (lowest log loss), the blend with the market and the edge
 *    needed to bet are chosen on 2025-26 only, then 2026-27 is scored once with all of it frozen.
 *  - A bet is bought at the ask (yes) or 1 − bid (no), with Kalshi's fee, one bet per player and
 *    stat a night (his best rung), one unit staked.
 *  - Placebo: the same rules with the model's chances shuffled among the night's lines; the real
 *    model must beat nearly all of them. Confidence intervals bootstrap whole nights.
 *   npx tsx --conditions=react-server scripts/model/backtest-nba.mts [--quick]
 */
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { nameKey } from "@/lib/sports/box-read";
import { DEFAULT_PARAMS, addGame, distribution, lineValue, newState, overChance, projectTeam, seasonOf, type Line, type Params, type Projection } from "@/lib/model/nba";
import { dayOfEvent } from "@/lib/advisor/learn";

const DIR = new URL("./.data/", import.meta.url).pathname;
const SERIES: Record<string, string> = { KXNBAPTS: "points", KXNBAREB: "rebounds", KXNBAAST: "assists", KXNBA3PT: "threes" };
const quick = process.argv.includes("--quick");
const etDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso)).replace(/-/g, "");
const clampP = (p: number) => Math.min(0.995, Math.max(0.005, p));
const logit = (p: number) => Math.log(clampP(p) / (1 - clampP(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const ll = (p: number, y: boolean) => -Math.log(clampP(y ? p : 1 - p));
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const fee = (price: number) => 0.07 * price * (1 - price);

// ---- data
const db = new PrismaClient();
const raw = await db.playerGame.findMany({ where: { league: "nba" }, orderBy: { date: "asc" } });
await db.$disconnect();
const lines: Line[] = raw.map((r) => ({ gameId: r.gameId, date: r.date.toISOString(), playerId: r.playerId, name: r.name, team: r.team, opp: r.opp, home: r.home, pos: r.pos, starter: r.starter, minutes: r.minutes, stats: JSON.parse(r.stats) }));
const days = new Map<string, Line[]>();
for (const l of lines) (days.get(etDay(l.date)) ?? days.set(etDay(l.date), []).get(etDay(l.date))!).push(l);
const dayList = [...days.keys()].sort();

type Rung = { day: string; stat: string; key: string; line: number; yes: boolean; quotes: [number, number, number][] };
const rungs = new Map<string, Rung[]>(); // day|nameKey -> rungs
let rungCount = 0;
for (const [series, stat] of Object.entries(SERIES)) {
  const file = `${DIR}quotes-${series}.jsonl`;
  if (!existsSync(file)) continue;
  for (const row of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
    const e = JSON.parse(row);
    const day = dayOfEvent(String(e.event).split("-")[1] ?? "");
    if (!day) continue;
    for (const r of e.rungs) {
      const k = `${day}|${nameKey(r.name)}`;
      (rungs.get(k) ?? rungs.set(k, []).get(k)!).push({ day, stat, key: nameKey(r.name), line: r.line, yes: r.yes, quotes: r.quotes });
      rungCount++;
    }
  }
}
console.log(`${lines.length} box lines over ${dayList.length} days (${dayList[0]}–${dayList.at(-1)}); ${rungCount} settled rungs`);

const TRAIN = "2025";
// ---- replay
type Fit = { stat: string; pr: Projection; actual: number };
let fits: Fit[] = [];
type Rec = { day: string; season: string; stat: string; name: string; line: number; yes: boolean; actual: number; pr: Projection; bid: number | null; ask: number | null; mid: number | null; early: number | null };
function replay(params: Params, fresh = false): Rec[] {
  fits = [];
  let st = newState(params);
  const out: Rec[] = [];
  let season = "";
  for (const day of dayList) {
    // Fresh: each season starts from nothing, as a store holding only this season's games would.
    const s = seasonOf(`${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}T12:00:00Z`);
    if (fresh && s !== season) st = newState(params);
    season = s;
    const today = days.get(day)!;
    const games = new Map<string, Line[]>();
    for (const l of today) (games.get(l.gameId) ?? games.set(l.gameId, []).get(l.gameId)!).push(l);
    for (const g of games.values()) {
      const tip = Date.parse(g[0].date) / 1000;
      for (const team of new Set(g.map((l) => l.team))) {
        const mine = g.filter((l) => l.team === team && (l.minutes ?? 0) > 0);
        const opp = mine[0]?.opp ?? "";
        for (const pr of projectTeam(st, team, opp, mine.map((l) => l.playerId), { home: mine[0]?.home, start: g[0].date })) {
          if (pr.games < 8) continue;
          if (s === TRAIN && pr.minutes >= 15) {
            const me = mine.find((l) => l.playerId === pr.playerId)!;
            for (const stat of Object.values(SERIES)) fits.push({ stat, pr, actual: lineValue(me.stats, stat) ?? 0 });
          }
          const found = rungs.get(`${day}|${nameKey(pr.name)}`);
          if (!found) continue;
          const me = mine.find((l) => l.playerId === pr.playerId)!;
          for (const r of found) {
            const actual = lineValue(me.stats, r.stat);
            if (actual == null) continue;
            // A rung whose settlement disagrees with the box score is a different player or a bad match.
            if (actual > r.line !== r.yes) continue;
            const before = r.quotes.filter((q) => q[0] <= tip && q[0] >= tip - 30 * 3600 && q[1] > 0 && q[2] < 1 && q[2] > q[1] && q[2] - q[1] <= 0.2);
            const q = before.at(-1);
            const e = before.filter((x) => x[0] <= tip - 5 * 3600).at(-1);
            out.push({ day, season: seasonOf(g[0].date), stat: r.stat, name: pr.name, line: r.line, yes: r.yes, actual, pr, bid: q?.[1] ?? null, ask: q?.[2] ?? null, mid: q ? (q[1] + q[2]) / 2 : null, early: e ? (e[1] + e[2]) / 2 : null });
          }
        }
      }
    }
    addGame(st, today);
  }
  return out;
}
const modelP = (r: Rec, params: Params) => overChance(distribution(r.pr, r.stat, params), r.line);
const lossOn = (recs: Rec[], params: Params) => mean(recs.map((r) => ll(modelP(r, params), r.yes)));
/** How surprised the whole distribution was by what he actually did: lower is better. */
const nll = (fs: Fit[], params: Params) => mean(fs.map((f) => -Math.log(Math.max(1e-6, distribution(f.pr, f.stat, params)[Math.min(80, f.actual)] ?? 1e-6))));

// ---- tune on 2025-26 only
let params: Params = { ...DEFAULT_PARAMS, size: { ...DEFAULT_PARAMS.size }, unit: { ...DEFAULT_PARAMS.unit } };
const GRID: Partial<Record<keyof Params, number[]>> = {
  rateHalfLife: [8, 14, 20, 30, 45],
  minutesHalfLife: [3, 5, 7, 10, 15],
  shrink: [10, 25, 50, 100, 200, 400],
  share: [0, 0.25, 0.5, 0.75, 1],
  opponent: [0, 0.3, 0.6, 1],
  fill: [0, 0.3, 0.6, 1],
  carry: [0.2, 0.5, 0.8],
  home: [0, 0.015, 0.03, 0.05],
  tired: [0, 0.03, 0.06, 0.1],
};
const fitSizes = (_: unknown, p: Params) => {
  for (const s of Object.values(SERIES)) {
    const mine = fits.filter((r) => r.stat === s).filter((_, i) => i % 3 === 0);
    if (!mine.length) continue;
    let best = p.size[s];
    let bestLoss = Infinity;
    for (const size of [4, 6, 8, 10, 12, 15, 20, 25, 30, 40, 60, 100, 1000]) {
      const l = nll(mine, { ...p, size: { ...p.size, [s]: size } });
      if (l < bestLoss) (bestLoss = l), (best = size);
    }
    p.size[s] = best;
  }
  // Points' unit, then its size again.
  const pts = fits.filter((r) => r.stat === "points").filter((_, i) => i % 3 === 0);
  let bestUnit = p.unit?.points ?? 1;
  let bestU = Infinity;
  for (const u of [1, 1.5, 2, 2.5, 3, 3.5, 4]) {
    for (const size of [6, 10, 20, 50, 100, 300, 1000]) {
      const l = nll(pts, { ...p, size: { ...p.size, points: size }, unit: { ...p.unit, points: u } });
      if (l < bestU) (bestU = l), (bestUnit = u), (p.size.points = size);
    }
  }
  p.unit = { ...p.unit, points: bestUnit };
};
let recs = replay(params);
let train = recs.filter((r) => r.season === TRAIN);
fitSizes(train, params);
const sample = () => fits.filter((_, i) => i % 3 === 0);
let bestLoss = nll(sample(), params);
const bias = () => Object.fromEntries(Object.values(SERIES).map((s) => [s, +mean(fits.filter((f) => f.stat === s).map((f) => f.actual - f.pr.mean[s])).toFixed(2)]));
console.log(`start: ${fits.length} training player-stats, ${train.length} priced-or-not rungs; surprise ${bestLoss.toFixed(4)}; average miss`, bias());
for (let round = 0; round < (quick ? 1 : 2); round++) {
  let moved = false;
  for (const [k, values] of Object.entries(GRID) as [keyof Params, number[]][]) {
    for (const v of values) {
      if (params[k] === v) continue;
      const trial = { ...params, size: { ...params.size }, unit: { ...params.unit }, [k]: v } as Params;
      replay(trial);
      const l = nll(sample(), trial);
      if (l < bestLoss - 1e-5) {
        bestLoss = l;
        params = trial;
        moved = true;
        console.log(`  ${k}=${v} → ${l.toFixed(4)}`);
      }
    }
  }
  recs = replay(params);
  train = recs.filter((r) => r.season === TRAIN);
  fitSizes(train, params);
  bestLoss = nll(sample(), params);
  if (!moved) break;
}
console.log("tuned:", JSON.stringify(params), "surprise", bestLoss.toFixed(4), "average miss", bias());
console.log("training rungs log loss: model", lossOn(train, params).toFixed(4));

// ---- blend with the market and the edge to bet, chosen on 2025-26 only
const priced = (rs: Rec[]) => rs.filter((r) => r.mid != null);
const trainP = priced(train).map((r) => ({ r, m: modelP(r, params) }));
let blend = 0;
let blendLoss = Infinity;
for (let a = 0; a <= 1.0001; a += 0.05) {
  const l = mean(trainP.map(({ r, m }) => ll(sigmoid(a * logit(m) + (1 - a) * logit(r.mid!)), r.yes)));
  if (l < blendLoss) (blendLoss = l), (blend = Math.round(a * 100) / 100);
}
const finalP = (r: Rec, m: number) => sigmoid(blend * logit(m) + (1 - blend) * logit(r.mid!));

type Bet = { day: string; stat: string; name: string; side: "over" | "under"; line: number; cost: number; won: boolean; edge: number; p: number };
function bets(rs: { r: Rec; p: number }[], edge: number): Bet[] {
  const best = new Map<string, Bet>();
  for (const { r, p } of rs) {
    if (r.ask == null || r.bid == null) continue;
    const yesCost = r.ask + fee(r.ask);
    const noCost = 1 - r.bid + fee(1 - r.bid);
    const options: Bet[] = [
      { day: r.day, stat: r.stat, name: r.name, side: "over", line: r.line, cost: yesCost, won: r.yes, edge: p - yesCost, p },
      { day: r.day, stat: r.stat, name: r.name, side: "under", line: r.line, cost: noCost, won: !r.yes, edge: 1 - p - noCost, p: 1 - p },
    ];
    for (const b of options) {
      if (b.edge < edge || b.cost <= 0.03 || b.cost >= 0.97) continue;
      const k = `${r.day}|${r.name}|${r.stat}`;
      if (!best.has(k) || best.get(k)!.edge < b.edge) best.set(k, b);
    }
  }
  return [...best.values()];
}
const roi = (bs: Bet[]) => (bs.length ? bs.reduce((a, b) => a + (b.won ? 1 / b.cost - 1 : -1), 0) / bs.length : NaN);
const trainFinal = priced(train).map((r) => ({ r, p: finalP(r, modelP(r, params)) }));
let edgeBar = 0.05;
let edgeRoi = -Infinity;
for (const e of [0.02, 0.03, 0.04, 0.05, 0.07, 0.1]) {
  const b = bets(trainFinal, e);
  if (b.length >= 150 && roi(b) > edgeRoi) (edgeRoi = roi(b)), (edgeBar = e);
}

// ---- score
function report(label: string, rs: Rec[]) {
  const pr = priced(rs);
  const withP = pr.map((r) => ({ r, m: modelP(r, params), p: finalP(r, modelP(r, params)) }));
  const out: Record<string, unknown> = {
    label,
    lines: rs.length,
    priced: pr.length,
    logLoss: { model: +mean(withP.map((x) => ll(x.m, x.r.yes))).toFixed(4), market: +mean(withP.map((x) => ll(x.r.mid!, x.r.yes))).toFixed(4), blend: +mean(withP.map((x) => ll(x.p, x.r.yes))).toFixed(4) },
  };
  const b = bets(withP.map((x) => ({ r: x.r, p: x.p })), edgeBar);
  const nights = [...new Set(b.map((x) => x.day))];
  const boot: number[] = [];
  for (let i = 0; i < 2000; i++) {
    const pick: Bet[] = [];
    for (let j = 0; j < nights.length; j++) {
      const n = nights[Math.floor(Math.random() * nights.length)];
      pick.push(...b.filter((x) => x.day === n));
    }
    boot.push(roi(pick));
  }
  boot.sort((x, y) => x - y);
  // Placebo: the night's chances shuffled among its lines of the same stat.
  const placebo: number[] = [];
  for (let i = 0; i < 200; i++) {
    const groups = new Map<string, typeof withP>();
    for (const x of withP) (groups.get(`${x.r.day}|${x.r.stat}`) ?? groups.set(`${x.r.day}|${x.r.stat}`, []).get(`${x.r.day}|${x.r.stat}`)!).push(x);
    const shuffled: { r: Rec; p: number }[] = [];
    for (const g of groups.values()) {
      const ps = g.map((x) => x.m).sort(() => Math.random() - 0.5);
      g.forEach((x, k) => shuffled.push({ r: x.r, p: finalP(x.r, ps[k]) }));
    }
    placebo.push(roi(bets(shuffled, edgeBar)));
  }
  const beat = placebo.filter((x) => x < roi(b)).length / placebo.length;
  const byStat = Object.fromEntries(Object.values(SERIES).map((s) => [s, { bets: b.filter((x) => x.stat === s).length, roi: +roi(b.filter((x) => x.stat === s)).toFixed(3) }]));
  const side = { over: { bets: b.filter((x) => x.side === "over").length, roi: +roi(b.filter((x) => x.side === "over")).toFixed(3) }, under: { bets: b.filter((x) => x.side === "under").length, roi: +roi(b.filter((x) => x.side === "under")).toFixed(3) } };
  // Calibration of the blended chance.
  const cal = [0, 0.1, 0.25, 0.4, 0.6, 0.75, 0.9, 1].slice(0, -1).map((lo, i, a) => {
    const hi = [0.1, 0.25, 0.4, 0.6, 0.75, 0.9, 1.01][i];
    const inside = withP.filter((x) => x.p >= lo && x.p < hi);
    return { from: lo, to: Math.min(1, hi), n: inside.length, said: +mean(inside.map((x) => x.p)).toFixed(3), hit: +mean(inside.map((x) => (x.r.yes ? 1 : 0))).toFixed(3) };
  });
  // Moving with the market: priced five hours out, did the price drift toward the model's side by tip-off?
  const early = withP.filter((x) => x.r.early != null);
  const clv = early.length ? mean(early.map((x) => Math.sign(x.m - x.r.early!) * (x.r.mid! - x.r.early!))) : NaN;
  Object.assign(out, {
    bets: b.length,
    won: b.filter((x) => x.won).length,
    roi: +roi(b).toFixed(4),
    roi95: [+boot[50].toFixed(4), +boot[1950].toFixed(4)],
    placeboBeaten: +beat.toFixed(3),
    placeboMedian: +placebo.sort((x, y) => x - y)[100].toFixed(4),
    byStat,
    side,
    everyOver: +mean(withP.map((x) => (x.r.yes ? 1 / (x.r.ask! + fee(x.r.ask!)) - 1 : -1))).toFixed(4),
    everyUnder: +mean(withP.map((x) => (!x.r.yes ? 1 / (1 - x.r.bid! + fee(1 - x.r.bid!)) - 1 : -1))).toFixed(4),
    calibration: cal,
    marketMoveTowardModel: Number.isFinite(clv) ? +clv.toFixed(4) : null,
  });
  return out;
}

if (process.argv.includes("--train-only")) {
  console.log(JSON.stringify({ params, blend, edgeBar, train: report("2025-26 (tuned on)", train) }, null, 1));
  process.exit(0);
}
const summary = {
  params,
  blend,
  edgeBar,
  train: report("2025-26 (tuned on)", train),
  holdout: report("2026-27 (held out)", recs.filter((r) => r.season !== TRAIN)),
  holdoutThisSeasonOnly: report("2026-27, knowing only this season's games", replay(params, true).filter((r) => r.season !== TRAIN)),
};
// The rule, written before the held-out season was scored: Fam leans on the projection only if, on
// that season, the blend predicts better than the market alone and the bets beat 95% of placebos.
const h = summary.holdout as any;
const verdict = { trusted: h.logLoss.blend < h.logLoss.market && h.placeboBeaten >= 0.95, why: `held-out blend log loss ${h.logLoss.blend} vs market ${h.logLoss.market}; bets beat ${Math.round(h.placeboBeaten * 100)}% of placebos` };
Object.assign(summary, { verdict });
console.log(JSON.stringify(summary, null, 1));
writeFileSync(`${DIR}backtest-nba.json`, JSON.stringify(summary, null, 1));
