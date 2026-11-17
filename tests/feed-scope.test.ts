import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBet, placePick } from "@/lib/bets";
import { getFeedForViewer, knownPeople, redactActivity } from "@/lib/feed";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";

/** Feed scoping: only the viewer's groups and people they know, enforced in the query. */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const input: AnyInput = { template: "ANY", prompt: "feed test", participants: ["A", "B"], category: "sports" };
let n = 0;
const tag = `fs${Date.now().toString(36)}`;
const mk = async () => {
  const name = `${tag}${n++}`;
  const id = (await db.user.create({ data: { username: name, usernameKey: name, emoji: "x", email: `${name}@fs.test` } })).id;
  await db.activity.create({ data: { type: "JOINED", text: "joined", userId: id } });
  return id;
};
const bet = (creatorId: string, groupId?: string) =>
  createBet(db, {
    creatorId,
    title: "A vs B",
    input,
    markets: [buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "A", prob: 0.5 }, { key: "b", label: "B", prob: 0.5 }], 0)],
    why: [],
    stakeType: "POINTS",
    stakeAmount: 10,
    groupId,
  });
/** The one scoping path (lib/feed.ts getFeedForViewer), all rows. */
const feed = (viewer: string) => getFeedForViewer(viewer, { db, take: 500 });

let me: string, groupMate: string, coBettor: string, betCreator: string, stranger: string, outsiderFriend: string;
let myGroup: string, otherGroup: string;

beforeAll(async () => {
  [me, groupMate, coBettor, betCreator, stranger, outsiderFriend] = await Promise.all([mk(), mk(), mk(), mk(), mk(), mk()]);
  // A group with me + groupMate.
  myGroup = (await db.group.create({ data: { name: "Mine", inviteCode: `${tag}a`, members: { create: [{ userId: me }, { userId: groupMate }] } } })).id;
  await db.activity.create({ data: { type: "GROUP_JOINED", text: "joined Mine", userId: groupMate, groupId: myGroup } });
  // A group I'm not in: stranger + coBettor (my friend). Its events stay private to its members.
  otherGroup = (await db.group.create({ data: { name: "Theirs", inviteCode: `${tag}b`, members: { create: [{ userId: stranger }, { userId: coBettor }] } } })).id;
  await db.activity.create({ data: { type: "GROUP_JOINED", text: "joined Theirs", userId: coBettor, groupId: otherGroup } });
  await bet(stranger, otherGroup);

  // coBettor picks on my bet; I pick on betCreator's bet.
  const mine = await bet(me);
  await placePick(db, { userId: coBettor, outcomeId: mine.markets[0].outcomes[0].id });
  const theirs = await bet(betCreator);
  await placePick(db, { userId: me, outcomeId: theirs.markets[0].outcomes[1].id });

  // Stranger makes a public bet with someone else I don't know.
  const s = await bet(stranger);
  await placePick(db, { userId: outsiderFriend, outcomeId: s.markets[0].outcomes[0].id });
});
afterAll(() => db.$disconnect());

describe("knownPeople", () => {
  it("group mates and people I share a bet with, never strangers or me", async () => {
    const k = await knownPeople(db, me);
    expect(new Set(k.userIds)).toEqual(new Set([groupMate, coBettor, betCreator]));
    expect(k.groupIds).toEqual([myGroup]);
  });
});

describe("feed scope", () => {
  it("my own events show", async () => {
    const f = await feed(me);
    expect(f.some((a) => a.userId === me && a.type === "JOINED")).toBe(true);
    expect(f.some((a) => a.userId === me && a.type === "BET_CREATED")).toBe(true);
  });

  it("a stranger's events are hidden, including their 'joined Famlay'", async () => {
    const f = await feed(me);
    expect(f.filter((a) => a.userId === stranger || a.userId === outsiderFriend)).toEqual([]);
  });

  it("friends' events show (co-bettors and bet creators), joined events only from known people", async () => {
    const f = await feed(me);
    expect(f.some((a) => a.userId === coBettor && a.type === "PICK")).toBe(true);
    expect(f.some((a) => a.userId === betCreator && a.type === "BET_CREATED")).toBe(true);
    const joined = f.filter((a) => a.type === "JOINED").map((a) => a.userId);
    expect(new Set(joined)).toEqual(new Set([me, groupMate, coBettor, betCreator]));
  });

  it("group events show to group members only, even if a friend made them", async () => {
    const f = await feed(me);
    expect(f.some((a) => a.groupId === myGroup && a.userId === groupMate && a.type === "GROUP_JOINED")).toBe(true);
    expect(f.filter((a) => a.groupId === otherGroup)).toEqual([]);
    const s = await feed(stranger);
    expect(s.some((a) => a.groupId === otherGroup && a.userId === coBettor)).toBe(true);
    expect(s.some((a) => a.groupId === myGroup)).toBe(false);
  });

  it("a brand-new user sees only themselves", async () => {
    const fresh = await mk();
    const f = await feed(fresh);
    expect(f.map((a) => a.userId)).toEqual([fresh]);
  });
});

