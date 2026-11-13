import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBet, settleBet } from "@/lib/bets";
import {
  HOLD_TTL_MS,
  commitHold,
  createHold,
  ensureShareToken,
  hashNonce,
  holdStateFor,
  invitePick,
  newHoldNonce,
  recordInviteSignup,
  resolveInviter,
  rotateShareToken,
  tokenMatches,
} from "@/lib/invite";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";

/** R13 invite holds against the throwaway SQLite DB (tests/global-setup.ts). */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
let creator: string, friend: string, visitor: string, stranger: string;
const input: AnyInput = { template: "ANY", prompt: "invite test", participants: ["TJ", "Akhil"], category: "sports" };
const H = 3600_000;

async function freshBet(status: "OPEN" | "SETTLED" = "OPEN") {
  const bet = await createBet(db, {
    creatorId: creator,
    title: "TJ vs Akhil · 15 free throws each",
    input,
    markets: [buildMarket("ml", "moneyline", "Winner", [{ key: "tj", label: "TJ", prob: 0.5 }, { key: "akhil", label: "Akhil", prob: 0.5 }], 0)],
    why: [],
    stakeType: "POINTS",
    stakeAmount: 100,
  });
  const token = await ensureShareToken(db, bet.id);
  const [tj, akhil] = await db.outcome.findMany({ where: { market: { betId: bet.id } }, orderBy: { sort: "asc" } });
  if (status === "SETTLED") await settleBet(db, { userId: creator, betId: bet.id, results: { [tj.marketId]: "tj" } });
  return { bet, token, tj, akhil };
}
const browser = () => hashNonce(newHoldNonce());

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: n, usernameKey: n.toLowerCase(), emoji: "x", email: `${n}@inv.test` } });
  [creator, friend, visitor, stranger] = (await Promise.all([u("InvTJ"), u("InvAJ"), u("InvNew"), u("InvStranger")])).map((x) => x.id);
});
afterAll(() => db.$disconnect());

