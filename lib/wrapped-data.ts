import "server-only";
import type { PrismaClient } from "@prisma/client";
import { prisma } from "./db";
import { groupSlides, toPublicGroupStats, toPublicStats, userSlides, type Slide } from "./wrapped-slides";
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
 * A user's Wrapped story. Wrapped is a share surface for every viewer, the owner included (the
 * in-app story has a share button on every slide and is made to be screenshotted), so settled
 * amounts are stripped here, before slides exist: no "$", no meals, no net in the slides, the RSC
 * payload or the /api/og/wrapped image.
 */
export async function userStory(username: string, period: Period, db: PrismaClient = prisma): Promise<{ user: { id: string; username: string; emoji: string }; slides: Slide[] } | null> {
  const user = await db.user.findUnique({ where: { username }, select: { id: true, username: true, emoji: true } });
  if (!user) return null;
  const stats = toPublicStats(await loadUserWrapped(db, user.id, period));
  return { user, slides: userSlides(stats, user.username, PERIODS[period].label) };
}

/** A group's Wrapped story; same rule as userStory (the upset slide keeps the price, never the payout). */
export async function groupStory(id: string, period: Period, db: PrismaClient = prisma): Promise<{ group: { id: string; name: string; emoji: string }; slides: Slide[] } | null> {
  const group = await db.group.findUnique({ where: { id }, select: { id: true, name: true, emoji: true } });
  if (!group) return null;
  const stats = toPublicGroupStats(await loadGroupWrapped(db, group.id, period));
  return { group, slides: groupSlides(stats, group, PERIODS[period].label) };
}

const NOT_FOUND_SLIDE: Slide = { id: "x", kicker: "Callit Wrapped", big: "?", headline: "Not found", sub: "", tone: "ink", emoji: "" };

/**
 * Everything the /api/og/wrapped card draws, from its query (`u` or `g`, `period`, `slide`): the one
 * slide and the owner label. The route only lays this out, so tests/privacy-sweep.test.ts can check
 * the card's text (PNG bytes can't be grepped).
 */
export async function wrappedCardData(q: URLSearchParams, db: PrismaClient = prisma): Promise<{ slide: Slide; owner: string }> {
  const period = parsePeriod(q.get("period"));
  const u = q.get("u");
  const g = q.get("g");
  const story = u ? await userStory(u.slice(0, 40), period, db) : g && /^[a-zA-Z0-9_-]{1,40}$/.test(g) ? await groupStory(g, period, db) : null;
  const slides = story?.slides ?? [];
  const slide = slides[Math.min(parseSlide(q.get("slide")), Math.max(0, slides.length - 1))] ?? NOT_FOUND_SLIDE;
  const owner = story ? ("user" in story ? `${story.user.emoji} ${story.user.username}` : `${story.group.emoji} ${story.group.name}`) : "";
  return { slide, owner };
}
