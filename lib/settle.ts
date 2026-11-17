import { profitMultiplier } from "./odds/american";
import { apportionWhole } from "./stakes";

/** `toWin` overrides stake × profit at the odds (count stakes pass their whole-unit terms). */
export type PickForSettle = { pickId: string; userId: string; outcomeKey: string; stake: number; odds: number; toWin?: number };

export type SettleResult = {
  results: { pickId: string; userId: string; result: "WIN" | "LOSS" | "PUSH"; net: number }[];
  transfers: { from: string; to: string; amount: number }[];
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Zero-sum settlement between friends. Winners are "owed" stake × profit-at-locked-odds; losers
 * put up their stake. Whatever both sides can cover (min of the two pools) changes hands: losers pay
 * pro-rata by stake, winners collect pro-rata by what they're owed, so long-shot winners collect more.
 * If nobody took the other side, nothing moves (it still counts on the W/L record).
 * winningKey = null means push/void.
 * whole = true (count stakes: meals, chores): stakes and toWin are whole units and every transfer is
 * too. Losers' payments and winners' collections are each split pro-rata in whole units (largest
 * remainder, capped at what each put up / is owed), then matched loser-to-winner in order.
 * each = true (custom stakes, "loser washes the car"): nothing is pooled or scaled. Every loser owes
 * every winner the stated thing once, so each loser-winner pair gets one transfer of exactly 1.
 */
export function settleMarket(picks: PickForSettle[], winningKey: string | null, opts: { whole?: boolean; each?: boolean } = {}): SettleResult {
  if (winningKey == null) {
    return { results: picks.map((p) => ({ pickId: p.pickId, userId: p.userId, result: "PUSH", net: 0 })), transfers: [] };
  }
  const winners = picks.filter((p) => p.outcomeKey === winningKey);
  const losers = picks.filter((p) => p.outcomeKey !== winningKey);
  const owed = winners.map((w) => w.toWin ?? w.stake * profitMultiplier(w.odds));
  const W = owed.reduce((a, b) => a + b, 0);
  const L = losers.reduce((a, p) => a + p.stake, 0);
  const T = Math.min(W, L);

  const transfers: SettleResult["transfers"] = [];
  const net = new Map<string, number>();
  if (opts.each) {
    for (const l of losers) {
      for (const w of winners) {
        if (l.userId === w.userId) continue;
        transfers.push({ from: l.userId, to: w.userId, amount: 1 });
        net.set(l.pickId, (net.get(l.pickId) ?? 0) - 1);
        net.set(w.pickId, (net.get(w.pickId) ?? 0) + 1);
      }
    }
  } else if (T > 0 && opts.whole) {
    const total = Math.floor(T + 1e-9);
    const pay = apportionWhole(total, losers.map((l) => l.stake), losers.map((l) => Math.floor(l.stake + 1e-9)));
    const get = apportionWhole(total, owed, owed.map((o) => Math.floor(o + 1e-9)));
    let j = 0;
    for (let i = 0; i < losers.length; i++) {
      while (pay[i] > 0 && j < winners.length) {
        const amount = Math.min(pay[i], get[j]);
        if (amount > 0) {
          const l = losers[i];
          const w = winners[j];
          transfers.push({ from: l.userId, to: w.userId, amount });
          net.set(l.pickId, (net.get(l.pickId) ?? 0) - amount);
          net.set(w.pickId, (net.get(w.pickId) ?? 0) + amount);
        }
        pay[i] -= amount;
        get[j] -= amount;
        if (get[j] <= 0) j++;
      }
    }
  } else if (T > 0) {
    for (const l of losers) {
      winners.forEach((w, j) => {
        const amount = T * (l.stake / L) * (owed[j] / W);
        if (amount <= 0 || l.userId === w.userId) return;
        transfers.push({ from: l.userId, to: w.userId, amount });
        net.set(l.pickId, (net.get(l.pickId) ?? 0) - amount);
        net.set(w.pickId, (net.get(w.pickId) ?? 0) + amount);
      });
    }
  }
  // Merge transfers between the same pair.
  const merged = new Map<string, { from: string; to: string; amount: number }>();
  for (const t of transfers) {
    const k = `${t.from}->${t.to}`;
    const m = merged.get(k);
    if (m) m.amount += t.amount;
    else merged.set(k, { ...t });
  }
  return {
    results: picks.map((p) => ({
      pickId: p.pickId,
      userId: p.userId,
      result: p.outcomeKey === winningKey ? "WIN" : "LOSS",
      net: round2(net.get(p.pickId) ?? 0),
    })),
    transfers: [...merged.values()].map((t) => ({ ...t, amount: round2(t.amount) })).filter((t) => t.amount > 0),
  };
}
