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
  /** Display name. Ids are stable; names changed in D8 (see LEGACY_NAMES). */
  name: string;
  /** Phosphor icon name (components/BadgeIcon.tsx maps it). Never an emoji. */
  icon: string;
  tier: Tier;
  desc: string;
  /** [current, target] for a progress bar. */
  progress: (f: BadgeFacts) => [number, number];
};

const count = (cur: number, target: number): [number, number] => [Math.min(cur, target), target];

export const BADGES: BadgeDef[] = [
  { id: "first_pick", name: "First Call", icon: "FlagBanner", tier: "bronze", desc: "First pick is locked. You're on the board.", progress: (f) => count(f.picks, 1) },
  { id: "first_bet", name: "The Opener", icon: "PlusCircle", tier: "bronze", desc: "You set the first line. Friends can take a side.", progress: (f) => count(f.betsCreated, 1) },
  { id: "creator_10", name: "Line Cook", icon: "NotePencil", tier: "silver", desc: "Ten lines opened. The group is using your board.", progress: (f) => count(f.betsCreated, 10) },
  { id: "creator_25", name: "Twenty-Five Deep", icon: "SquaresFour", tier: "gold", desc: "Twenty-five lines. You are the one opening the board.", progress: (f) => count(f.betsCreated, 25) },
  { id: "streak_3", name: "Heater", icon: "Lightning", tier: "bronze", desc: "Three wins in a row. The heater is official.", progress: (f) => count(f.bestStreak, 3) },
  { id: "streak_5", name: "Five Straight", icon: "TrendUp", tier: "silver", desc: "Five straight. Write it on the ledger.", progress: (f) => count(f.bestStreak, 5) },
  { id: "streak_10", name: "Unconscious", icon: "Pulse", tier: "gold", desc: "Ten in a row. That's unconscious.", progress: (f) => count(f.bestStreak, 10) },
  {
    id: "underdog",
    name: "Long Shot",
    icon: "ArrowBendUpRight",
    tier: "silver",
    desc: "A win at +300 or longer. That's a long shot.",
    progress: (f) => [f.longestWinOdds != null && f.longestWinOdds >= 300 ? 1 : 0, 1],
  },
  {
    id: "rivalry_king",
    name: "Series Lead",
    icon: "Users",
    tier: "gold",
    desc: "Lead a rivalry with at least five wins.",
    progress: (f) => count(f.rivalryBest, 5),
  },
  { id: "group_champ", name: "Group Champ", icon: "Ranking", tier: "gold", desc: "First in a group, with five or more settled picks.", progress: (f) => [f.groupChamp ? 1 : 0, 1] },
  { id: "settle_saint", name: "Settle-Up Saint", icon: "CheckCircle", tier: "silver", desc: "Five IOUs marked paid. You close your books.", progress: (f) => count(f.debtsPaid, 5) },
  { id: "night_owl", name: "Night Owl", icon: "Moon", tier: "bronze", desc: "You locked a pick between midnight and 4 a.m.", progress: (f) => count(f.nightOwlPicks, 1) },
  {
    id: "sharp",
    name: "Sharp",
    icon: "Crosshair",
    tier: "gold",
    desc: "Sixty percent or better, twenty or more decided picks.",
    // Volume counts toward the bar, but it only completes with the hit rate.
    progress: (f) => (f.decided >= 20 && f.wins / f.decided >= 0.6 ? [1, 1] : [Math.min(f.decided / 20, 0.95), 1]),
  },
  { id: "social", name: "Five Rivals", icon: "UsersThree", tier: "silver", desc: "You have taken the other side against five different friends.", progress: (f) => count(f.opponents, 5) },
  { id: "founder", name: "Founder", icon: "Plus", tier: "bronze", desc: "You started a group.", progress: (f) => count(f.groupsCreated, 1) },
  { id: "oracle", name: "Oracle", icon: "Eye", tier: "silver", desc: "You called the winner in a three-or-more-way market.", progress: (f) => count(f.multiWayWins, 1) },
  { id: "line_maker", name: "Line Maker", icon: "PencilLine", tier: "bronze", desc: "Your line is on the board. Someone can take it.", progress: (f) => count(f.linesAdded, 1) },
  { id: "explorer", name: "Four Categories", icon: "SquaresFour", tier: "silver", desc: "Picks in four categories. The board is bigger than one sport.", progress: (f) => count(f.categories, 4) },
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

/** Names before the D8 renames (team/research/badge-catalog.json), for cleaning up older feed rows. */
export const LEGACY_NAMES: Record<string, string> = {
  first_bet: "Bookie",
  creator_25: "The House",
  streak_5: "On Fire",
  underdog: "Dog Day",
  rivalry_king: "Rivalry King",
  social: "Social Butterfly",
  explorer: "Renaissance",
};

/** The feed line awardBadges posts for an unlock. Text only: no icon name, no emoji. */
export const badgeUnlockText = (def: BadgeDef) => `unlocked ${def.name}`;

/**
 * Matches this badge's unlock feed row in any format we have written: the current
 * "unlocked <name>" and the pre-D8 "unlocked <emoji> <name>" (with the old name if it was renamed).
 */
function badgeActivityText(def: BadgeDef): Prisma.ActivityWhereInput[] {
  const names = [def.name, LEGACY_NAMES[def.id]].filter((n): n is string => !!n);
  return names.flatMap((n) => [{ text: `unlocked ${n}` }, { AND: [{ text: { startsWith: "unlocked " } }, { text: { endsWith: ` ${n}` } }] }]);
}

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
      await db.activity.deleteMany({ where: { userId, type: "BADGE", createdAt: ub.unlockedAt, OR: badgeActivityText(def) } });
      revoked.push({ userId, badge: ub.badge });
    }
  }
  return revoked;
}
