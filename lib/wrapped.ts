/**
 * "Callit Wrapped": story-style recap stats for a user or a group over a period.
 * computeWrapped / computeGroupWrapped are pure; loadUserWrapped / loadGroupWrapped do the DB reads.
 */
import type { PrismaClient } from "@prisma/client";
import { BADGE_BY_ID } from "./badges";
import { profitMultiplier } from "./odds/american";
import { summarizePicks, type NetByStake } from "./stats";

export const PERIODS = {
  week: { label: "This week", days: 7 },
  month: { label: "Last 30 days", days: 30 },
  quarter: { label: "Last 90 days", days: 90 },
  year: { label: "This year", days: null },
  all: { label: "All time", days: null },
} as const;
export type Period = keyof typeof PERIODS;

export function isPeriod(s: unknown): s is Period {
  return typeof s === "string" && s in PERIODS;
}

export function periodStart(period: Period, now = new Date()): Date | null {
  if (period === "all") return null;
  if (period === "year") return new Date(now.getFullYear(), 0, 1);
  return new Date(now.getTime() - PERIODS[period].days! * 86400_000);
}

export type Person = { id: string; username: string; emoji: string };

export type WrappedPick = {
  userId: string;
  betId: string;
  slug: string;
  title: string;
  category: string;
  stakeType: string;
  stake: number;
  odds: number;
  result: string; // PENDING | WIN | LOSS | PUSH
  net: number;
  createdAt: Date;
  settledAt: Date | null;
  /** Everyone who took a different outcome in the same market. */
  opponents: Person[];
};

export type Highlight = { title: string; slug: string; net: number; stakeType: string; odds: number };

export type WrappedStats = {
  picks: number;
  bets: number;
  wins: number;
  losses: number;
  pushes: number;
  winPct: number;
  net: NetByStake;
  biggestWin: Highlight | null;
  longestShot: Highlight | null;
  nemesis: (Person & { wins: number; losses: number }) | null;
  favoriteVictim: (Person & { wins: number; losses: number }) | null;
  favoriteCategory: { category: string; count: number; share: number } | null;
  bestStreak: number;
  badges: { id: string; name: string; icon: string }[];
};

function topBy<T>(xs: T[], score: (x: T) => number): T | null {
  let best: T | null = null;
  let s = -Infinity;
  for (const x of xs) {
    const v = score(x);
    if (v > s) {
      s = v;
      best = x;
    }
  }
  return best;
}

const highlight = (p: WrappedPick): Highlight => ({ title: p.title, slug: p.slug, net: p.net, stakeType: p.stakeType, odds: p.odds });

export function computeWrapped(picks: WrappedPick[], badges: { badge: string }[] = []): WrappedStats {
  const rec = summarizePicks(picks.map((p) => ({ ...p, bet: { stakeType: p.stakeType } })));
  const wins = picks.filter((p) => p.result === "WIN");

  // Biggest win in "units" (net / stake) so money, meals and points compare fairly.
  const biggest = topBy(wins, (p) => (p.stake > 0 ? p.net / p.stake : 0) + p.net * 1e-6);
  const longest = topBy(wins, (p) => profitMultiplier(p.odds));

  const vs = new Map<string, Person & { wins: number; losses: number }>();
  for (const p of picks) {
    if (p.result !== "WIN" && p.result !== "LOSS") continue;
    for (const o of p.opponents) {
      const r = vs.get(o.id) ?? { ...o, wins: 0, losses: 0 };
      if (p.result === "WIN") r.wins++;
      else r.losses++;
      vs.set(o.id, r);
    }
  }
  const rivals = [...vs.values()];
  const nemesisCand = rivals.filter((r) => r.losses > r.wins);
  const nemesis = topBy(nemesisCand, (r) => r.losses - r.wins + r.losses * 0.01);
  const victimCand = rivals.filter((r) => r.wins > r.losses);
  const favoriteVictim = topBy(victimCand, (r) => r.wins - r.losses + r.wins * 0.01);

  const cats = new Map<string, number>();
  for (const p of picks) cats.set(p.category, (cats.get(p.category) ?? 0) + 1);
  const favCat = topBy([...cats.entries()], ([, n]) => n);

  return {
    picks: picks.length,
    bets: new Set(picks.map((p) => p.betId)).size,
    wins: rec.wins,
    losses: rec.losses,
    pushes: rec.pushes,
    winPct: rec.winPct,
    net: rec.net,
    biggestWin: biggest ? highlight(biggest) : null,
    longestShot: longest && longest.odds > 0 ? highlight(longest) : null,
    nemesis,
    favoriteVictim,
    favoriteCategory: favCat ? { category: favCat[0], count: favCat[1], share: favCat[1] / picks.length } : null,
    bestStreak: rec.bestStreak,
    badges: badges
      .map((b) => BADGE_BY_ID.get(b.badge))
      .filter((b): b is NonNullable<typeof b> => !!b)
      .map((b) => ({ id: b.id, name: b.name, icon: b.icon })),
  };
}

export type GroupWrappedStats = {
  bets: number;
  picks: number;
  activeMembers: number;
  topWinner: (Person & { wins: number; losses: number }) | null;
  mostActive: (Person & { picks: number }) | null;
  biggestUpset: (Highlight & { user: Person }) | null;
  favoriteCategory: { category: string; count: number; share: number } | null;
  hottestRivalry: { a: Person; b: Person; games: number } | null;
};

