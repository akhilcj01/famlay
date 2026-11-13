// Prisma loaders for lead-change events (lib/lead-change.ts), the one-time moment
// (lib/lead-moment.ts) and the public rivalry link (lib/rivalry-share.ts, /r/[token]). The pure
// logic lives in those files; this is only the query layer. Every record here comes from the one
// head-to-head rule in lib/stats.ts (pairResult): rivalryGames() for a pair, headToHeadGames() for
// "all my friends" on Home.
import type { PrismaClient } from "@prisma/client";
import { isCelebration, isFresh, leadChange, LEAD_FRESH_DAYS, type H2HResult, type LeadChangeEvent } from "./lead-change";
import { leadMomentData, type LeadMomentData } from "./lead-moment";
import { unseenLeadKeys } from "./lead-seen";
import { activeRivalryLink, rivalryCardPath, rivalryLinkPath, rivalryShareByToken } from "./rivalry-link";
import { rivalryShareView, type ShareGame, type ShareUser } from "./rivalry-share";
import { headToHeadGames, rivalryGames } from "./stats";

type DecidedGame = { opponentId: string; betId: string; result: "W" | "L" | "P"; settledAt: Date };

/** Decided head-to-head games for `meId`, optionally vs one friend (then exactly rivalry()'s games). */
async function decidedGames(db: PrismaClient, meId: string, friendId?: string): Promise<DecidedGame[]> {
  if (friendId) {
    const r = await rivalryGames(db, meId, friendId);
    return r.games.map((g) => ({ opponentId: friendId, betId: g.betId, result: g.result, settledAt: g.at }));
  }
  const mine = await db.pick.findMany({ where: { userId: meId }, select: { marketId: true } });
  if (!mine.length) return [];
  const picks = await db.pick.findMany({
    where: { marketId: { in: [...new Set(mine.map((p) => p.marketId))] } },
    select: { userId: true, betId: true, marketId: true, outcomeId: true, result: true, createdAt: true, settledAt: true },
  });
  return headToHeadGames(meId, picks)
    .filter((g): g is typeof g & { result: "W" | "L" | "P" } => g.result !== null)
    .map((g) => ({ opponentId: g.opponentId, betId: g.betId, result: g.result, settledAt: g.at }));
}

const titlesFor = async (db: PrismaClient, ids: string[]) =>
  new Map((await db.bet.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, title: true, groupId: true } })).map((b) => [b.id, b]));

/**
 * The latest lead-change event per friend for `viewerId`. With `friendId`, just that friend (the
 * rivalry page). Without it (Home, the bet page), only friends with a settlement in the last 7 days
 * are computed; `friendIds` narrows that further (the bet page passes the bet's other players).
 */
export async function leadEventsFor(db: PrismaClient, viewerId: string, opts: { friendId?: string; friendIds?: string[]; now?: Date } = {}): Promise<LeadChangeEvent[]> {
  const now = opts.now ?? new Date();
  if (!opts.friendId) {
    const since = new Date(now.getTime() - LEAD_FRESH_DAYS * 86_400_000);
    const recent = await db.pick.count({ where: { userId: viewerId, settledAt: { gte: since } } });
    if (!recent) return [];
  }
  const games = await decidedGames(db, viewerId, opts.friendId);
  const only = opts.friendIds ? new Set(opts.friendIds) : null;
  const byFriend = new Map<string, DecidedGame[]>();
  for (const g of games) if (!only || only.has(g.opponentId)) byFriend.set(g.opponentId, [...(byFriend.get(g.opponentId) ?? []), g]);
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

/**
 * Moments the viewer should still see, newest first: fresh celebrations they haven't seen on ANY
 * device (LeadMomentSeen). `betId` keeps only events whose settle batch includes that bet (the
 * settled bet page). Share data carries the viewer's live link when one exists; otherwise the
 * client mints one on tap.
 */
export async function leadMomentsFor(
  db: PrismaClient,
  viewer: { id: string; username: string },
  opts: { friendId?: string; friendIds?: string[]; betId?: string; base: string; now?: Date; limit?: number },
): Promise<LeadMomentData[]> {
  const now = opts.now ?? new Date();
  const events = (await leadEventsFor(db, viewer.id, { friendId: opts.friendId, friendIds: opts.friendIds, now }))
    .filter((e) => isCelebration(e.kind) && isFresh(e, now) && (!opts.betId || e.betIds.includes(opts.betId)))
    .sort((a, b) => b.settledAt.getTime() - a.settledAt.getTime() || (a.id < b.id ? -1 : 1));
  const unseen = await unseenLeadKeys(db, viewer.id, events.map((e) => e.id));
  const out: LeadMomentData[] = [];
  for (const e of events.filter((x) => unseen.has(x.id)).slice(0, opts.limit ?? 5)) {
    const link = await activeRivalryLink(db, viewer.id, e.friendId);
    const rec = { wins: e.recordAfter.w, losses: e.recordAfter.l, pushes: e.recordAfter.t };
    const d = leadMomentData(e, viewer, link ? { url: `${opts.base}${rivalryLinkPath(link.token)}`, imageUrl: rivalryCardPath(link.token, "square", rec) } : null);
    if (d) out.push(d);
  }
  return out;
}

/** Public rivalry view for /r/[token] and its cards; null when the token is unknown or revoked. */
export async function loadRivalryShare(db: PrismaClient, token: string, base?: string | null) {
  const s = await rivalryShareByToken(db, token);
  if (!s) return null;
  const a: ShareUser = s.owner;
  const b: ShareUser = s.friend;
  const r = await rivalryGames(db, a.id, b.id);
  const bets = await titlesFor(db, r.games.map((g) => g.betId));
  // Only result fields cross into the view-model: no net, stake or IOU field exists on ShareGame.
  const shareGames: ShareGame[] = r.games.map((g) => ({ betId: g.betId, result: g.result, settledAt: g.at, title: bets.get(g.betId)?.title ?? "", groupId: bets.get(g.betId)?.groupId ?? null }));
  return { a, b, token: s.token, view: rivalryShareView({ a, b, games: shareGames, base, path: rivalryLinkPath(s.token) }) };
}
