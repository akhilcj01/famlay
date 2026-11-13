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
};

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
  let open = 0;
  for (const p of myPicks) {
    const theirs = p.market.picks[0];
    if (!theirs || theirs.outcomeId === p.outcomeId) continue; // same side → not a rivalry game
    if (p.result === "PENDING") {
      open++;
      continue;
    }
    games.push({
      betId: p.betId,
      slug: p.bet.slug,
      title: p.bet.title,
      market: p.market.label,
      myPick: p.outcome.label,
      theirPick: theirs.outcome.label,
      result: p.result === "WIN" ? "W" : p.result === "LOSS" ? "L" : "P",
      at: p.settledAt ?? p.createdAt,
    });
  }
  games.sort((a, b) => b.at.getTime() - a.at.getTime());
  const wins = games.filter((g) => g.result === "W").length;
  const losses = games.filter((g) => g.result === "L").length;
  const unpaid = transfers.filter((t) => !t.paidAt);
  return { net, outstanding, unpaid, transfers, wins, losses, open, games, last10: games.slice(0, 10) };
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
