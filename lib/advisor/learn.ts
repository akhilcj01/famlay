/**
 * How the app turns what it knows about a player line into its own chance, and how it retunes that
 * from what actually happened. Pure: numbers in, numbers out.
 *
 * The starting point is always the market's chance. The app then moves away from it by what the
 * player's games say (last ten and the season, smoothed so three games cannot shout), by how much
 * the opponent gives up to his position, by teammates who are out, and down when he is himself
 * listed as doubtful to play. How far it moves for each is a weight. Every line is written down
 * with these inputs before the game and graded after, and each morning the weights are fitted
 * again to every graded line (lowest log loss, held near the starting weights until there are
 * enough results to trust). If the market turns out to know better, the weights shrink toward zero
 * and the app's chance becomes the market's: it cannot learn its way into being worse on paper.
 */
export type Features = {
  /** The market's chance of the over. */
  m: number;
  hit: number;
  of: number;
  seasonHit: number;
  seasonOf: number;
  /** How much more (+) or less (−) the opponent gives up to his position than the league does, as a share: +0.12 is 12% more. */
  def: number;
  /** How much more he has done in games without the teammates who are out, as a share of his usual. */
  mates: number;
  /** The chance he sits, from the injury report: questionable is 0.4. */
  sit: number;
};
export type Weights = { history: number; defence: number; mates: number; doubt: number };

/**
 * Small to begin with: the market already knows who is out and who the opponent is, so the app only
 * leans on those a little until graded results say it should lean more.
 */
export const START: Weights = { history: 0.15, defence: 0.3, mates: 0.25, doubt: 0.3 };
const GRID: Record<keyof Weights, number[]> = {
  history: [0, 0.1, 0.2, 0.3, 0.35, 0.4, 0.5, 0.6, 0.75, 0.9],
  defence: [0, 0.2, 0.4, 0.6, 0.8, 1, 1.3, 1.6],
  mates: [0, 0.3, 0.6, 0.9, 1.2],
  doubt: [0, 0.3, 0.6, 1],
};
/** Graded lines needed before the weights move off the starting ones at all. */
export const MIN_TO_TUNE = 80;

const clampP = (p: number) => Math.min(0.99, Math.max(0.01, p));
const logit = (p: number) => Math.log(clampP(p) / (1 - clampP(p)));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/**
 * The app's chance of the over. `cap` is how far from the market it may land (in chance, 0.05 is
 * five points): the market is hard to beat, so the app may only disagree with it by as much as its
 * graded record has earned (trustCap). Fitting uses no cap, so the weights see the raw number.
 */
export function estimate(f: Features, w: Weights = START, cap = Infinity): number {
  const recent = (f.hit + 1) / (f.of + 2);
  const season = f.seasonOf ? (f.seasonHit + 1) / (f.seasonOf + 2) : recent;
  const history = (recent + season) / 2;
  const z = logit(f.m) + w.history * (logit(history) - logit(f.m)) + w.defence * f.def + w.mates * f.mates - w.doubt * f.sit;
  const p = Math.min(f.m + cap, Math.max(f.m - cap, sigmoid(z)));
  return Math.round(Math.min(0.97, Math.max(0.03, p)) * 1000) / 1000;
}

/**
 * How far the app may move off the market, from its graded record: five points until enough lines
 * are graded to judge it, three while it does worse than the market on them, and more only as a
 * growing record shows it does better.
 */
export function trustCap(t: { n: number; loss: number; marketLoss: number } | null | undefined): number {
  if (!t || t.n < MIN_TO_TUNE) return 0.05;
  if (!(t.loss < t.marketLoss)) return 0.03;
  return t.n < 500 ? 0.07 : 0.1;
}

export type Sample = { f: Features; won: boolean; under?: boolean };
const chanceOf = (s: Sample, w: Weights | null) => {
  const over = w ? estimate(s.f, w) : s.f.m;
  return s.under ? 1 - over : over;
};
const logLoss = (p: number, won: boolean) => -Math.log(clampP(won ? p : 1 - p));
/** Mean log loss of a set of chances: lower is better; a coin flip is 0.693. */
export function lossOf(samples: Sample[], w: Weights | null): number {
  return samples.length ? samples.reduce((a, s) => a + logLoss(chanceOf(s, w), s.won), 0) / samples.length : 0;
}

export type Tuned = { weights: Weights; n: number; /** The app's log loss and the market's on the same lines. */ loss: number; marketLoss: number; at: string };

/**
 * Fit the weights to graded lines: a few rounds of trying each weight's values with the others
 * held, keeping whichever has the lowest log loss plus a pull back toward the starting weights
 * that fades as results pile up.
 */