export function computeGroupWrapped(picks: WrappedPick[], people: Map<string, Person>): GroupWrappedStats {
  const per = new Map<string, { wins: number; losses: number; picks: number }>();
  for (const p of picks) {
    const e = per.get(p.userId) ?? { wins: 0, losses: 0, picks: 0 };
    e.picks++;
    if (p.result === "WIN") e.wins++;
    if (p.result === "LOSS") e.losses++;
    per.set(p.userId, e);
  }
  const rows = [...per.entries()].filter(([id]) => people.has(id)).map(([id, e]) => ({ ...people.get(id)!, ...e }));
  const topWinner = topBy(
    rows.filter((r) => r.wins > 0),
    (r) => r.wins * 1000 - r.losses,
  );
  const mostActive = topBy(rows, (r) => r.picks);

  const upset = topBy(
    picks.filter((p) => p.result === "WIN" && p.odds > 0 && people.has(p.userId)),
    (p) => p.odds,
  );

  const pairs = new Map<string, { a: Person; b: Person; games: number }>();
  for (const p of picks) {
    if (p.result !== "WIN" && p.result !== "LOSS") continue;
    const me = people.get(p.userId);
    if (!me) continue;
    for (const o of p.opponents) {
      if (o.id < p.userId) continue; // count each pair once per market
      const k = `${p.userId}|${o.id}`;
      const e = pairs.get(k) ?? { a: me, b: o, games: 0 };
      e.games++;
      pairs.set(k, e);
    }
  }
  const cats = new Map<string, number>();
  const betCats = new Map<string, string>();
  for (const p of picks) betCats.set(p.betId, p.category);
  for (const c of betCats.values()) cats.set(c, (cats.get(c) ?? 0) + 1);
  const favCat = topBy([...cats.entries()], ([, n]) => n);

  return {
    bets: betCats.size,
    picks: picks.length,
    activeMembers: rows.length,
    topWinner: topWinner ? { id: topWinner.id, username: topWinner.username, emoji: topWinner.emoji, wins: topWinner.wins, losses: topWinner.losses } : null,
    mostActive: mostActive ? { id: mostActive.id, username: mostActive.username, emoji: mostActive.emoji, picks: mostActive.picks } : null,
    biggestUpset: upset ? { ...highlight(upset), user: people.get(upset.userId)! } : null,
    favoriteCategory: favCat ? { category: favCat[0], count: favCat[1], share: favCat[1] / Math.max(1, betCats.size) } : null,
    hottestRivalry: topBy([...pairs.values()], (x) => x.games),
  };
}

// ---------------- DB loaders ----------------

const pickSelect = {
  userId: true,
  betId: true,
  stake: true,
  odds: true,
  result: true,
  net: true,
  createdAt: true,
  settledAt: true,
  outcomeId: true,
  bet: { select: { slug: true, title: true, category: true, stakeType: true } },
  market: { select: { picks: { select: { outcomeId: true, user: { select: { id: true, username: true, emoji: true } } } } } },
} as const;

type RawPick = {
  userId: string;
  betId: string;
  stake: number;
  odds: number;
  result: string;
  net: number;
  createdAt: Date;
  settledAt: Date | null;
  outcomeId: string;
  bet: { slug: string; title: string; category: string; stakeType: string };
  market: { picks: { outcomeId: string; user: Person }[] };
};

function toWrapped(p: RawPick): WrappedPick {
  return {
    userId: p.userId,
    betId: p.betId,
    slug: p.bet.slug,
    title: p.bet.title,
    category: p.bet.category,
    stakeType: p.bet.stakeType,
    stake: p.stake,
    odds: p.odds,
    result: p.result,
    net: p.net,
    createdAt: p.createdAt,
    settledAt: p.settledAt,
    opponents: p.market.picks.filter((o) => o.outcomeId !== p.outcomeId && o.user.id !== p.userId).map((o) => o.user),
  };
}

export async function loadUserWrapped(db: PrismaClient, userId: string, period: Period, now = new Date()) {
  const since = periodStart(period, now);
  const [picks, badges] = await Promise.all([
    db.pick.findMany({ where: { userId, ...(since ? { createdAt: { gte: since } } : {}) }, select: pickSelect }),
    db.userBadge.findMany({ where: { userId, ...(since ? { unlockedAt: { gte: since } } : {}) }, select: { badge: true } }),
  ]);
  return computeWrapped(picks.map(toWrapped), badges);
}

export async function loadGroupWrapped(db: PrismaClient, groupId: string, period: Period, now = new Date()) {
  const since = periodStart(period, now);
  const [picks, members] = await Promise.all([
    db.pick.findMany({ where: { bet: { groupId }, ...(since ? { createdAt: { gte: since } } : {}) }, select: pickSelect }),
    db.groupMember.findMany({ where: { groupId }, select: { user: { select: { id: true, username: true, emoji: true } } } }),
  ]);
  const people = new Map(members.map((m) => [m.user.id, m.user]));
  return computeGroupWrapped(picks.map(toWrapped), people);
}
