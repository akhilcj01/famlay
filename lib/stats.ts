import type { Prisma, PrismaClient } from "@prisma/client";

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

/**
 * One member's line on a group leaderboard. Deliberately amount-free: no net, no stake, no money or
 * meals totals, for ANY viewer (the viewer's own row included; their money lives on their ledger and
 * their own bets). `points` is bragging rights only: the summed net of settled POINTS-stake picks.
 */
export type StandingUser = { id: string; username: string };
export type Standing = {
  user: StandingUser;
  wins: number;
  losses: number;
  pushes: number;
  winPct: number;
  /** Bragging-rights points won (net of POINTS-stake picks), whole numbers. */
  points: number;
  streak: { type: "W" | "L" | null; count: number };
};
export type StandingStats = Pick<Standing, "wins" | "losses" | "winPct" | "points"> & { user: { id: string; username: string } };

/**
 * Leaderboard order (groups page, home group ledger place, Group Champ badge): record (wins minus
 * losses), then win rate, then bragging-rights points, then more wins, then username (code-point
 * order, case-insensitive), then user id. Total and deterministic: no two members ever tie.
 */
export function compareStandings(a: StandingStats, b: StandingStats): number {
  const ka = a.user.username.toLowerCase();
  const kb = b.user.username.toLowerCase();
  return (
    b.wins - b.losses - (a.wins - a.losses) ||
    b.winPct - a.winPct ||
    b.points - a.points ||
    b.wins - a.wins ||
    (ka < kb ? -1 : ka > kb ? 1 : 0) ||
    (a.user.id < b.user.id ? -1 : a.user.id > b.user.id ? 1 : 0)
  );
}

/** Bragging-rights points from settled picks (only the POINTS stake; money and meals never count). */
export function pointsOf(picks: { result: string; net: number; stakeType: string }[]): number {
  return Math.round(picks.reduce((s, p) => s + (p.result !== "PENDING" && p.stakeType === "POINTS" ? p.net : 0), 0));
}

/**
 * The group's standings, ranked by compareStandings. Reads pick nets only to total POINTS; the rows
 * it returns carry no amount of any kind (privacy: leaderboards show records, never money).
 */
export async function groupLeaderboard(db: PrismaClient | Prisma.TransactionClient, groupId: string): Promise<Standing[]> {
  const [members, picks] = await Promise.all([
    db.groupMember.findMany({ where: { groupId }, select: { user: { select: { id: true, username: true } } } }),
    db.pick.findMany({
      where: { bet: { groupId } },
      select: { userId: true, result: true, net: true, settledAt: true, createdAt: true, bet: { select: { stakeType: true } } },
    }),
  ]);
  const byUser = new Map<string, typeof picks>();
  for (const p of picks) byUser.set(p.userId, [...(byUser.get(p.userId) ?? []), p]);
  return members
    .map(({ user }): Standing => {
      const mine = byUser.get(user.id) ?? [];
      const r = summarizePicks(mine);
      return {
        user: { id: user.id, username: user.username },
        wins: r.wins,
        losses: r.losses,
        pushes: r.pushes,
        winPct: r.winPct,
        points: pointsOf(mine.map((p) => ({ result: p.result, net: p.net, stakeType: p.bet.stakeType }))),
        streak: r.streak,
      };
    })
    .sort(compareStandings);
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
  /** same as `at` for decided games (the settle instant every pick on the bet shares) */
  settledAt?: Date;
  /** the viewer's net on this pick, in the bet's stake (participants only: the viewer is always one here) */
  net?: number;
  stakeType?: string;
  /** what the creator typed or said, for "Call a rematch" (falls back to the title) */
  prompt?: string | null;
};

/** A head-to-head pick that hasn't settled: both of you are on opposite sides of a live market. */
export type RivalryOpenGame = Omit<RivalryGame, "result" | "net"> & { myProb: number; myOdds: number };

export type H2HPick = { userId: string; betId?: string; marketId: string; outcomeId: string; result: string; createdAt: Date; settledAt: Date | null };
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
 * THE head-to-head rule (DIRECTION §4.15 item 1; agreed with Product and cbet, Nov 13). One market
 * is one game for a pair (me, them) only when:
 *  - both picked it, on different sides (each person's FIRST pick on the market is the one that
 *    counts, so a repeat pick never adds a game), and
 *  - one of the two won: my WIN + their LOSS is a W, my LOSS + their WIN is an L.
 * A shared loss (a third side won) or a game a third person won doesn't count for the pair. A void
 * (both PUSH) is a push. Open: both still pending. Anything else (mixed or partial settles) is not
 * a game. Because the rule only looks at the pair, both friends' records always mirror each other.
 */
export function pairResult(mine: { outcomeId: string; result: string }, theirs: { outcomeId: string; result: string }): "W" | "L" | "P" | "open" | null {
  if (mine.outcomeId === theirs.outcomeId) return null;
  if (mine.result === "PENDING" || theirs.result === "PENDING") return mine.result === "PENDING" && theirs.result === "PENDING" ? "open" : null;
  if (mine.result === "WIN" && theirs.result === "LOSS") return "W";
  if (mine.result === "LOSS" && theirs.result === "WIN") return "L";
  if (mine.result === "PUSH" && theirs.result === "PUSH") return "P";
  return null;
}

/** Each person's first pick per market (createdAt, then input order). */
function firstPicksByMarket<P extends H2HPick>(picks: P[]): Map<string, Map<string, P>> {
  const out = new Map<string, Map<string, P>>();
  const sorted = picks.map((p, i) => ({ p, i })).sort((a, b) => a.p.createdAt.getTime() - b.p.createdAt.getTime() || a.i - b.i);
  for (const { p } of sorted) {
    let m = out.get(p.marketId);
    if (!m) out.set(p.marketId, (m = new Map()));
    if (!m.has(p.userId)) m.set(p.userId, p);
  }
  return out;
}

