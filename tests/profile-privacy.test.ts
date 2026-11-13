import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBet, placePick, settleBet } from "@/lib/bets";
import { profileView } from "@/lib/profile-data";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { computeWrapped, type WrappedPick } from "@/lib/wrapped";
import { userSlides } from "@/lib/wrapped-slides";

/** P1: settled amounts on /u/[username] (and Wrapped) are for the profile owner only. */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const input: AnyInput = { template: "ANY", prompt: "privacy test", participants: ["A", "B"], category: "sports" };
let n = 0;
const mk = async () => {
  const name = `pp${Date.now().toString(36)}${n++}`;
  return (await db.user.create({ data: { username: name, usernameKey: name.toLowerCase(), emoji: "x", email: `${name}@pp.test` } })).id;
};

let owner: string, other: string, ownerName: string;
beforeAll(async () => {
  owner = await mk();
  other = await mk();
  ownerName = (await db.user.findUniqueOrThrow({ where: { id: owner } })).username;
  const bet = await createBet(db, {
    creatorId: other,
    title: "A vs B",
    input,
    markets: [buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "A", prob: 0.5 }, { key: "b", label: "B", prob: 0.5 }], 0)],
    why: [],
    stakeType: "MONEY",
    stakeAmount: 10,
  });
  const [a, b] = bet.markets[0].outcomes;
  await placePick(db, { userId: owner, outcomeId: a.id });
  await placePick(db, { userId: other, outcomeId: b.id });
  await settleBet(db, { userId: other, betId: bet.id, results: { [bet.markets[0].id]: "b" } });
});
afterAll(() => db.$disconnect());

/** Any key named net / netByStake / netByBet with a non-null value, anywhere in the object. */
function amountKeys(x: unknown, path = ""): string[] {
  if (x == null || typeof x !== "object") return [];
  if (x instanceof Date) return [];
  if (x instanceof Map) return x.size ? [`${path}(Map)`] : [];
  return Object.entries(x).flatMap(([k, v]) => [...(/^net/i.test(k) && v != null ? [`${path}.${k}`] : []), ...amountKeys(v, `${path}.${k}`)]);
}

describe("profileView privacy", () => {
  it("logged-out viewer gets no amounts", async () => {
    const v = await profileView(db, ownerName, null);
    expect(v?.isOwner).toBe(false);
    expect(v?.netByStake).toBeNull();
    expect(v?.netByBet).toBeNull();
    expect(v && "net" in v.record).toBe(false);
    expect(amountKeys(v)).toEqual([]);
    // The record itself is still public.
    expect(v?.record).toMatchObject({ wins: 0, losses: 1 });
  });

  it("another signed-in user gets no amounts", async () => {
    const v = await profileView(db, ownerName, other);
    expect(v?.isOwner).toBe(false);
    expect(amountKeys(v)).toEqual([]);
    expect(JSON.stringify({ ...v, netByBet: null })).not.toMatch(/-10\b/);
  });

  it("the owner sees net by stake and per-bet net", async () => {
    const v = await profileView(db, ownerName, owner);
    expect(v?.isOwner).toBe(true);
    expect(v?.netByStake).toEqual({ MONEY: -10 });
    expect([...(v?.netByBet?.values() ?? [])]).toEqual([-10]);
  });

  it("unknown user is null", async () => {
    expect(await profileView(db, "nobody-here-xyz", owner)).toBeNull();
  });
});

describe("Wrapped slides privacy", () => {
  const pick = (o: Partial<WrappedPick>): WrappedPick => ({
    userId: "me",
    betId: "b1",
    slug: "s1",
    title: "Big one",
    category: "sports",
    result: "WIN",
    net: 25,
    stake: 10,
    odds: 250,
    stakeType: "MONEY",
    settledAt: new Date(2026, 10, 1),
    createdAt: new Date(2026, 10, 1),
    opponents: [],
    ...o,
  });
  const stats = computeWrapped([pick({}), pick({ betId: "b2", slug: "s2", result: "LOSS", net: -10 })]);
  const text = (show: boolean) => JSON.stringify(userSlides(stats, "Akhil", "All time", { showAmounts: show }));

  it("public slides (shared page, OG image) carry no amounts", () => {
    expect(text(false)).not.toMatch(/\$/);
    expect(userSlides(stats, "Akhil", "All time").find((s) => s.id === "outro")?.big).toBe("1-1");
  });

  it("owner slides keep the ledger", () => {
    expect(text(true)).toMatch(/\$25/);
  });
});
