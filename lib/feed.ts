import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hideAmounts } from "@/lib/ledger-view";
import { canSeeAmounts } from "@/lib/market-view";

/** Row shape every activity list renders (components/ActivityList re-exports this). */
export const activityInclude = {
  user: { select: { id: true, username: true } },
  bet: { select: { slug: true, title: true, creatorId: true, groupId: true } },
  group: { select: { id: true } },
};

/**
 * Who the viewer "knows" for the activity feed: people they share a group with, plus anyone
 * they share a bet with (picked on a bet the viewer created or picked on, or created a bet the
 * viewer picked on). Rivals are a subset of the latter. Always excludes the viewer.
 *
 * Three indexed reads (GroupMember.groupId, Pick.userId / Pick.betId, Bet.creatorId), no N+1.
 */
export async function knownPeople(db: PrismaClient, viewerId: string): Promise<{ groupIds: string[]; userIds: string[] }> {
  const myGroups = await db.groupMember.findMany({ where: { userId: viewerId }, select: { groupId: true } });
  const groupIds = myGroups.map((g) => g.groupId);
  const [mates, coPickers, creators] = await Promise.all([
    groupIds.length
      ? db.groupMember.findMany({ where: { groupId: { in: groupIds }, userId: { not: viewerId } }, select: { userId: true }, distinct: ["userId"] })
      : Promise.resolve([]),
    db.pick.findMany({
      where: { userId: { not: viewerId }, bet: { OR: [{ creatorId: viewerId }, { picks: { some: { userId: viewerId } } }] } },
      select: { userId: true },
      distinct: ["userId"],
    }),
    db.bet.findMany({ where: { creatorId: { not: viewerId }, picks: { some: { userId: viewerId } } }, select: { creatorId: true }, distinct: ["creatorId"] }),
  ]);
  const userIds = new Set<string>();
  for (const m of mates) userIds.add(m.userId);
  for (const p of coPickers) userIds.add(p.userId);
  for (const b of creators) userIds.add(b.creatorId);
  return { groupIds, userIds: [...userIds] };
}

/**
 * Feed scope, applied in the query: everything in the viewer's groups (group members only), plus
 * non-group events by the viewer or people they know. Strangers' events, including their
 * "joined Callit" rows, never match; group-scoped events from groups the viewer isn't in never
 * match either, even when a friend made them.
 */
export function feedWhere(viewerId: string, known: { groupIds: string[]; userIds: string[] }): Prisma.ActivityWhereInput {
  return {
    OR: [
      ...(known.groupIds.length ? [{ groupId: { in: known.groupIds } }] : []),
      { groupId: null, userId: { in: [viewerId, ...known.userIds] } },
    ],
  };
}

export async function feedScope(db: PrismaClient, viewerId: string): Promise<Prisma.ActivityWhereInput> {
  return feedWhere(viewerId, await knownPeople(db, viewerId));
}

type BetRef = { slug: string; creatorId: string };

/**
 * Slugs of the bets in `items` whose amounts `viewerId` may see (§4.6, canSeeAmounts): the ones they
 * created or picked on. Being in the bet's group is not enough. One indexed read.
 */
export async function amountBetSlugs(db: PrismaClient, viewerId: string | null | undefined, items: { bet?: BetRef | null }[]): Promise<Set<string>> {
  const bets = new Map<string, BetRef>();
  for (const a of items) if (a.bet) bets.set(a.bet.slug, a.bet);
  if (!viewerId || !bets.size) return new Set();
  const picked = await db.pick.findMany({ where: { userId: viewerId, bet: { slug: { in: [...bets.keys()] } } }, select: { bet: { select: { slug: true } } } });
  const pickedSlugs = new Set(picked.map((p) => p.bet.slug));
  return new Set(
    [...bets.values()].filter((b) => canSeeAmounts({ viewerId, creatorId: b.creatorId, pickerIds: pickedSlugs.has(b.slug) ? [viewerId] : [] })).map((b) => b.slug),
  );
}

/**
 * Activity rows as `viewerId` may read them: stored text keeps its amounts ("· $10 changed hands"),
 * so rows about a bet the viewer isn't in get them removed here, in the data layer (hideAmounts),
 * before anything renders. Rows without a bet are untouched.
 */
export async function redactActivity<T extends { text: string; bet?: BetRef | null }>(db: PrismaClient, viewerId: string | null | undefined, items: T[]): Promise<T[]> {
  const ok = await amountBetSlugs(db, viewerId, items);
  return items.map((a) => (a.bet && !ok.has(a.bet.slug) ? { ...a, text: hideAmounts(a.text) } : a));
}

/**
 * The viewer's activity feed: rows matching feedScope, newest first, with the activityInclude
 * shape, amounts redacted on bets the viewer isn't in. `cursor` is the id of the last row already
 * shown (keyset-style "load more").
 */
export async function getFeedForViewer(
  viewerId: string,
  opts: { take?: number; cursor?: string; db?: PrismaClient } = {},
) {
  const db = opts.db ?? prisma;
  const rows = await db.activity.findMany({
    where: await feedScope(db, viewerId),
    include: activityInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: opts.take ?? 60,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
  return redactActivity(db, viewerId, rows);
}
