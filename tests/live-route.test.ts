import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * /api/live?topic=feed scopes through getFeedForViewer (lib/feed.ts), the same loader as /feed:
 * its `hello` and `change` events only ever carry in-scope rows. A stranger's activity, or another
 * group's, never pings the viewer.
 */
const viewer = vi.hoisted(() => ({ current: null as null | { id: string; username: string } }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => viewer.current }));

const { GET } = await import("@/app/api/live/route");

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `lv${Date.now().toString(36)}`;
const mk = async (n: string) => {
  const name = `${tag}${n}`;
  return db.user.create({ data: { username: name, usernameKey: name, emoji: "x", email: `${name}@lv.test` } });
};
let t = Date.now() - 60_000;
const act = (userId: string, groupId: string | null = null) =>
  db.activity.create({ data: { type: groupId ? "GROUP_JOINED" : "JOINED", text: "joined", userId, groupId, createdAt: new Date((t += 1000)) } });

let me: { id: string; username: string }, mate: string, stranger: string, myGroup: string, otherGroup: string;

beforeAll(async () => {
  const [a, b, c] = await Promise.all([mk("me"), mk("mate"), mk("str")]);
  me = { id: a.id, username: a.username };
  mate = b.id;
  stranger = c.id;
  myGroup = (await db.group.create({ data: { name: "Live", inviteCode: `${tag}a`, members: { create: [{ userId: me.id }, { userId: mate }] } } })).id;
  otherGroup = (await db.group.create({ data: { name: "Other", inviteCode: `${tag}b`, members: { create: [{ userId: stranger }, { userId: mate }] } } })).id;
});
afterAll(() => db.$disconnect());

/** Opens the stream and returns a reader of whole SSE events ("event: x\ndata: y"). */
function open(topic: string) {
  const ac = new AbortController();
  const res = GET(new Request(`http://localhost/api/live?topic=${encodeURIComponent(topic)}`, { signal: ac.signal }));
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let buf = "";
  let pending: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
  const dec = new TextDecoder();
  const next = async (ms: number): Promise<{ event: string; data: string } | null> => {
    const r = await res;
    reader ??= r.body!.getReader();
    const stop = Date.now() + ms;
    for (;;) {
      const i = buf.indexOf("\n\n");
      if (i >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const event = /^event: (.*)$/m.exec(block)?.[1];
        if (!event) continue; // ": ping" comments
        return { event, data: /^data: (.*)$/m.exec(block)?.[1] ?? "" };
      }
      const left = stop - Date.now();
      if (left <= 0) return null;
      // One read in flight at a time: a read that loses the race stays pending for the next call.
      pending ??= reader.read();
      const chunk = await Promise.race([pending, new Promise<null>((r) => setTimeout(() => r(null), left))]);
      if (!chunk) return null;
      pending = null;
      if (chunk.done) return null;
      buf += dec.decode(chunk.value, { stream: true });
    }
  };
  const close = async () => {
    ac.abort();
    await reader?.cancel().catch(() => {});
  };
  return { res, next, close };
}

describe("/api/live topic=feed", () => {
  it("needs a signed-in viewer", async () => {
    viewer.current = null;
    expect((await GET(new Request("http://localhost/api/live?topic=feed"))).status).toBe(404);
  });

  it("hello is the newest in-scope row; out-of-scope rows never emit, in-scope rows do", async () => {
    viewer.current = me;
    await act(me.id);
    const mine = await act(mate, myGroup);
    // Newer, but out of scope: a stranger's own row and another group's row (by my group mate).
    await act(stranger);
    await act(mate, otherGroup);

    const s = open("feed");
    try {
      expect((await s.res).headers.get("content-type")).toContain("text/event-stream");
      expect(await s.next(2000)).toEqual({ event: "hello", data: mine.id });

      await act(stranger);
      await act(stranger, otherGroup);
      expect(await s.next(3500)).toBeNull(); // a tick passed (2.5s) with nothing in scope

      const fresh = await act(mate, myGroup);
      expect(await s.next(4000)).toEqual({ event: "change", data: fresh.id });
    } finally {
      await s.close();
    }
  }, 20_000);
});
