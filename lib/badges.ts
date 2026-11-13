/**
 * Badges / achievements. Definitions + a pure evaluator over "facts" about a user, plus the
 * DB glue that gathers those facts and records unlocks. Framework-free (takes a PrismaClient)
 * so the seed script and tests can use it.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { summarizePicks } from "./stats";

export type BadgeFacts = {
  picks: number;
  betsCreated: number;
  bestStreak: number;
  /** Longest American odds the user has won at (e.g. 350 for +350); null if no wins. */
  longestWinOdds: number | null;
  /** Most wins against a single friend in a rivalry the user leads. */
  rivalryBest: number;
  groupChamp: boolean;
  debtsPaid: number;
  nightOwlPicks: number;
  wins: number;
  decided: number;
  opponents: number;
  groupsCreated: number;
  multiWayWins: number;
  linesAdded: number;
  categories: number;
};

export const EMPTY_FACTS: BadgeFacts = {
  picks: 0,
  betsCreated: 0,
  bestStreak: 0,
  longestWinOdds: null,
  rivalryBest: 0,
  groupChamp: false,
  debtsPaid: 0,
  nightOwlPicks: 0,
  wins: 0,
  decided: 0,
  opponents: 0,
  groupsCreated: 0,
  multiWayWins: 0,
  linesAdded: 0,
  categories: 0,
};

export type Tier = "bronze" | "silver" | "gold";

export type BadgeDef = {
  id: string;
  name: string;
  icon: string;
  tier: Tier;
  desc: string;
  /** [current, target] for a progress bar. */
  progress: (f: BadgeFacts) => [number, number];
};

const count = (cur: number, target: number): [number, number] => [Math.min(cur, target), target];

export const BADGES: BadgeDef[] = [
  { id: "first_pick", name: "First Call", icon: "🎟️", tier: "bronze", desc: "Lock in your first pick.", progress: (f) => count(f.picks, 1) },
  { id: "first_bet", name: "Bookie", icon: "📣", tier: "bronze", desc: "Open your first bet.", progress: (f) => count(f.betsCreated, 1) },
  { id: "creator_10", name: "Line Cook", icon: "🧑‍🍳", tier: "silver", desc: "Open 10 bets.", progress: (f) => count(f.betsCreated, 10) },
  { id: "creator_25", name: "The House", icon: "🏦", tier: "gold", desc: "Open 25 bets.", progress: (f) => count(f.betsCreated, 25) },
  { id: "streak_3", name: "Heater", icon: "🔥", tier: "bronze", desc: "Win 3 picks in a row.", progress: (f) => count(f.bestStreak, 3) },
  { id: "streak_5", name: "On Fire", icon: "☄️", tier: "silver", desc: "Win 5 picks in a row.", progress: (f) => count(f.bestStreak, 5) },
  { id: "streak_10", name: "Unconscious", icon: "🌋", tier: "gold", desc: "Win 10 picks in a row.", progress: (f) => count(f.bestStreak, 10) },
  {
    id: "underdog",
    name: "Dog Day",
    icon: "🐶",
    tier: "silver",
    desc: "Cash a pick at +300 or longer.",
    progress: (f) => [f.longestWinOdds != null && f.longestWinOdds >= 300 ? 1 : 0, 1],
  },
  {
    id: "rivalry_king",
    name: "Rivalry King",
    icon: "👑",
    tier: "gold",
    desc: "Beat the same friend 5 times (and lead the rivalry).",
    progress: (f) => count(f.rivalryBest, 5),
  },
  { id: "group_champ", name: "Group Champ", icon: "🏆", tier: "gold", desc: "Top a group leaderboard (5+ settled picks).", progress: (f) => [f.groupChamp ? 1 : 0, 1] },
  { id: "settle_saint", name: "Settle-Up Saint", icon: "😇", tier: "silver", desc: "Mark 5 debts as paid.", progress: (f) => count(f.debtsPaid, 5) },
  { id: "night_owl", name: "Night Owl", icon: "🦉", tier: "bronze", desc: "Lock in a pick between midnight and 4am.", progress: (f) => count(f.nightOwlPicks, 1) },
  {
    id: "sharp",
    name: "Sharp",
    icon: "🎯",
    tier: "gold",
    desc: "Win 60%+ over at least 20 decided picks.",
    // Volume counts toward the bar, but it only completes with the hit rate.
    progress: (f) => (f.decided >= 20 && f.wins / f.decided >= 0.6 ? [1, 1] : [Math.min(f.decided / 20, 0.95), 1]),
  },
  { id: "social", name: "Social Butterfly", icon: "🦋", tier: "silver", desc: "Take the other side against 5 different friends.", progress: (f) => count(f.opponents, 5) },
  { id: "founder", name: "Founder", icon: "🏁", tier: "bronze", desc: "Start a group.", progress: (f) => count(f.groupsCreated, 1) },
  { id: "oracle", name: "Oracle", icon: "🔮", tier: "silver", desc: "Call the winner of a 3+ way market.", progress: (f) => count(f.multiWayWins, 1) },
  { id: "line_maker", name: "Line Maker", icon: "✍️", tier: "bronze", desc: "Get your own line added to a bet.", progress: (f) => count(f.linesAdded, 1) },
  { id: "explorer", name: "Renaissance", icon: "🧭", tier: "silver", desc: "Bet in 4 different categories.", progress: (f) => count(f.categories, 4) },
];

