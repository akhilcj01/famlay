import { binom } from "./h2h";

export function poissonPmf(k: number, lambda: number): number {
  if (k < 0) return 0;
  let logp = -lambda + k * Math.log(lambda);
  for (let i = 2; i <= k; i++) logp -= Math.log(i);
  return Math.exp(logp);
}

/** Poisson pmf vector 0..max (last bucket absorbs the tail). */
export function poissonVector(lambda: number, max = 12): number[] {
  const v: number[] = [];
  let acc = 0;
  for (let k = 0; k < max; k++) {
    const p = poissonPmf(k, lambda);
    v.push(p);
    acc += p;
  }
  v.push(Math.max(0, 1 - acc));
  return v;
}

export function binomialVector(n: number, p: number): number[] {
  const v: number[] = [];
  for (let k = 0; k <= n; k++) v.push(binom(n, k) * Math.pow(p, k) * Math.pow(1 - p, n - k));
  return v;
}

/** Distribution of X + Y for independent discrete X, Y. */
export function convolve(a: number[], b: number[]): number[] {
  const out = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j];
  return out;
}

/** P(X > Y), P(X = Y), P(X < Y) for independent discrete X, Y. */
export function compare(a: number[], b: number[]): { aWins: number; tie: number; bWins: number } {
  let aWins = 0;
  let tie = 0;
  let bWins = 0;
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++) {
      const p = a[i] * b[j];
      if (i > j) aWins += p;
      else if (i === j) tie += p;
      else bWins += p;
    }
  return { aWins, tie, bWins };
}

/** P(total > line) given a pmf over 0..n. */
export function probOver(dist: number[], line: number): number {
  let p = 0;
  for (let k = 0; k < dist.length; k++) if (k > line) p += dist[k];
  return p;
}

export function mean(dist: number[]): number {
  return dist.reduce((s, p, k) => s + p * k, 0);
}

/** The x.5 line that makes over/under closest to a coin flip. */
export function fairHalfLine(dist: number[], min = 0.5): number {
  let best = min;
  let bestGap = Infinity;
  for (let k = 0; k < dist.length; k++) {
    const line = k + 0.5;
    if (line < min) continue;
    const gap = Math.abs(probOver(dist, line) - 0.5);
    if (gap < bestGap) {
      bestGap = gap;
      best = line;
    }
  }
  return best;
}
