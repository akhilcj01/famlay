import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";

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

/**
 * The viewer's activity feed: rows matching feedScope, newest first, with the activityInclude
 * shape. `cursor` is the id of the last row already shown (keyset-style "load more").
 */
export async function getFeedForViewer(
  viewerId: string,
  opts: { take?: number; cursor?: string; db?: PrismaClient } = {},
) {
  const db = opts.db ?? prisma;
  return db.activity.findMany({
    where: await feedScope(db, viewerId),
    include: activityInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: opts.take ?? 60,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
}
