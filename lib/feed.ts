import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { hideAmounts } from "@/lib/ledger-view";
import { betSideNames, canSeeAmounts } from "@/lib/market-view";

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
export async function knownPeople(db: PrismaClient, viewerId: string): Promise<Known> {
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

type BetRef = { slug: string; creatorId: string };

/**
 * Slugs of the bets in `items` whose amounts `viewerId` may see (§4.6, canSeeAmounts): the ones they
 * picked on, and the ones they created AND are a named side of. Being in the bet's group, or only
 * organizing the bet, is not enough. One indexed read, plus one for bets the viewer created without a pick.
 */
export async function amountBetSlugs(db: PrismaClient, viewerId: string | null | undefined, items: { bet?: BetRef | null }[]): Promise<Set<string>> {
  const bets = new Map<string, BetRef>();
  for (const a of items) if (a.bet) bets.set(a.bet.slug, a.bet);
  if (!viewerId || !bets.size) return new Set();
  const picked = await db.pick.findMany({ where: { userId: viewerId, bet: { slug: { in: [...bets.keys()] } } }, select: { bet: { select: { slug: true } } } });
  const pickedSlugs = new Set(picked.map((p) => p.bet.slug));
  // Bets the viewer has not picked on: they may still be the creator or a friend named as a side.
  const created = [...bets.values()].filter((b) => !pickedSlugs.has(b.slug)).map((b) => b.slug);
  const sidesBySlug = new Map<string, { creatorName: string; sides: string[]; viewerName?: string }>();
  const viewerName = created.length ? (await db.user.findUnique({ where: { id: viewerId }, select: { username: true } }))?.username : undefined;
  if (created.length) {
    const rows = await db.bet.findMany({
      where: { slug: { in: created } },
      select: { slug: true, input: true, creator: { select: { username: true } }, markets: { select: { outcomes: { select: { label: true } } } } },
    });
    for (const r of rows)
      sidesBySlug.set(r.slug, { creatorName: r.creator.username, viewerName, sides: betSideNames(r.input, r.markets.flatMap((m) => m.outcomes.map((o) => o.label))) });
  }
  return new Set(
    [...bets.values()]
      .filter((b) => canSeeAmounts({ viewerId, creatorId: b.creatorId, pickerIds: pickedSlugs.has(b.slug) ? [viewerId] : [], ...sidesBySlug.get(b.slug) }))
      .map((b) => b.slug),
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

export type Known = { groupIds: string[]; userIds: string[] };

/**
 * The viewer's activity feed, the ONE scoping path (the /feed page, home's live activity and the
 * /api/live `feed` topic all call this): everything in the viewer's groups, plus non-group events by
 * the viewer or people they know (knownPeople). Strangers' events, including their "joined Famlay"
 * rows, never match; group-scoped events from groups the viewer isn't in never match either, even
 * when a friend made them. Newest first, activityInclude shape, amounts redacted on bets the viewer
 * isn't in. `cursor` is the id of the last row already shown (keyset-style "load more"). `scope`
 * lets a long-lived caller (an SSE stream) keep the knownPeople result between calls.
 */
export async function getFeedForViewer(
  viewerId: string,
  opts: { take?: number; cursor?: string; db?: PrismaClient; scope?: { known?: Known } } = {},
) {
  const db = opts.db ?? prisma;
  const known = opts.scope ? (opts.scope.known ??= await knownPeople(db, viewerId)) : await knownPeople(db, viewerId);
  const rows = await db.activity.findMany({
    where: {
      OR: [
        ...(known.groupIds.length ? [{ groupId: { in: known.groupIds } }] : []),
        { groupId: null, userId: { in: [viewerId, ...known.userIds] } },
      ],
    },
    include: activityInclude,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: opts.take ?? 60,
    ...(opts.cursor ? { cursor: { id: opts.cursor }, skip: 1 } : {}),
  });
  return redactActivity(db, viewerId, rows);
}
