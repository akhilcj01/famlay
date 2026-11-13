import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBet, placePick } from "@/lib/bets";
import { feedScope, knownPeople } from "@/lib/feed";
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
const feed = async (viewer: string) =>
  db.activity.findMany({ where: await feedScope(db, viewer), select: { userId: true, type: true, groupId: true, text: true } });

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

  it("a stranger's events are hidden, including their 'joined Callit'", async () => {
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
