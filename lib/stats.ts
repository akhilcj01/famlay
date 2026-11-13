import type { PrismaClient } from "@prisma/client";

export type NetByStake = Partial<Record<string, number>>;

export type Record_ = {
  wins: number;
  losses: number;
  pushes: number;
  winPct: number;
  streak: { type: "W" | "L" | null; count: number };
  bestStreak: number;
  net: NetByStake;
  recent: ("W" | "L" | "P")[];
};

type PickLike = { result: string; net: number; settledAt: Date | null; createdAt: Date; bet: { stakeType: string } };

export function summarizePicks(picks: PickLike[]): Record_ {
  const settled = picks
    .filter((p) => p.result !== "PENDING")
    .sort((a, b) => (b.settledAt ?? b.createdAt).getTime() - (a.settledAt ?? a.createdAt).getTime());
  let wins = 0,
    losses = 0,
    pushes = 0;
  const net: NetByStake = {};
  for (const p of settled) {
    if (p.result === "WIN") wins++;
    else if (p.result === "LOSS") losses++;
    else pushes++;
    if (p.net) net[p.bet.stakeType] = (net[p.bet.stakeType] ?? 0) + p.net;
  }
  const decided = settled.filter((p) => p.result !== "PUSH");
  let streak: Record_["streak"] = { type: null, count: 0 };
  if (decided.length) {
    const t = decided[0].result === "WIN" ? "W" : "L";
    let c = 0;
    for (const p of decided) {
      if ((p.result === "WIN" ? "W" : "L") !== t) break;
      c++;
    }
    streak = { type: t, count: c };
  }
  let best = 0,
    run = 0;
  for (const p of [...decided].reverse()) {
    run = p.result === "WIN" ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return {
    wins,
    losses,
    pushes,
    winPct: wins + losses ? wins / (wins + losses) : 0,
    streak,
    bestStreak: best,
    net,
    recent: settled.slice(0, 10).map((p) => (p.result === "WIN" ? "W" : p.result === "LOSS" ? "L" : "P")),
  };
}

export async function userRecord(db: PrismaClient, userId: string, where: { groupId?: string } = {}) {
  const picks = await db.pick.findMany({
    where: { userId, ...(where.groupId ? { bet: { groupId: where.groupId } } : {}) },
    include: { bet: { select: { stakeType: true } } },
  });
  return summarizePicks(picks);
}

export async function groupLeaderboard(db: PrismaClient, groupId: string) {
  const members = await db.groupMember.findMany({ where: { groupId }, include: { user: true } });
  const rows = await Promise.all(
    members.map(async (m) => ({ user: m.user, rec: await userRecord(db, m.userId, { groupId }) })),
  );
  return rows.sort(
    (a, b) =>
      b.rec.wins - a.rec.wins ||
      b.rec.winPct - a.rec.winPct ||
      a.rec.losses - b.rec.losses ||
      a.user.username.localeCompare(b.user.username),
  );
}

export type RivalryGame = {
  betId: string;
  slug: string;
  title: string;
  market: string;
  myPick: string;
  theirPick: string;
  result: "W" | "L" | "P";
  at: Date;
  /** the viewer's net on this pick, in the bet's stake (participants only: the viewer is always one here) */
  net?: number;
  stakeType?: string;
  /** what the creator typed or said, for "Call a rematch" (falls back to the title) */
  prompt?: string | null;
};

/** A head-to-head pick that hasn't settled: both of you are on opposite sides of a live market. */
export type RivalryOpenGame = Omit<RivalryGame, "result" | "net"> & { myProb: number; myOdds: number };

export type H2HPick = { userId: string; betId: string; marketId: string; outcomeId: string; result: string; createdAt: Date; settledAt: Date | null };
export type H2HGame = {
  opponentId: string;
  betId: string;
  marketId: string;
  /** null while the market is open */
  result: "W" | "L" | "P" | null;
  /** settle time for decided games, else the later of the two picks */
  at: Date;
};

/**
 * Pure: every head-to-head game for `meId`, one per (market, opponent). Same rule as rivalry():
 * a game counts only when both of you picked the same market on opposite sides; each person's first
 * pick on that market is the one that counts. Open (pending) games come back with result null.
 */
export function headToHeadGames(meId: string, picks: H2HPick[]): H2HGame[] {
  const byMarket = new Map<string, H2HPick[]>();
  for (const p of picks) {
    const xs = byMarket.get(p.marketId) ?? [];
    xs.push(p);
    byMarket.set(p.marketId, xs);
  }
  const out: H2HGame[] = [];
  for (const xs of byMarket.values()) {
    const first = new Map<string, H2HPick>();
    for (const p of [...xs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) if (!first.has(p.userId)) first.set(p.userId, p);
    const mine = first.get(meId);
    if (!mine) continue;
    for (const [opponentId, theirs] of first) {
      if (opponentId === meId || theirs.outcomeId === mine.outcomeId) continue;
      const pending = mine.result === "PENDING";
      out.push({
        opponentId,
        betId: mine.betId,
        marketId: mine.marketId,
        result: pending ? null : mine.result === "WIN" ? "W" : mine.result === "LOSS" ? "L" : "P",
        at: pending ? new Date(Math.max(mine.createdAt.getTime(), theirs.createdAt.getTime())) : (mine.settledAt ?? mine.createdAt),
      });
    }
  }
  return out;
}

export type StreakKind = "W" | "L";
export type H2HStreak = { kind: StreakKind; count: number };
export type RivalStreak = H2HStreak & { opponentId: string };

/**
 * Current streak from one person's head-to-head results against one opponent.
 * Pushes (and voided bets, which settle as pushes) are skipped: they neither extend nor break a
 * streak, the same way summarizePicks() treats them. Ties on time fall back to input order.
 */
export function headToHeadStreak(games: { result: "W" | "L" | "P"; at: Date }[]): H2HStreak | null {
  const decided = games
    .map((g, i) => ({ ...g, i }))
    .filter((g) => g.result !== "P")
    .sort((a, b) => b.at.getTime() - a.at.getTime() || a.i - b.i);
  if (!decided.length) return null;
  const kind = decided[0].result as StreakKind;
  let count = 0;
  for (const g of decided) {
    if (g.result !== kind) break;
    count++;
  }
  return { kind, count };
}

export type StreakPick = { userId: string; marketId: string; outcomeId: string; result: string; settledAt: Date | null; createdAt: Date };

/**
 * Pure: current head-to-head streak for `meId` against every opponent, from settled picks.
 * Same rule as rivalry(): a game counts only when both picked the same market on opposite
 * sides; pending picks are ignored. Sorted longest streak first.
 */
export function rivalStreaks(meId: string, picks: StreakPick[]): RivalStreak[] {
  const byMarket = new Map<string, StreakPick[]>();
  for (const p of picks) {
    if (p.result === "PENDING") continue;
    const xs = byMarket.get(p.marketId) ?? [];
    xs.push(p);
    byMarket.set(p.marketId, xs);
  }
  const games = new Map<string, { result: "W" | "L" | "P"; at: Date }[]>();
  for (const xs of byMarket.values()) {
    const mine = xs.find((p) => p.userId === meId);
    if (!mine) continue;
    for (const theirs of xs) {
      if (theirs.userId === meId || theirs.outcomeId === mine.outcomeId) continue;
      const list = games.get(theirs.userId) ?? [];
      list.push({ result: mine.result === "WIN" ? "W" : mine.result === "LOSS" ? "L" : "P", at: mine.settledAt ?? mine.createdAt });
      games.set(theirs.userId, list);
    }
  }
  const out: RivalStreak[] = [];
  for (const [opponentId, list] of games) {
    const s = headToHeadStreak(list);
    if (s) out.push({ opponentId, ...s });
  }
  return out.sort((a, b) => b.count - a.count || (a.kind === b.kind ? 0 : a.kind === "W" ? -1 : 1) || a.opponentId.localeCompare(b.opponentId));
}

/** "Won last 4 vs TJ", "Lost the last one". */
export function streakLabel(s: H2HStreak, opponent?: string): string {
  const verb = s.kind === "W" ? "Won" : "Lost";
  const base = s.count === 1 ? `${verb} the last one` : `${verb} last ${s.count}`;
  return opponent ? `${base} vs ${opponent}` : base;
}

/** Loads settled picks on every market `userId` played and computes rivalStreaks(). */
export async function rivalStreaksFor(db: PrismaClient, userId: string) {
  const mine = await db.pick.findMany({ where: { userId, result: { not: "PENDING" } }, select: { marketId: true } });
  if (!mine.length) return [];
  const picks = await db.pick.findMany({
    where: { marketId: { in: mine.map((p) => p.marketId) }, result: { not: "PENDING" } },
    select: { userId: true, marketId: true, outcomeId: true, result: true, settledAt: true, createdAt: true },
  });
  return rivalStreaks(userId, picks);
}

/** One-on-one ledger: net balance from transfers + record on markets where you took opposite sides. */
export async function rivalry(db: PrismaClient, meId: string, themId: string) {
  const transfers = await db.transfer.findMany({
    where: {
      OR: [
        { fromId: meId, toId: themId },
        { fromId: themId, toId: meId },
      ],
    },
    include: {
      from: { select: { id: true, username: true, emoji: true } },
      to: { select: { id: true, username: true, emoji: true } },
      bet: { select: { title: true, slug: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  /** All-time net (paid or not) and what's still outstanding. */
  const net: NetByStake = {};
  const outstanding: NetByStake = {};
  for (const t of transfers) {
    const sign = t.toId === meId ? 1 : -1;
    net[t.stakeType] = (net[t.stakeType] ?? 0) + sign * t.amount;
    if (!t.paidAt) outstanding[t.stakeType] = (outstanding[t.stakeType] ?? 0) + sign * t.amount;
  }

  const myPicks = await db.pick.findMany({
    where: { userId: meId, market: { picks: { some: { userId: themId } } } },
    include: {
      outcome: true,
      market: { include: { picks: { where: { userId: themId }, include: { outcome: true } } } },
      bet: true,
    },
    orderBy: { createdAt: "desc" },
  });
  const games: RivalryGame[] = [];
  const openGames: RivalryOpenGame[] = [];
  let open = 0;
  for (const p of myPicks) {
    const theirs = p.market.picks[0];
    if (!theirs || theirs.outcomeId === p.outcomeId) continue; // same side → not a rivalry game
    const base = {
      betId: p.betId,
      slug: p.bet.slug,
      title: p.bet.title,
      market: p.market.label,
      myPick: p.outcome.label,
      theirPick: theirs.outcome.label,
      stakeType: p.bet.stakeType,
      prompt: p.bet.prompt,
    };
    if (p.result === "PENDING") {
      open++;
      openGames.push({ ...base, at: p.createdAt, myProb: p.outcome.prob, myOdds: p.odds });
      continue;
    }
    games.push({ ...base, result: p.result === "WIN" ? "W" : p.result === "LOSS" ? "L" : "P", at: p.settledAt ?? p.createdAt, net: p.net });
  }
  games.sort((a, b) => b.at.getTime() - a.at.getTime());
  openGames.sort((a, b) => b.at.getTime() - a.at.getTime());
  const wins = games.filter((g) => g.result === "W").length;
  const losses = games.filter((g) => g.result === "L").length;
  const unpaid = transfers.filter((t) => !t.paidAt);
  const pushes = games.filter((g) => g.result === "P").length;
  return { net, outstanding, unpaid, transfers, wins, losses, pushes, open, games, openGames, last10: games.slice(0, 10), streak: headToHeadStreak(games) };
}

/** Everyone you've taken the other side against, or exchanged stakes with. */
export async function rivalsFor(db: PrismaClient, meId: string) {
  const [transfers, myMarkets] = await Promise.all([
    db.transfer.findMany({ where: { OR: [{ fromId: meId }, { toId: meId }] }, select: { fromId: true, toId: true } }),
    db.pick.findMany({ where: { userId: meId }, select: { marketId: true } }),
  ]);
  const ids = new Set<string>();
  transfers.forEach((t) => ids.add(t.fromId === meId ? t.toId : t.fromId));
  const others = await db.pick.findMany({
    where: { marketId: { in: myMarkets.map((m) => m.marketId) }, userId: { not: meId } },
    select: { userId: true },
  });
  others.forEach((o) => ids.add(o.userId));
  const users = await db.user.findMany({ where: { id: { in: [...ids] } } });
  const rows = await Promise.all(users.map(async (u) => ({ user: u, r: await rivalry(db, meId, u.id) })));
  return rows.sort((a, b) => b.r.wins + b.r.losses - (a.r.wins + a.r.losses));
}
