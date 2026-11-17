import { getCurrentUser } from "@/lib/auth";
import { LIMITS, rateLimit } from "@/lib/ratelimit";
import { withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { getFeedForViewer, type Known } from "@/lib/feed";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Server-Sent Events: GET /api/live?topic=bet:<slug> | group:<id> | feed
 * Sends `hello` with the current version, then `change` whenever it moves. The server polls the
 * DB cheaply (one indexed read every 2.5s) so it works on any host without pub/sub. Streams end
 * after ~55s (serverless-friendly); EventSource reconnects automatically and the client compares
 * versions across reconnects.
 */
const TICK_MS = 2500;
const LIFETIME_MS = 55_000;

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
  // Each stream is held open for most of a minute, so how many one person or network can open is limited.
  if (!(await rateLimit(`live:${user?.id ?? (req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local")}`, LIMITS.live.limit, LIMITS.live.windowMs)).ok) return new Response("slow down", { status: 429 });
  const cache: { known?: Known } = {};
  const first = await version(topic, user?.id ?? null, cache);
  if (first == null) return new Response("not found", { status: 404 });

  const enc = new TextEncoder();
  let closed = false;
  req.signal.addEventListener("abort", () => {
    closed = true;
  });
  const stream = new ReadableStream({
    async start(controller) {
      const write = (s: string) => {
        if (!closed) controller.enqueue(enc.encode(s));
      };
      write(`retry: 3000\nevent: hello\ndata: ${first}\n\n`);
      let last = first;
      const started = Date.now();
      let sincePing = 0;
      try {
        while (!closed && Date.now() - started < LIFETIME_MS) {
          await new Promise((r) => setTimeout(r, TICK_MS));
          if (closed) break;
          const v = await version(topic, user?.id ?? null, cache);
          if (v && v !== last) {
            last = v;
            write(`event: change\ndata: ${v}\n\n`);
            sincePing = 0;
          } else if ((sincePing += TICK_MS) >= 15_000) {
            write(`: ping\n\n`);
            sincePing = 0;
          }
        }
      } catch (e) {
        console.warn("[live] stream error:", e instanceof Error ? e.message : e);
      }
      if (!closed) controller.close();
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
});