export const BADGE_BY_ID = new Map(BADGES.map((b) => [b.id, b]));

export function isUnlocked(def: BadgeDef, f: BadgeFacts): boolean {
  const [cur, target] = def.progress(f);
  return cur >= target;
}

/** Pure: which badge ids the facts qualify for. */
export function evaluateBadges(f: BadgeFacts): string[] {
  return BADGES.filter((b) => isUnlocked(b, f)).map((b) => b.id);
}

// ---------------- DB glue ----------------

type Db = PrismaClient | Prisma.TransactionClient;

/** The feed line awardBadges posts for an unlock. */
export const badgeUnlockText = (def: BadgeDef) => `unlocked ${def.icon} ${def.name}`;

export async function gatherBadgeFacts(db: Db, userId: string): Promise<BadgeFacts> {
  const [picks, betsCreated, groupsCreated, debtsPaid, linesAdded, memberships] = await Promise.all([
    db.pick.findMany({
      where: { userId },
      select: {
        result: true,
        net: true,
        odds: true,
        localHour: true,
        createdAt: true,
        settledAt: true,
        outcomeId: true,
        marketId: true,
        bet: { select: { stakeType: true, category: true } },
        market: { select: { _count: { select: { outcomes: true } }, picks: { select: { userId: true, outcomeId: true } } } },
      },
    }),
    db.bet.count({ where: { creatorId: userId } }),
    db.activity.count({ where: { userId, type: "GROUP_CREATED" } }),
    db.transfer.count({ where: { fromId: userId, paidAt: { not: null } } }),
    db.market.count({ where: { proposerId: userId, status: "ACTIVE" } }),
    db.groupMember.findMany({ where: { userId }, select: { groupId: true } }),
  ]);

  const rec = summarizePicks(picks);
  const wins = picks.filter((p) => p.result === "WIN");
  const longestWinOdds = wins.length ? Math.max(...wins.map((p) => p.odds)) : null;

  // Rivalries: per opponent, W/L on markets where they took a different side.
  const vs = new Map<string, { w: number; l: number }>();
  for (const p of picks) {
    for (const other of p.market.picks) {
      if (other.userId === userId || other.outcomeId === p.outcomeId) continue;
      const r = vs.get(other.userId) ?? { w: 0, l: 0 };
      if (p.result === "WIN") r.w++;
      if (p.result === "LOSS") r.l++;
      vs.set(other.userId, r);
    }
  }
  let rivalryBest = 0;
  for (const r of vs.values()) if (r.w > r.l) rivalryBest = Math.max(rivalryBest, r.w);

  let groupChamp = false;
  for (const { groupId } of memberships) {
    if (groupChamp) break;
    groupChamp = await isGroupChamp(db, groupId, userId);
  }

  return {
    picks: picks.length,
    betsCreated,
    bestStreak: rec.bestStreak,
    longestWinOdds,
    rivalryBest,
    groupChamp,
    debtsPaid,
    nightOwlPicks: picks.filter((p) => p.localHour != null && p.localHour >= 0 && p.localHour < 4).length,
    wins: rec.wins,
    decided: rec.wins + rec.losses,
    opponents: vs.size,
    groupsCreated,
    multiWayWins: wins.filter((p) => p.market._count.outcomes >= 3).length,
    linesAdded,
    categories: new Set(picks.map((p) => p.bet.category)).size,
  };
}

