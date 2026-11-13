import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { betAmounts, betCardData, loadBetPage } from "@/lib/bet-share-data";
import { createBet, placePick, settleBet } from "@/lib/bets";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { formatStake } from "@/lib/stakes";
import { groupStory, userStory } from "@/lib/wrapped-data";

/**
 * Share-surface privacy: Wrapped (user + group, page and OG), the public bet page loader and the
 * bet OG card never carry a stake or settled amount, for a money stake and a meals stake.
 */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const input: AnyInput = { template: "ANY", prompt: "share privacy test", participants: ["Lefty", "Righty"], category: "sports" };
const tag = `sp${Date.now().toString(36)}`;
let n = 0;
const mkUser = async () => {
  const name = `${tag}${n++}`;
  return db.user.create({ data: { username: name, usernameKey: name.toLowerCase(), emoji: "x", email: `${name}@sp.test` } });
};

/** Keys that hold an amount (stake, stakeAmount, net*, amount, payout); stakeType is a label and fine. */
const AMOUNT_KEY = /^(stake|stakeAmount|net.*|amount|payout|toWin|risk|win|lose)$/i;
function amountKeys(x: unknown, path = ""): string[] {
  if (x == null || typeof x !== "object" || x instanceof Date) return [];
  if (x instanceof Map) return [`${path}(Map)`];
  return Object.entries(x).flatMap(([k, v]) => [...(AMOUNT_KEY.test(k) ? [`${path}.${k}`] : []), ...amountKeys(v, `${path}.${k}`)]);
}
/** Currency / amount strings any formatStake output would contain ("$7.50", "+3 meals", "25¢", "100 pts"). */
const AMOUNT_TEXT = /\$|¢|\d\s*(meals?|pts)\b/i;

let winner: { id: string; username: string };
let groupId: string;
const slugs: Record<"MONEY" | "MEALS", string> = { MONEY: "", MEALS: "" };
const betIds: Record<"MONEY" | "MEALS", string> = { MONEY: "", MEALS: "" };

beforeAll(async () => {
  const a = await mkUser();
  const b = await mkUser();
  winner = a;
  const g = await db.group.create({ data: { name: "Share crew", inviteCode: `${tag}inv`, members: { create: [{ userId: a.id }, { userId: b.id }] } } });
  groupId = g.id;
  for (const [stakeType, stakeAmount] of [
    ["MONEY", 7.5],
    ["MEALS", 4],
  ] as const) {
    const bet = await createBet(db, {
      creatorId: b.id,
      title: "Lefty vs Righty",
      input,
      groupId,
      markets: [buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "Lefty", prob: 0.3 }, { key: "b", label: "Righty", prob: 0.7 }], 0)],
      why: [],
      stakeType,
      stakeAmount,
    });
    const [oa, ob] = bet.markets[0].outcomes;
    await placePick(db, { userId: a.id, outcomeId: oa.id });
    await placePick(db, { userId: b.id, outcomeId: ob.id });
    await settleBet(db, { userId: b.id, betId: bet.id, results: { [bet.markets[0].id]: "a" } });
    slugs[stakeType] = bet.slug;
    betIds[stakeType] = bet.id;
  }
});
afterAll(() => db.$disconnect());

describe("fixture sanity", () => {
  it("the winner really has money and meals amounts to leak", async () => {
    const picks = await db.pick.findMany({ where: { userId: winner.id }, select: { net: true, bet: { select: { stakeType: true } } } });
    const shown = picks.map((p) => formatStake(p.net, p.bet.stakeType, true)).join(" ");
    expect(shown).toMatch(/\$/);
    expect(shown).toMatch(AMOUNT_TEXT);
    expect(shown).toMatch(/\d meals?/);
    expect(await db.transfer.count({ where: { betId: betIds.MONEY } })).toBeGreaterThan(0);
  });
});

describe("Wrapped share surfaces (/wrapped, /wrapped/u, /wrapped/g, /api/og/wrapped)", () => {
  it("user story: slides and OG text inputs carry no amounts", async () => {
    const story = await userStory(winner.username, "all", db);
    expect(story).not.toBeNull();
    const ids = story!.slides.map((s) => s.id);
    expect(ids).toEqual(expect.arrayContaining(["record", "biggest", "outro"]));
    const text = JSON.stringify(story);
    expect(text).not.toMatch(AMOUNT_TEXT);
    expect(amountKeys(story)).toEqual([]);
    expect(story!.slides.find((s) => s.id === "outro")?.big).toBe("2-0");
  });

  it("group story: slides and OG text inputs carry no amounts", async () => {
    const story = await groupStory(groupId, "all", db);
    expect(story).not.toBeNull();
    expect(story!.slides.map((s) => s.id)).toContain("upset");
    expect(JSON.stringify(story)).not.toMatch(AMOUNT_TEXT);
    expect(amountKeys(story)).toEqual([]);
  });
});

describe("bet share surfaces (/b/[slug] for outsiders, /b/[slug]/og)", () => {
  for (const t of ["MONEY", "MEALS"] as const) {
    it(`${t}: the page loader reads no amount column`, async () => {
      const bet = await loadBetPage(db, slugs[t]);
      expect(bet).not.toBeNull();
      expect(bet!.stakeType).toBe(t); // the type label is fine
      expect(bet!.transfers.length).toBeGreaterThan(0); // still knows a debt exists (reopen guard)
      expect(amountKeys(bet)).toEqual([]);
      expect(JSON.stringify(bet)).not.toMatch(AMOUNT_TEXT);
    });

    it(`${t}: the OG card inputs carry no amounts`, async () => {
      const card = await betCardData(db, slugs[t]);
      expect(card?.title).toBe("Lefty vs Righty");
      expect(amountKeys(card)).toEqual([]);
      expect(JSON.stringify(card)).not.toMatch(AMOUNT_TEXT);
    });
  }

  it("insiders still get amounts through betAmounts", async () => {
    const a = await betAmounts(db, betIds.MONEY);
    expect(a.stakeAmount).toBe(7.5);
    expect([...a.pickNet.values()].some((v) => v > 0)).toBe(true);
    expect([...a.transferAmount.values()].every((v) => v > 0)).toBe(true);
  });

  it("bad slug is null without a query", async () => {
    expect(await betCardData(db, "../nope")).toBeNull();
  });
});
