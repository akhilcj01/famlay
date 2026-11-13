import "server-only";
import { prisma } from "./db";
import { groupSlides, userSlides, type Slide } from "./wrapped-slides";
import { PERIODS, isPeriod, loadGroupWrapped, loadUserWrapped, type Period } from "./wrapped";

export const PERIOD_OPTIONS = (Object.keys(PERIODS) as Period[]).map((id) => ({ id, label: PERIODS[id].label }));

export function parsePeriod(p: unknown): Period {
  return isPeriod(p) ? p : "month";
}

export function parseSlide(s: unknown): number {
  const n = Number(s);
  return Number.isInteger(n) && n >= 0 && n < 20 ? n : 0;
}

/**
 * A user's Wrapped story. Settled amounts are included only when `viewerId` is the owner; pass
 * null for public surfaces (OG images, logged-out visitors) so amounts never leave the server.
 */
export async function userStory(
  username: string,
  period: Period,
  viewerId: string | null,
): Promise<{ user: { id: string; username: string; emoji: string }; slides: Slide[] } | null> {
  const user = await prisma.user.findUnique({ where: { username }, select: { id: true, username: true, emoji: true } });
  if (!user) return null;
  const stats = await loadUserWrapped(prisma, user.id, period);
  return { user, slides: userSlides(stats, user.username, PERIODS[period].label, { showAmounts: viewerId != null && viewerId === user.id }) };
}

export async function groupStory(id: string, period: Period): Promise<{ group: { id: string; name: string; emoji: string }; slides: Slide[] } | null> {
  const group = await prisma.group.findUnique({ where: { id }, select: { id: true, name: true, emoji: true } });
  if (!group) return null;
  const stats = await loadGroupWrapped(prisma, group.id, period);
  return { group, slides: groupSlides(stats, group, PERIODS[period].label) };
}