/** #1 by wins in a group of 3+ members, with at least 5 settled picks there. */
async function isGroupChamp(db: Db, groupId: string, userId: string) {
  const members = await db.groupMember.count({ where: { groupId } });
  if (members < 3) return false;
  const rows = await db.pick.groupBy({
    by: ["userId", "result"],
    where: { bet: { groupId }, result: { in: ["WIN", "LOSS"] } },
    _count: { _all: true },
  });
  const per = new Map<string, { w: number; n: number }>();
  for (const r of rows) {
    const e = per.get(r.userId) ?? { w: 0, n: 0 };
    e.n += r._count._all;
    if (r.result === "WIN") e.w += r._count._all;
    per.set(r.userId, e);
  }
  const me = per.get(userId);
  if (!me || me.n < 5) return false;
  for (const [id, e] of per) if (id !== userId && e.w >= me.w) return false;
  return true;
}

/** Re-evaluate a user's badges and record any new unlocks (with a feed item). Never throws. */
export async function awardBadges(db: PrismaClient, userId: string, at = new Date()): Promise<string[]> {
  try {
    const [facts, have] = await Promise.all([
      gatherBadgeFacts(db, userId),
      db.userBadge.findMany({ where: { userId }, select: { badge: true } }),
    ]);
    const owned = new Set(have.map((b) => b.badge));
    const fresh = evaluateBadges(facts).filter((id) => !owned.has(id));
    for (const id of fresh) {
      const def = BADGE_BY_ID.get(id)!;
      await db.userBadge.upsert({
        where: { userId_badge: { userId, badge: id } },
        create: { userId, badge: id, unlockedAt: at },
        update: {},
      });
      await db.activity.create({ data: { type: "BADGE", text: badgeUnlockText(def), userId, createdAt: at } });
    }
    return fresh;
  } catch (e) {
    console.error("[badges]", e);
    return [];
  }
}

export async function awardBadgesFor(db: PrismaClient, userIds: Iterable<string>, at?: Date) {
  for (const id of new Set(userIds)) await awardBadges(db, id, at);
}

/**
 * After paid marks are undone: take back badges those marks earned. A badge goes only if it was
 * unlocked at or after the earliest undone mark, isn't earned any more, and would still be earned
 * with the undone marks counted (so the unmark is the reason). Its unlock feed item goes with it.
 * Runs inside the caller's transaction. `undone` maps debtor id -> the paidAt of each undone mark.
 */
export async function revokeUnearnedPaidBadges(db: Db, undone: Map<string, Date[]>): Promise<{ userId: string; badge: string }[]> {
  const revoked: { userId: string; badge: string }[] = [];
  for (const [userId, paidAts] of undone) {
    if (!paidAts.length) continue;
    const since = new Date(Math.min(...paidAts.map((d) => d.getTime())));
    const owned = await db.userBadge.findMany({ where: { userId, unlockedAt: { gte: since } } });
    if (!owned.length) continue;
    const facts = await gatherBadgeFacts(db, userId);
    const withMarks: BadgeFacts = { ...facts, debtsPaid: facts.debtsPaid + paidAts.length };
    for (const ub of owned) {
      const def = BADGE_BY_ID.get(ub.badge);
      if (!def || isUnlocked(def, facts) || !isUnlocked(def, withMarks)) continue;
      await db.userBadge.delete({ where: { id: ub.id } });
      await db.activity.deleteMany({ where: { userId, type: "BADGE", text: badgeUnlockText(def), createdAt: ub.unlockedAt } });
      revoked.push({ userId, badge: ub.badge });
    }
  }
  return revoked;
}
