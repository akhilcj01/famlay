import type { PrismaClient } from "@prisma/client";
import { BADGES, gatherBadgeFacts } from "./badges";
import type { BadgeView } from "@/components/BadgeGrid";

/** Every badge with unlock state + progress, unlocked first. */
export async function badgeViews(db: PrismaClient, userId: string): Promise<BadgeView[]> {
  const [facts, have] = await Promise.all([gatherBadgeFacts(db, userId), db.userBadge.findMany({ where: { userId } })]);
  const at = new Map(have.map((b) => [b.badge, b.unlockedAt]));
  return BADGES.map((b) => ({
    id: b.id,
    name: b.name,
    icon: b.icon,
    desc: b.desc,
    tier: b.tier,
    unlockedAt: at.get(b.id)?.toISOString() ?? null,
    progress: b.progress(facts),
  })).sort((a, b) => Number(!!b.unlockedAt) - Number(!!a.unlockedAt));
}
