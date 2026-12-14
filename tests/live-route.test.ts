import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * /api/live?topic=feed scopes through getFeedForViewer (lib/feed.ts), the same loader as /feed:
 * the version it answers only ever comes from in-scope rows. A stranger's activity, or another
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

/** The version the endpoint answers for a topic, or the status when it refuses. */
async function ask(topic: string): Promise<string | number> {
  const r = await GET(new Request(`http://localhost/api/live?topic=${encodeURIComponent(topic)}`));
  return r.ok ? ((await r.json()) as { v: string }).v : r.status;
}

describe("/api/live topic=feed", () => {
  it("needs a signed-in viewer", async () => {
    viewer.current = null;
    expect((await GET(new Request("http://localhost/api/live?topic=feed"))).status).toBe(404);
  });

  it("answers the newest in-scope row at once; out-of-scope rows never move it, in-scope rows do", async () => {
    viewer.current = me;
    await act(me.id);
    const mine = await act(mate, myGroup);
    // Newer, but out of scope: a stranger's own row and another group's row (by my group mate).
    await act(stranger);
    await act(mate, otherGroup);
    const r = await GET(new Request("http://localhost/api/live?topic=feed"));
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(await r.json()).toEqual({ v: mine.id });

    await act(stranger);
    await act(stranger, otherGroup);
    expect(await ask("feed")).toBe(mine.id);

    const fresh = await act(mate, myGroup);
    expect(await ask("feed")).toBe(fresh.id);
  });
});