describe("getFeedForViewer (home + /feed)", () => {
  it("hides strangers' events and other groups' events", async () => {
    const f = await getFeedForViewer(me, { db, take: 500 });
    expect(f.filter((a) => a.userId === stranger || a.userId === outsiderFriend)).toEqual([]);
    expect(f.filter((a) => a.groupId === otherGroup)).toEqual([]);
  });

  it("includes my own events and my group's events, with the activityInclude shape, newest first", async () => {
    const f = await getFeedForViewer(me, { db, take: 500 });
    expect(f.some((a) => a.userId === me && a.type === "BET_CREATED" && a.user?.id === me && a.bet?.slug)).toBe(true);
    expect(f.some((a) => a.groupId === myGroup && a.userId === groupMate && a.type === "GROUP_JOINED" && a.group?.id === myGroup)).toBe(true);
    const times = f.map((a) => a.createdAt.getTime());
    expect(times).toEqual([...times].sort((x, y) => y - x));
  });

  it("take limits rows and cursor continues after the last row", async () => {
    const all = await getFeedForViewer(me, { db, take: 500 });
    const first = await getFeedForViewer(me, { db, take: 2 });
    expect(first.map((a) => a.id)).toEqual(all.slice(0, 2).map((a) => a.id));
    const next = await getFeedForViewer(me, { db, take: 2, cursor: first[1].id });
    expect(next.map((a) => a.id)).toEqual(all.slice(2, 4).map((a) => a.id));
  });
});

describe("amount redaction (§4.6: only people on the bet's sides)", () => {
  it("strips stored amounts from rows about bets the viewer isn't on, keeps them for pickers", async () => {
    const b = await bet(groupMate, myGroup);
    const row = { text: `settled “A vs B” · $12.50 changed hands`, bet: { slug: b.slug, creatorId: groupMate } };
    // me: same group, not on the bet -> no amount. groupMate: created "A vs B" but is neither side and
    // has no pick (organizer / referee) -> no amount either (P1 3f37507).
    expect((await redactActivity(db, me, [row]))[0].text).toBe("settled “A vs B”");
    expect((await redactActivity(db, groupMate, [row]))[0].text).toBe("settled “A vs B”");
    expect((await redactActivity(db, null, [row]))[0].text).not.toContain("$");
    // Picking on it puts me (and the creator, once they pick) on the bet.
    await placePick(db, { userId: me, outcomeId: b.markets[0].outcomes[0].id });
    expect((await redactActivity(db, me, [row]))[0].text).toContain("$12.50");
    await placePick(db, { userId: groupMate, outcomeId: b.markets[0].outcomes[1].id });
    expect((await redactActivity(db, groupMate, [row]))[0].text).toContain("$12.50");
  });

  it("keeps amounts for a creator who is a named side of the bet without a pick", async () => {
    const mate = await db.user.findUniqueOrThrow({ where: { id: groupMate }, select: { username: true } });
    const b = await createBet(db, {
      creatorId: groupMate,
      title: "Me vs B",
      input: { ...input, participants: [mate.username.toUpperCase(), "B"] },
      markets: [buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: mate.username, prob: 0.5 }, { key: "b", label: "B", prob: 0.5 }], 0)],
      why: [],
      stakeType: "POINTS",
      stakeAmount: 10,
      groupId: myGroup,
    });
    const row = { text: `settled “Me vs B” · $3.00 changed hands`, bet: { slug: b.slug, creatorId: groupMate } };
    expect((await redactActivity(db, groupMate, [row]))[0].text).toContain("$3.00");
    expect((await redactActivity(db, me, [row]))[0].text).toBe("settled “Me vs B”");
  });
});