export type PairGame<P> = { opponentId: string; mine: P; theirs: P; result: "W" | "L" | "P" | null; at: Date };

/** Pure: every head-to-head game for `meId` under pairResult(), optionally vs one opponent, with both picks. */
export function pairGames<P extends H2HPick>(meId: string, picks: P[], opponentId?: string): PairGame<P>[] {
  const out: PairGame<P>[] = [];
  for (const first of firstPicksByMarket(picks).values()) {
    const mine = first.get(meId);
    if (!mine) continue;
    for (const [oid, theirs] of first) {
      if (oid === meId || (opponentId && oid !== opponentId)) continue;
      const r = pairResult(mine, theirs);
      if (!r) continue;
      out.push({
        opponentId: oid,
        mine,
        theirs,
        result: r === "open" ? null : r,
        at: r === "open" ? new Date(Math.max(mine.createdAt.getTime(), theirs.createdAt.getTime())) : (mine.settledAt ?? mine.createdAt),
      });
    }
  }
  return out;
}

/** Pure: every head-to-head game for `meId`, one per (market, opponent), under pairResult(). Open games have result null. */
export function headToHeadGames(meId: string, picks: H2HPick[]): H2HGame[] {
  return pairGames(meId, picks).map((g) => ({ opponentId: g.opponentId, betId: g.mine.betId ?? "", marketId: g.mine.marketId, result: g.result, at: g.at }));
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
 * Pure: current head-to-head streak for `meId` against every opponent, from settled picks, under
 * the same pairResult() rule as rivalry(). Pending picks are ignored. Sorted longest streak first.
 */
export function rivalStreaks(meId: string, picks: StreakPick[]): RivalStreak[] {
  const games = new Map<string, { result: "W" | "L" | "P"; at: Date }[]>();
  for (const g of pairGames(meId, picks)) {
    if (!g.result) continue;
    const list = games.get(g.opponentId) ?? [];
    list.push({ result: g.result, at: g.at });
    games.set(g.opponentId, list);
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

/**
 * Head-to-head games between two people (the pairResult() rule), with labels for the history list.
 * No transfers: share surfaces and the lead-change loader read this. `net` is `meId`'s own pick net,
 * so only call it with the viewer as `meId` where it reaches a page (the public share drops it).
 */
export async function rivalryGames(db: PrismaClient, meId: string, themId: string) {
  const picks = await db.pick.findMany({
    where: { userId: { in: [meId, themId] }, market: { AND: [{ picks: { some: { userId: meId } } }, { picks: { some: { userId: themId } } }] } },
    include: { outcome: { select: { label: true, prob: true } }, market: { select: { label: true } }, bet: { select: { slug: true, title: true, stakeType: true, prompt: true } } },
  });
  const games: RivalryGame[] = [];
  const openGames: RivalryOpenGame[] = [];
  for (const g of pairGames(meId, picks, themId)) {
    const p = g.mine;
    const base = {
      betId: p.betId,
      slug: p.bet.slug,
      title: p.bet.title,
      market: p.market.label,
      myPick: p.outcome.label,
      theirPick: g.theirs.outcome.label,
      stakeType: p.bet.stakeType,
      prompt: p.bet.prompt,
    };
    if (g.result === null) openGames.push({ ...base, at: p.createdAt, myProb: p.outcome.prob, myOdds: p.odds });
    else games.push({ ...base, result: g.result, at: g.at, settledAt: g.at, net: p.net });
  }
  games.sort((a, b) => b.at.getTime() - a.at.getTime() || (a.betId < b.betId ? 1 : -1));
  openGames.sort((a, b) => b.at.getTime() - a.at.getTime());
  const wins = games.filter((g) => g.result === "W").length;
  const losses = games.filter((g) => g.result === "L").length;
  const pushes = games.filter((g) => g.result === "P").length;
  return { wins, losses, pushes, open: openGames.length, games, openGames, last10: games.slice(0, 10), streak: headToHeadStreak(games) };
}

/**
 * One-on-one ledger: the single source for a pair's record (home ledger, rivalry page, lead-change
 * moment, share card and public page all count games with pairResult()), plus the money side from
 * transfers (viewer only).
 */
export async function rivalry(db: PrismaClient, meId: string, themId: string) {
  const [transfers, g] = await Promise.all([
    db.transfer.findMany({
      where: {
        OR: [
          { fromId: meId, toId: themId },
          { fromId: themId, toId: meId },
        ],
      },
      include: {
        from: { select: { id: true, username: true } },
        to: { select: { id: true, username: true } },
        // stakeLabel: a custom stake's text. Every row here is an IOU between these two people, so both
        // are on the bet (canSeeAmounts); nobody else's rivalry query can match it.
        bet: { select: { title: true, slug: true, stakeLabel: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    rivalryGames(db, meId, themId),
  ]);
  /** All-time net (paid or not) and what's still outstanding. */
  const net: NetByStake = {};
  const outstanding: NetByStake = {};
  for (const t of transfers) {
    const sign = t.toId === meId ? 1 : -1;
    net[t.stakeType] = (net[t.stakeType] ?? 0) + sign * t.amount;
    if (!t.paidAt) outstanding[t.stakeType] = (outstanding[t.stakeType] ?? 0) + sign * t.amount;
  }
  const unpaid = transfers.filter((t) => !t.paidAt);
  return { net, outstanding, unpaid, transfers, ...g };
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
