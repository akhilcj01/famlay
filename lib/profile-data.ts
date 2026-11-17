import "server-only";
import type { PrismaClient } from "@prisma/client";
import { betCardInclude } from "@/components/BetCard";
import { badgeViews } from "./badges-view";
import { rivalStreaksFor, userRecord, type NetByStake, type Record_ } from "./stats";

/**
 * Data for /u/[username]. Settled amounts are private: `netByStake` and `netByBet` are only
 * computed when the viewer IS the profile owner, and the public record never carries `net`, so
 * nothing amount-shaped can reach a logged-out viewer or another user via props/RSC payload.
 */
export type PublicRecord = Omit<Record_, "net">;

export async function profileView(db: PrismaClient, username: string, viewerId: string | null) {
  const u = await db.user.findUnique({ where: { username }, select: { id: true, username: true, createdAt: true } });
  if (!u) return null;
  const isOwner = viewerId != null && viewerId === u.id;
  const [full, created, bets, picks, badges, streaks] = await Promise.all([
    userRecord(db, u.id),
    db.bet.count({ where: { creatorId: u.id } }),
    db.bet.findMany({
      where: { OR: [{ creatorId: u.id }, { picks: { some: { userId: u.id } } }] },
      // Cards show the stake type only; the amount column is never read for a profile.
      omit: { stakeAmount: true, stakeLabel: true },
      include: betCardInclude,
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
    db.pick.findMany({ where: { userId: u.id }, select: { betId: true, result: true } }),
    badgeViews(db, u.id),
    rivalStreaksFor(db, u.id),
  ]);
  const { net, ...record } = full;
  let netByStake: NetByStake | null = null;
  let netByBet: Map<string, number> | null = null;
  if (isOwner) {
    netByStake = net;
    netByBet = new Map();
    // Per-bet amounts are only queried for the owner.
    const nets = await db.pick.findMany({ where: { userId: u.id }, select: { betId: true, net: true } });
    for (const p of nets) netByBet.set(p.betId, (netByBet.get(p.betId) ?? 0) + p.net);
  }
  return {
    user: u,
    isOwner,
    record: record as PublicRecord,
    created,
    bets,
    badges,
    streaks,
    pendingPicks: picks.filter((p) => p.result === "PENDING").length,
    netByStake,
    netByBet,
  };
}