describe("share token", () => {
  it("is minted once, unguessable, and compared strictly", async () => {
    const { bet, token } = await freshBet();
    expect(token).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(await ensureShareToken(db, bet.id)).toBe(token);
    expect(tokenMatches(token, token)).toBe(true);
    expect(tokenMatches(token, token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"))).toBe(false);
    expect(tokenMatches(token, undefined)).toBe(false);
    expect(tokenMatches(null, token)).toBe(false);
  });
});

describe("hold lifecycle", () => {
  it("creates a 24h hold, preselects it on return, and commits at sign-up", async () => {
    const { bet, token, akhil } = await freshBet();
    const nonce = browser();
    const now = new Date("2026-11-13T23:00:00Z");
    const r = await createHold(db, { slug: bet.slug, token, outcomeId: akhil.id, nonceHash: nonce, inviterId: creator, now });
    expect(r.state).toBe("held");
    if (r.state !== "held") return;
    expect(r.hold.expiresAt.getTime() - now.getTime()).toBe(HOLD_TTL_MS);
    expect(await db.pick.count({ where: { betId: bet.id } })).toBe(0); // nothing placed yet

    // Return 5h later in the same browser: the side is preselected.
    const back = await holdStateFor(db, { betId: bet.id, shareToken: token, nonceHash: nonce, now: new Date(now.getTime() + 5 * H) });
    expect(back).toMatchObject({ state: "held", hold: { outcomeId: akhil.id } });
    // Another browser on the same link sees a clean slate.
    expect((await holdStateFor(db, { betId: bet.id, shareToken: token, nonceHash: browser(), now })).state).toBe("pick");

    const c = await commitHold(db, { holdId: r.hold.id, nonceHash: nonce, userId: visitor, now: new Date(now.getTime() + 6 * H) });
    expect(c).toMatchObject({ result: "locked", slug: bet.slug, side: "Akhil" });
    const pick = await db.pick.findFirstOrThrow({ where: { betId: bet.id, userId: visitor } });
    expect(pick.outcomeId).toBe(akhil.id);
    // Consumed: a replay places nothing more.
    expect((await commitHold(db, { holdId: r.hold.id, nonceHash: nonce, userId: visitor })).result).toBe("invalid");
    expect(await db.pick.count({ where: { betId: bet.id } })).toBe(1);
  });

  it("re-picking replaces the hold; only the holding browser can redeem it", async () => {
    const { bet, token, tj, akhil } = await freshBet();
    const nonce = browser();
    const first = await createHold(db, { slug: bet.slug, token, outcomeId: tj.id, nonceHash: nonce });
    const second = await createHold(db, { slug: bet.slug, token, outcomeId: akhil.id, nonceHash: nonce });
    if (first.state !== "held" || second.state !== "held") throw new Error("expected holds");
    expect((await holdStateFor(db, { betId: bet.id, shareToken: token, nonceHash: nonce })).state === "held").toBe(true);
    expect(await db.pendingPick.count({ where: { betId: bet.id, consumedAt: null } })).toBe(1);
    expect((await commitHold(db, { holdId: first.hold.id, nonceHash: nonce, userId: visitor })).result).toBe("invalid");
    expect((await commitHold(db, { holdId: second.hold.id, nonceHash: browser(), userId: visitor })).result).toBe("invalid");
    expect(await db.pick.count({ where: { betId: bet.id } })).toBe(0);
  });

  it("expired: shows 'expired', signing up after expiry places nothing, re-pick makes a new 24h hold", async () => {
    const { bet, token, tj } = await freshBet();
    const nonce = browser();
    const t0 = new Date("2026-11-13T12:00:00Z");
    const r = await createHold(db, { slug: bet.slug, token, outcomeId: tj.id, nonceHash: nonce, now: t0 });
    if (r.state !== "held") throw new Error("expected hold");
    const late = new Date(t0.getTime() + HOLD_TTL_MS + 60_000);
    expect((await holdStateFor(db, { betId: bet.id, shareToken: token, nonceHash: nonce, now: late })).state).toBe("expired");
    expect((await commitHold(db, { holdId: r.hold.id, nonceHash: nonce, userId: visitor, now: late })).result).toBe("expired");
    expect(await db.pick.count({ where: { betId: bet.id } })).toBe(0);
    // Still shows expired (not a fresh slate) after the failed redeem.
    expect((await holdStateFor(db, { betId: bet.id, shareToken: token, nonceHash: nonce, now: late })).state).toBe("expired");

    const again = await createHold(db, { slug: bet.slug, token, outcomeId: tj.id, nonceHash: nonce, now: late });
    expect(again.state).toBe("held");
    if (again.state === "held") expect(again.hold.expiresAt.getTime()).toBe(late.getTime() + HOLD_TTL_MS);
    expect((await holdStateFor(db, { betId: bet.id, shareToken: token, nonceHash: nonce, now: late })).state).toBe("held");
  });

  it("never places a pick if the bet locked during the hold", async () => {
    const { bet, token, tj } = await freshBet();
    const nonce = browser();
    const r = await createHold(db, { slug: bet.slug, token, outcomeId: tj.id, nonceHash: nonce });
    if (r.state !== "held") throw new Error("expected hold");
    await settleBet(db, { userId: creator, betId: bet.id, results: { [tj.marketId]: "tj" } });
    const c = await commitHold(db, { holdId: r.hold.id, nonceHash: nonce, userId: visitor });
    expect(c.result).toBe("closed");
    expect(await db.pick.count({ where: { betId: bet.id, userId: visitor } })).toBe(0);
    // The failed redeem still records who tried (invite context for cold start).
    expect((await db.pendingPick.findUniqueOrThrow({ where: { id: r.hold.id } })).userId).toBe(visitor);
  });

  it("refuses a hold on a locked bet, a wrong token, or another bet's outcome", async () => {
    const closed = await freshBet("SETTLED");
    expect((await createHold(db, { slug: closed.bet.slug, token: closed.token, outcomeId: closed.tj.id, nonceHash: browser() })).state).toBe("locked");
    const open = await freshBet();
    expect((await createHold(db, { slug: open.bet.slug, token: "x".repeat(24), outcomeId: open.tj.id, nonceHash: browser() })).state).toBe("invalid");
    expect((await createHold(db, { slug: "nope-nope", token: open.token, outcomeId: open.tj.id, nonceHash: browser() })).state).toBe("invalid");
    expect((await createHold(db, { slug: open.bet.slug, token: open.token, outcomeId: closed.tj.id, nonceHash: browser() })).state).toBe("invalid");
  });

  it("rotating the token clears outstanding holds and kills the old link", async () => {
    const { bet, token, tj } = await freshBet();
    const nonce = browser();
    const r = await createHold(db, { slug: bet.slug, token, outcomeId: tj.id, nonceHash: nonce });
    if (r.state !== "held") throw new Error("expected hold");
    await expect(rotateShareToken(db, { userId: friend, betId: bet.id })).rejects.toThrow("Only the creator");
    const next = await rotateShareToken(db, { userId: creator, betId: bet.id });
    expect(next).not.toBe(token);
    expect(await db.pendingPick.count({ where: { betId: bet.id, consumedAt: null } })).toBe(0);
    expect((await commitHold(db, { holdId: r.hold.id, nonceHash: nonce, userId: visitor })).result).toBe("invalid");
    expect((await holdStateFor(db, { betId: bet.id, shareToken: next, nonceHash: nonce })).state).toBe("pick");
    expect((await createHold(db, { slug: bet.slug, token, outcomeId: tj.id, nonceHash: nonce })).state).toBe("invalid");
    expect(await db.pick.count({ where: { betId: bet.id } })).toBe(0);
  });
});

describe("signed-in visitor", () => {
  it("locks in one tap on a valid token, once", async () => {
    const { bet, token, tj } = await freshBet();
    expect(await invitePick(db, { slug: bet.slug, token, outcomeId: tj.id, userId: friend })).toEqual({ result: "locked", side: "TJ" });
    expect(await db.pick.count({ where: { betId: bet.id, userId: friend } })).toBe(1);
    await expect(invitePick(db, { slug: bet.slug, token, outcomeId: tj.id, userId: friend })).rejects.toThrow("already locked");
    expect((await invitePick(db, { slug: bet.slug, token: "y".repeat(24), outcomeId: tj.id, userId: visitor })).result).toBe("invalid");
  });

  it("gets 'closed' on a settled bet and places nothing", async () => {
    const { bet, token, tj } = await freshBet("SETTLED");
    expect((await invitePick(db, { slug: bet.slug, token, outcomeId: tj.id, userId: visitor })).result).toBe("closed");
    expect(await db.pick.count({ where: { betId: bet.id, userId: visitor } })).toBe(0);
  });
});

describe("inviter and notifications", () => {
  it("credits ?i= only to someone on the bet", async () => {
    const { bet, token, tj } = await freshBet();
    expect((await resolveInviter(db, bet, "invtj"))?.id).toBe(creator);
    expect(await resolveInviter(db, bet, "InvStranger")).toBeNull();
    await invitePick(db, { slug: bet.slug, token, outcomeId: tj.id, userId: friend });
    expect((await resolveInviter(db, bet, "InvAJ"))?.id).toBe(friend);
  });

  it("other_side_taken goes to the opposing side only (no same-side push), once", async () => {
    const { bet, token, tj, akhil } = await freshBet();
    await invitePick(db, { slug: bet.slug, token, outcomeId: tj.id, userId: friend }); // first counterparty: creator pinged
    const nonce = browser();
    const h = await createHold(db, { slug: bet.slug, token, outcomeId: akhil.id, nonceHash: nonce, inviterId: friend });
    if (h.state !== "held") throw new Error("expected hold");
    await commitHold(db, { holdId: h.hold.id, nonceHash: nonce, userId: visitor });
    await invitePick(db, { slug: bet.slug, token, outcomeId: akhil.id, userId: stranger }); // same side as visitor
    const rows = await db.notification.findMany({ where: { dedupeKey: { contains: tj.marketId } } });
    const keys = rows.map((r) => `${r.type}:${r.userId}`).sort();
    expect(keys).toEqual(
      [
        `other_side_taken:${creator}`, // friend was the first counterparty on the creator's bet
        `other_side_taken:${friend}`, // visitor took the other side of friend
        `other_side_taken:${friend}`, // stranger also took the other side of friend
      ].sort(),
    );
    // visitor got nothing for stranger joining their side
    expect(rows.some((r) => r.userId === visitor)).toBe(false);
    expect(rows.every((r) => ["invited_to_bet", "friend_joined", "other_side_taken"].includes(r.type))).toBe(true);
  });

  it("friend_joined goes to the recorded inviter once", async () => {
    const { bet, token, tj } = await freshBet();
    const nu = await db.user.create({ data: { username: "InvJoiner", usernameKey: "invjoiner", emoji: "x", email: "joiner@inv.test" } });
    const nonce = browser();
    const h = await createHold(db, { slug: bet.slug, token, outcomeId: tj.id, nonceHash: nonce, inviterId: creator });
    if (h.state !== "held") throw new Error("expected hold");
    expect(await recordInviteSignup(db, { userId: nu.id, slug: bet.slug, token, holdId: h.hold.id })).toBe(1);
    expect(await recordInviteSignup(db, { userId: nu.id, slug: bet.slug, token, holdId: h.hold.id })).toBe(0);
    expect(await recordInviteSignup(db, { userId: nu.id, slug: bet.slug, token: "z".repeat(24) })).toBe(0);
    const n = await db.notification.findMany({ where: { type: "friend_joined", dedupeKey: { contains: nu.id } } });
    expect(n.map((x) => x.userId)).toEqual([creator]);
  });
});