export function tune(samples: Sample[], prior: Weights = START, now = new Date()): Tuned {
  const n = samples.length;
  const marketLoss = lossOf(samples, null);
  if (n < MIN_TO_TUNE) return { weights: prior, n, loss: lossOf(samples, prior), marketLoss, at: now.toISOString() };
  const pull = 3 / n;
  const cost = (w: Weights) => lossOf(samples, w) + pull * (Object.keys(w) as (keyof Weights)[]).reduce((a, k) => a + (w[k] - START[k]) ** 2, 0);
  let best = { ...prior };
  let bestCost = cost(best);
  for (let round = 0; round < 3; round++) {
    let moved = false;
    for (const k of Object.keys(GRID) as (keyof Weights)[]) {
      for (const v of GRID[k]) {
        const w = { ...best, [k]: v };
        const c = cost(w);
        if (c < bestCost - 1e-9) (best = w), (bestCost = c), (moved = true);
      }
    }
    if (!moved) break;
  }
  return { weights: best, n, loss: lossOf(samples, best), marketLoss, at: now.toISOString() };
}

export type Bucket = { from: number; to: number; n: number; said: number; hit: number };
/** Graded lines grouped by the chance given: when the app said 60 to 70%, how often did it happen. */
export function calibration(rows: { p: number; won: boolean }[], edges = [0, 0.3, 0.45, 0.55, 0.65, 0.75, 1]): Bucket[] {
  const out: Bucket[] = [];
  for (let i = 0; i + 1 < edges.length; i++) {
    const inside = rows.filter((r) => r.p >= edges[i] && (r.p < edges[i + 1] || (i + 2 === edges.length && r.p <= 1)));
    if (!inside.length) continue;
    out.push({ from: edges[i], to: edges[i + 1], n: inside.length, said: inside.reduce((a, r) => a + r.p, 0) / inside.length, hit: inside.filter((r) => r.won).length / inside.length });
  }
  return out;
}

export type SourceRecord = { graded: number; won: number; void: number; open: number; /** Profit per unit staked at the market's fair price where there was one. */ perBet: number | null };
/** A source's record: Fam's picks, or someone being tracked. */
export function recordOf(rows: { status: string; market: number | null; under: boolean }[]): SourceRecord {
  const graded = rows.filter((r) => r.status === "WON" || r.status === "LOST");
  const priced = graded.filter((r) => r.market != null && r.market > 0.02 && r.market < 0.98);
  const back = priced.map((r) => {
    const p = r.under ? 1 - (r.market as number) : (r.market as number);
    return r.status === "WON" ? 1 / p - 1 : -1;
  });
  return {
    graded: graded.length,
    won: graded.filter((r) => r.status === "WON").length,
    void: rows.filter((r) => r.status === "VOID").length,
    open: rows.filter((r) => r.status === "OPEN").length,
    perBet: back.length ? back.reduce((a, b) => a + b, 0) / back.length : null,
  };
}

/** The Eastern day ("20261117") of an exchange's game code ("26NOV17NYKTOR"), or null. */
export function dayOfEvent(event: string): string | null {
  const m = /^(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2})/.exec(event.toUpperCase());
  if (!m) return null;
  const month = "JANFEBMARAPRMAYJUNJULAUGSEPOCTNOVDEC".indexOf(m[2]) / 3 + 1;
  return `20${m[1]}${String(month).padStart(2, "0")}${m[3]}`;
}

/** What the last morning job did, kept so a missed or failed run is caught up and the record page can say when it last ran. */
export type LearnRun = {
  /** When the run finished, ISO. */
  at: string;
  /** The Eastern day it ran for, "20261124". */
  day: string;
  /** Every step finished without throwing. */
  ok: boolean;
  failed: string[];
  graded: number;
  /** Graded lines the weights were fitted on, null when the refit failed. */
  tunedOn: number | null;
  /** Board lines written down for today's games. */
  logged: number;
  /** The late-afternoon pass that writes down lines posted after the morning run has been done for this day. */
  topUp?: boolean;
  /** The last time a run was started, ISO, so a failing one is tried at most once an hour. */
  tried?: string;
};

/** The Eastern clock hour (0 to 23) at a time. */
export const etHour = (t: number) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", hourCycle: "h23" }).format(new Date(t)));

/**
 * What the frequent pass should do about learning, given the last run: run the whole morning job
 * when today's has not finished cleanly (from 07:30 Eastern, half an hour after the daily cron, and
 * at most once an hour), or from 17:00 Eastern write down the board again once for lines posted
 * since the morning. Pure, so the schedule is tested without a database.
 */
export function learnDue(last: LearnRun | null, now: number, today: string): "learn" | "topUp" | null {
  const hour = etHour(now);
  const minutes = hour * 60 + Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", minute: "2-digit" }).format(new Date(now)));
  const recentlyTried = last?.tried != null && now - Date.parse(last.tried) < 50 * 60_000;
  if (!last || last.day !== today || !last.ok) return minutes >= 7 * 60 + 30 && !recentlyTried ? "learn" : null;
  if (hour >= 17 && !last.topUp && !recentlyTried) return "topUp";
  return null;
}

/** Did a line hit, given what he got. */
export const hitLine = (actual: number, line: number, under: boolean) => (under ? actual < line : actual > line);
