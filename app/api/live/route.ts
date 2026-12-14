import { getCurrentUser } from "@/lib/auth";
import { LIMITS, rateLimit } from "@/lib/ratelimit";
import { withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getFeedForViewer, type Known } from "@/lib/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 10;

/**
 * GET /api/live?topic=bet:<slug> | group:<id> | feed: the topic's current version, as JSON
 * ({ v }). The page asks every few seconds while it is on screen and refreshes when the version
 * moves (components/Live.tsx). One quick indexed read and done: it used to hold a stream open for
 * a minute at a time, which kept a server running for as long as any tab was open, and that alone
 * used up the host's free monthly allowance.
 */

async function version(topic: string, userId: string | null, cache: { known?: Known } = {}): Promise<string | null> {
  if (topic.startsWith("bet:")) {
    const b = await prisma.bet.findUnique({ where: { slug: topic.slice(4) }, select: { updatedAt: true, status: true } });
    return b ? `${b.status}:${b.updatedAt.getTime()}` : null;
  }
  if (topic.startsWith("group:")) {
    if (!userId) return null;
    const groupId = topic.slice(6);
    const member = await prisma.groupMember.findUnique({ where: { userId_groupId: { userId, groupId } } });
    if (!member) return null;
    const a = await prisma.activity.findFirst({ where: { groupId }, orderBy: { createdAt: "desc" }, select: { id: true } });
    return a?.id ?? "0";
  }
  if (topic === "feed") {
    if (!userId) return null;
    // The /feed page's own loader, so only in-scope rows ever ping the viewer. The people the viewer
    // knows are looked up once per stream (~55s), not on every tick.
    const [a] = await getFeedForViewer(userId, { take: 1, db: prisma, scope: cache });
    return a?.id ?? "0";
  }
  return null;
}

export const GET = withSafeRoute("GET /api/live", async function get(req: Request) {
  const topic = new URL(req.url).searchParams.get("topic") ?? "";
  if (!/^(bet:[a-z0-9]{3,16}|group:[a-zA-Z0-9_-]{1,40}|feed)$/.test(topic)) return new Response("bad topic", { status: 400 });
  const user = await getCurrentUser();
  // A tab on screen asks every few seconds: a limit per person or network keeps that bounded.
  if (!(await rateLimit(`live:${user?.id ?? (req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local")}`, LIMITS.live.limit, LIMITS.live.windowMs)).ok) return new Response("slow down", { status: 429 });
  const cache: { known?: Known } = {};
  const first = await version(topic, user?.id ?? null, cache);
  if (first == null) return new Response("not found", { status: 404 });

  return Response.json({ v: first }, { headers: { "cache-control": "no-store" } });
});
