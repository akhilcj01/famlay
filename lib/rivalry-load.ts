// Prisma loaders for lead-change events (lib/lead-change.ts) and the public rivalry view
// (lib/rivalry-share.ts). The pure logic lives in those files; this is only the query layer.
import type { PrismaClient } from "@prisma/client";
import { leadChange, LEAD_FRESH_DAYS, type H2HResult, type LeadChangeEvent } from "./lead-change";
import { rivalryShareView, type ShareGame, type ShareUser } from "./rivalry-share";
import { headToHeadGames } from "./stats";

type DecidedGame = { opponentId: string; betId: string; result: "W" | "L" | "P"; settledAt: Date };

/** Decided head-to-head games for `meId` (same rule as headToHeadGames), optionally vs one friend. */
async function decidedGames(db: PrismaClient, meId: string, friendId?: string): Promise<DecidedGame[]> {
  const mine = await db.pick.findMany({
    where: { userId: meId, ...(friendId ? { market: { picks: { some: { userId: friendId } } } } : {}) },
    select: { marketId: true },
  });
  if (!mine.length) return [];
  const picks = await db.pick.findMany({
    where: { marketId: { in: [...new Set(mine.map((p) => p.marketId))] }, ...(friendId ? { userId: { in: [meId, friendId] } } : {}) },
    select: { userId: true, betId: true, marketId: true, outcomeId: true, result: true, createdAt: true, settledAt: true },
  });
  return headToHeadGames(meId, picks)
    .filter((g) => g.result && (!friendId || g.opponentId === friendId))
    .map((g) => ({ opponentId: g.opponentId, betId: g.betId, result: g.result!, settledAt: g.at }));
}

const titlesFor = async (db: PrismaClient, ids: string[]) =>
  new Map((await db.bet.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, title: true, groupId: true } })).map((b) => [b.id, b]));

/**
 * The latest lead-change event per friend for `viewerId`. With `friendId`, just that friend (the
 * rivalry page). Without it (Home), only friends with a settlement in the last 7 days are computed.
 */
export async function leadEventsFor(db: PrismaClient, viewerId: string, opts: { friendId?: string; now?: Date } = {}): Promise<LeadChangeEvent[]> {
  const now = opts.now ?? new Date();
  if (!opts.friendId) {
    const since = new Date(now.getTime() - LEAD_FRESH_DAYS * 86_400_000);
    const recent = await db.pick.count({ where: { userId: viewerId, settledAt: { gte: since } } });
    if (!recent) return [];
  }
  const games = await decidedGames(db, viewerId, opts.friendId);
  const byFriend = new Map<string, DecidedGame[]>();
  for (const g of games) byFriend.set(g.opponentId, [...(byFriend.get(g.opponentId) ?? []), g]);
  const since = now.getTime() - LEAD_FRESH_DAYS * 86_400_000;
  const live = [...byFriend].filter(([, xs]) => opts.friendId || xs.some((g) => g.settledAt.getTime() >= since));
  if (!live.length) return [];
  const [users, bets] = await Promise.all([
    db.user.findMany({ where: { id: { in: live.map(([id]) => id) } }, select: { id: true, username: true } }),
    titlesFor(db, live.flatMap(([, xs]) => xs.map((g) => g.betId))),
  ]);
  const names = new Map(users.map((u) => [u.id, u.username]));
  return live
    .map(([friendId, xs]) =>
      leadChange({
        friendId,
        friendName: names.get(friendId) ?? "Your friend",
        games: xs.map((g): H2HResult => ({ betId: g.betId, result: g.result, settledAt: g.settledAt, title: bets.get(g.betId)?.groupId ? undefined : bets.get(g.betId)?.title })),
      }),
    )
    .filter((e): e is LeadChangeEvent => !!e);
}

/** Case-insensitive username lookup (usernameKey). */
const byName = (db: PrismaClient, raw: string) => {
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {}
  return /^[\p{L}\p{N}_.\- ]{1,40}$/u.test(name) ? db.user.findUnique({ where: { usernameKey: name.trim().toLowerCase() }, select: { id: true, username: true } }) : Promise.resolve(null);
};

/** Public rivalry view for /vs/[a]/[b] and its cards; null when either user is unknown or a == b. */
export async function loadRivalryShare(db: PrismaClient, aName: string, bName: string, base?: string | null) {
  const [a, b] = await Promise.all([byName(db, aName), byName(db, bName)]);
  if (!a || !b || a.id === b.id) return null;
  const games = await decidedGames(db, a.id, b.id);
  const bets = await titlesFor(db, games.map((g) => g.betId));
  const shareGames: ShareGame[] = games.map((g) => ({ betId: g.betId, result: g.result, settledAt: g.settledAt, title: bets.get(g.betId)?.title ?? "", groupId: bets.get(g.betId)?.groupId ?? null }));
  return { a: a as ShareUser, b: b as ShareUser, view: rivalryShareView({ a, b, games: shareGames, base }) };
}
