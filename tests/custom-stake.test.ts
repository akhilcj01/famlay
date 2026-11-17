import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { betAmounts, betCardData, loadBetPage } from "@/lib/bet-share-data";
import { BetError, createBet, markPaid, placePick, settleBet, switchStakeToPoints, unmarkPaid } from "@/lib/bets";
import { prisma as appDb } from "@/lib/db";
import { getFeedForViewer } from "@/lib/feed";
import { loadHomeLedgers } from "@/lib/home-ledgers";
import { hideAmounts } from "@/lib/ledger-view";
import { betSideNames, canSeeAmounts, slipView, stakeSummary, stakeTypeLabel } from "@/lib/market-view";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { settleMarket } from "@/lib/settle";
import { STAKES, STAKE_TYPES, cleanStakeLabel, formatStake, isCountStake, isIouStake, stakeLabelFor, stakeTerms } from "@/lib/stakes";
import { groupLeaderboard, rivalry } from "@/lib/stats";
import { createBetSchema } from "@/lib/validation";
import { voiceBetToCreatePayload } from "@/lib/voice/bet";
import { parseVoiceBet } from "@/lib/voice/fallback";
import { zVoiceBetParse } from "@/lib/voice/types";

/**
 * "Playing for: something else". A CUSTOM stake carries free text (Bet.stakeLabel), is always 1 each
 * way whatever the odds, settles to one IOU per loser-winner pair, and its text is stake information:
 * visible only where amounts are (lib/market-view.ts canSeeAmounts).
 */
const viewer = vi.hoisted(() => ({ current: null as null | { id: string; username: string; email: null; isDemo: boolean; createdAt: Date } }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => viewer.current }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));

const { createVoiceBetAction } = await import("@/app/new/voice-actions");

const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `cs${Date.now().toString(36)}`;
/** Distinctive on purpose: the privacy checks grep for it. */
const LABEL = "Loser repaints the zebra shed";
const CTX = { me: "Akhil", friends: ["AJ", "Rishi", "TJ"] };

type U = { id: string; username: string };
let A: U, B: U, C: U, BY: U, MEMBER: U;
let groupId: string;

const mkUser = async (suffix: string): Promise<U> => {
  const name = `${tag}${suffix}`;
  const u = await db.user.create({ data: { username: name, usernameKey: name.toLowerCase(), emoji: "x", email: `${name}@cs.test` } });
  return { id: u.id, username: u.username };
};
const input: AnyInput = { template: "ANY", prompt: "custom stake test", participants: ["Lefty", "Righty"], category: "other" };
/** Lopsided on purpose: Lefty 20%, Righty 80% (+400 / -400). */
const lopsided = (key = "ml", label = "Winner") => buildMarket(key, "moneyline", label, [{ key: "a", label: "Lefty", prob: 0.2 }, { key: "b", label: "Righty", prob: 0.8 }], 0);
const mk = (creatorId: string, extra: Partial<Parameters<typeof createBet>[1]> = {}) =>
  createBet(db, { creatorId, title: "Shed bet", input, markets: [lopsided()], why: [], stakeType: "CUSTOM", stakeAmount: 1, stakeLabel: LABEL, ...extra });
const payload = (extra: Record<string, unknown>) => ({
  title: "Shed bet",
  input,
  markets: [lopsided()],
  why: [],
  source: "math",
  vig: 0,
  groupId: null,
  ...extra,
});
const json = (x: unknown) => JSON.stringify(x, (_k, v) => (v instanceof Map ? [...v.entries()] : v));

beforeAll(async () => {
  [A, B, C, BY, MEMBER] = await Promise.all([mkUser("a"), mkUser("b"), mkUser("c"), mkUser("by"), mkUser("mem")]);
  const g = await db.group.create({ data: { name: `${tag} crew`, inviteCode: `${tag}inv`, members: { create: [{ userId: A.id }, { userId: B.id }, { userId: MEMBER.id }] } } });
  groupId = g.id;
});
afterEach(() => {
  viewer.current = null;
});
afterAll(() => db.$disconnect());

describe("custom stake: the type", () => {
  it("is the fifth choice, an IOU counted in whole units, with bragging rights still first", () => {
    expect(STAKE_TYPES).toEqual(["POINTS", "MONEY", "MEALS", "CENTS", "CUSTOM"]);
    expect(STAKES.CUSTOM.label).toBe("Something else");
    expect(isIouStake("CUSTOM")).toBe(true);
    expect(isCountStake("CUSTOM")).toBe(true);
  });

  it("is exactly 1 each way at any odds and any stored amount", () => {
    for (const odds of [-900, -400, -110, 0, 100, 150, 400, 2500]) {
      for (const amount of [1, 4, 100]) {
        expect(stakeTerms(amount, odds, "CUSTOM")).toEqual({ risk: 1, win: 1, whole: true, suggestPoints: false });
      }
    }
    // Meals at the same price still scale: this is what a custom stake must not do.
    expect(stakeTerms(1, -400, "MEALS")).toMatchObject({ risk: 4, win: 1 });
  });

  it("formats totals as a count of favors, never as the text", () => {
    expect(formatStake(1, "CUSTOM")).toBe("1 favor");
    expect(formatStake(2, "CUSTOM", true)).toBe("+2 favors");
    expect(formatStake(-1, "CUSTOM", true)).toBe("−1 favor");
  });
});

describe("custom stake: the label", () => {
  it("is cleaned to one line and must be 2 to 60 characters", () => {
    expect(cleanStakeLabel("  Loser   washes\n the\tcar  ")).toBe("Loser washes the car");
    expect(cleanStakeLabel("a\u0000b\u0007c​")).toBe("a b c");
    expect(cleanStakeLabel("")).toBeNull();
    expect(cleanStakeLabel("   ")).toBeNull();
    expect(cleanStakeLabel("x")).toBeNull();
    expect(cleanStakeLabel("x".repeat(60))).toBe("x".repeat(60));
    expect(cleanStakeLabel("x".repeat(61))).toBeNull();
    expect(cleanStakeLabel(42)).toBeNull();
    expect(cleanStakeLabel(null)).toBeNull();
  });

  it("belongs to CUSTOM only", () => {
    expect(stakeLabelFor("CUSTOM", " a beer ")).toBe("a beer");
    for (const t of ["POINTS", "MONEY", "MEALS", "CENTS"]) expect(stakeLabelFor(t, "a beer")).toBeNull();
  });

  it("createBetSchema rejects an empty, short or too long label on a custom stake", () => {
    for (const stakeLabel of [undefined, null, "", "   ", "x", "x".repeat(61), "\n\n"]) {
      const r = createBetSchema.safeParse(payload({ stakeType: "CUSTOM", stakeAmount: 1, stakeLabel }));
      expect(r.success, JSON.stringify(stakeLabel)).toBe(false);
      if (!r.success) expect(r.error.issues[0].path).toEqual(["stakeLabel"]);
    }
  });

  it("createBetSchema cleans the label and pins the amount to 1", () => {
    const d = createBetSchema.parse(payload({ stakeType: "CUSTOM", stakeAmount: 25, stakeLabel: "  20\npushups " }));
    expect([d.stakeType, d.stakeAmount, d.stakeLabel]).toEqual(["CUSTOM", 1, "20 pushups"]);
  });

  it("createBetSchema ignores a label on any other stake", () => {
    for (const stakeType of ["POINTS", "MONEY", "MEALS", "CENTS"]) {
      const d = createBetSchema.parse(payload({ stakeType, stakeAmount: 10, stakeLabel: LABEL }));
      expect(d.stakeLabel, stakeType).toBeNull();
      expect(d.stakeAmount).toBe(10);
    }
    // Defaults are untouched: no stake fields means bragging rights.
    const d = createBetSchema.parse(payload({}));
    expect([d.stakeType, d.stakeAmount, d.stakeLabel]).toEqual(["POINTS", 100, null]);
  });
});

describe("custom stake: createBet", () => {
  it("stores the cleaned label and an amount of 1", async () => {
    const bet = await mk(A.id, { stakeAmount: 7, stakeLabel: `  ${LABEL}\n` });
    expect([bet.stakeType, bet.stakeAmount, bet.stakeLabel]).toEqual(["CUSTOM", 1, LABEL]);
  });

  it("refuses a custom stake without a usable label", async () => {
    for (const stakeLabel of [undefined, null, "", "x", "x".repeat(61)]) {
      await expect(mk(A.id, { stakeLabel })).rejects.toBeInstanceOf(BetError);
    }
  });

  it("drops a label passed with a non-custom stake", async () => {
    const bet = await mk(A.id, { stakeType: "MONEY", stakeAmount: 10, stakeLabel: LABEL });
    expect([bet.stakeType, bet.stakeAmount, bet.stakeLabel]).toEqual(["MONEY", 10, null]);
  });

  it("never writes the label into feed text", async () => {
    const bet = await mk(A.id);
    const rows = await db.activity.findMany({ where: { betId: bet.id } });
    expect(rows.length).toBeGreaterThan(0);
    expect(json(rows)).not.toContain(LABEL);
  });

  it("switching the stake to points clears the label", async () => {
    const bet = await mk(A.id);
    await switchStakeToPoints(db, { betId: bet.id, userId: A.id });
    const after = await db.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect([after.stakeType, after.stakeLabel]).toEqual(["POINTS", null]);
  });
});

describe("custom stake: createVoiceBetAction", () => {
  const signIn = (u: U) => {
    viewer.current = { id: u.id, username: u.username, email: null, isDemo: false, createdAt: new Date() };
  };

  it("posts stakeType CUSTOM with the typed label", async () => {
    signIn(A);
    const text = "Me vs TJ, game to 11";
    const r = await createVoiceBetAction({ parse: parseVoiceBet(text, CTX), text, stakeType: "CUSTOM", stakeAmount: 9, stakeLabel: ` ${LABEL} ` });
    expect(r.error).toBeUndefined();
    const bet = await db.bet.findUniqueOrThrow({ where: { slug: r.slug! } });
    expect([bet.stakeType, bet.stakeAmount, bet.stakeLabel, bet.creatorId]).toEqual(["CUSTOM", 1, LABEL, A.id]);
  });

  it("uses the stake the parse heard when the screen sends none", async () => {
    signIn(A);
    const text = "Me vs TJ, game to 11, loser washes my car";
    const parse = parseVoiceBet(text, CTX);
    expect(parse.stake).toEqual({ type: "CUSTOM", label: "Loser washes my car" });
    const r = await createVoiceBetAction({ parse, text });
    expect(r.error).toBeUndefined();
    const bet = await db.bet.findUniqueOrThrow({ where: { slug: r.slug! } });
    expect([bet.stakeType, bet.stakeAmount, bet.stakeLabel]).toEqual(["CUSTOM", 1, "Loser washes my car"]);
  });

  it("refuses a custom stake with no label, an empty one or one over 60 characters", async () => {
    signIn(A);
    const parse = parseVoiceBet("Me vs TJ, game to 11", CTX);
    for (const stakeLabel of [undefined, "", " ", "x", "x".repeat(61)]) {
      const r = await createVoiceBetAction({ parse, stakeType: "CUSTOM", stakeLabel });
      expect(r.slug, JSON.stringify(stakeLabel)).toBeUndefined();
      expect(r.error).toMatch(/playing for/i);
    }
  });

  it("ignores a label sent with another stake type", async () => {
    signIn(A);
    const r = await createVoiceBetAction({ parse: parseVoiceBet("Me vs TJ, game to 11", CTX), stakeType: "MEALS", stakeAmount: 2, stakeLabel: LABEL });
    const bet = await db.bet.findUniqueOrThrow({ where: { slug: r.slug! } });
    expect([bet.stakeType, bet.stakeAmount, bet.stakeLabel]).toEqual(["MEALS", 2, null]);
  });
});

describe("custom stake: the voice parse", () => {
  const stake = (t: string) => parseVoiceBet(t, CTX).stake;

  it("returns anything that is not points, meals, cents or money as CUSTOM with what was said", () => {
    expect(stake("Me vs TJ, game to 11, loser washes my car")).toEqual({ type: "CUSTOM", label: "Loser washes my car" });
    expect(stake("Me vs TJ in ping pong, winner picks the movie")).toEqual({ type: "CUSTOM", label: "Winner picks the movie" });
    expect(stake("AJ vs Rishi at chess. Loser has to post about it")).toEqual({ type: "CUSTOM", label: "Loser has to post about it" });
    expect(stake("Me vs TJ, game to 11, whoever loses does 20 pushups")).toEqual({ type: "CUSTOM", label: "Whoever loses does 20 pushups" });
  });

  it("keeps every stake the parser already read", () => {
    expect(stake("Me vs TJ, game to 11, loser buys dinner")).toEqual({ type: "MEALS", amount: 1 });
    expect(stake("Me vs TJ, game to 11, for 25 cents")).toEqual({ type: "CENTS", amount: 25 });
    expect(stake("Me vs TJ, game to 11, 5 bucks")).toEqual({ type: "CENTS", amount: 500 });
    expect(stake("Me vs TJ, game to 11, bragging rights")).toEqual({ type: "BRAGGING" });
    expect(stake("Me vs TJ, game to 11")).toBeNull();
  });

  it("the parse contract accepts a CUSTOM stake with a label", () => {
    const parse = parseVoiceBet("Me vs TJ, game to 11, loser washes my car", CTX);
    expect(zVoiceBetParse.safeParse(parse).success).toBe(true);
    const built = voiceBetToCreatePayload(parse, {});
    expect(built.ok && [built.payload.stakeType, built.payload.stakeAmount, built.payload.stakeLabel]).toEqual(["CUSTOM", 1, "Loser washes my car"]);
    // The typed text wins over what was heard; another stake type drops the label.
    const typed = voiceBetToCreatePayload(parse, { stakeLabel: "A beer" });
    expect(typed.ok && typed.payload.stakeLabel).toBe("A beer");
    const points = voiceBetToCreatePayload(parse, { stakeType: "POINTS" });
    expect(points.ok && [points.payload.stakeType, points.payload.stakeLabel]).toEqual(["POINTS", undefined]);
  });
});

describe("custom stake: picks and settlement", () => {
  it("two picks at lopsided odds each risk exactly 1", async () => {
    const bet = await mk(A.id);
    const [dog, fav] = bet.markets[0].outcomes;
    expect(Math.abs(dog.odds)).toBeGreaterThanOrEqual(300);
    const pa = await placePick(db, { userId: A.id, outcomeId: dog.id });
    const pb = await placePick(db, { userId: B.id, outcomeId: fav.id });
    expect([pa.stake, pb.stake]).toEqual([1, 1]);
  });

  it("settles to exactly one IOU for the pair, amount 1, with the label retrievable by the two of them", async () => {
    const bet = await mk(A.id);
    const [dog, fav] = bet.markets[0].outcomes;
    await placePick(db, { userId: A.id, outcomeId: dog.id });
    await placePick(db, { userId: B.id, outcomeId: fav.id });
    // The long shot wins: at +400 a scaled stake would be 4. It must still be 1.
    await settleBet(db, { userId: A.id, betId: bet.id, results: { [bet.markets[0].id]: "a" } });
    const transfers = await db.transfer.findMany({ where: { betId: bet.id } });
    expect(transfers).toHaveLength(1);
    expect(transfers[0]).toMatchObject({ fromId: B.id, toId: A.id, amount: 1, stakeType: "CUSTOM", paidAt: null });
    const picks = await db.pick.findMany({ where: { betId: bet.id }, orderBy: { createdAt: "asc" } });
    expect(picks.map((p) => [p.userId, p.result, p.net])).toEqual([[A.id, "WIN", 1], [B.id, "LOSS", -1]]);

    const r = await rivalry(db, A.id, B.id);
    const mine = r.transfers.filter((t) => t.betId === bet.id);
    expect(mine).toHaveLength(1);
    expect(mine[0].bet.stakeLabel).toBe(LABEL);
    expect((await betAmounts(db, bet.id)).stakeLabel).toBe(LABEL);
    // Feed text counts favors; it never names the thing.
    const feed = await db.activity.findMany({ where: { betId: bet.id } });
    expect(feed.some((a) => a.text.includes("1 favor changed hands"))).toBe(true);
    expect(json(feed)).not.toContain(LABEL);
  });

  it("the favorite winning is also 1, not the odds ratio", async () => {
    const bet = await mk(A.id);
    const [dog, fav] = bet.markets[0].outcomes;
    await placePick(db, { userId: A.id, outcomeId: dog.id });
    await placePick(db, { userId: B.id, outcomeId: fav.id });
    await settleBet(db, { userId: A.id, betId: bet.id, results: { [bet.markets[0].id]: "b" } });
    const transfers = await db.transfer.findMany({ where: { betId: bet.id } });
    expect(transfers.map((t) => [t.fromId, t.toId, t.amount])).toEqual([[A.id, B.id, 1]]);
  });

  it("every loser owes every winner once: one IOU per pair", async () => {
    const bet = await mk(A.id);
    const [dog, fav] = bet.markets[0].outcomes;
    await placePick(db, { userId: A.id, outcomeId: dog.id });
    await placePick(db, { userId: B.id, outcomeId: fav.id });
    await placePick(db, { userId: C.id, outcomeId: fav.id });
    await settleBet(db, { userId: A.id, betId: bet.id, results: { [bet.markets[0].id]: "a" } });
    const transfers = await db.transfer.findMany({ where: { betId: bet.id } });
    expect(transfers.map((t) => `${t.fromId}>${t.toId}:${t.amount}`).sort()).toEqual([`${B.id}>${A.id}:1`, `${C.id}>${A.id}:1`].sort());
  });

  it("a pair that met on two lines of one bet still owes the thing once", async () => {
    const bet = await mk(A.id, { markets: [lopsided("m1", "Winner"), lopsided("m2", "First basket")] });
    for (const m of bet.markets) {
      await placePick(db, { userId: A.id, outcomeId: m.outcomes[0].id });
      await placePick(db, { userId: B.id, outcomeId: m.outcomes[1].id });
    }
    await settleBet(db, { userId: A.id, betId: bet.id, results: Object.fromEntries(bet.markets.map((m) => [m.id, "a"])) });
    const transfers = await db.transfer.findMany({ where: { betId: bet.id } });
    expect(transfers.map((t) => [t.fromId, t.toId, t.amount])).toEqual([[B.id, A.id, 1]]);
  });

  it("a split across two lines cancels out", async () => {
    const bet = await mk(A.id, { markets: [lopsided("m1", "Winner"), lopsided("m2", "First basket")] });
    for (const m of bet.markets) {
      await placePick(db, { userId: A.id, outcomeId: m.outcomes[0].id });
      await placePick(db, { userId: B.id, outcomeId: m.outcomes[1].id });
    }
    await settleBet(db, { userId: A.id, betId: bet.id, results: { [bet.markets[0].id]: "a", [bet.markets[1].id]: "b" } });
    expect(await db.transfer.count({ where: { betId: bet.id } })).toBe(0);
  });

  it("settleMarket's pairwise mode never pools or scales", () => {
    const pick = (id: string, key: string) => ({ pickId: id, userId: id, outcomeKey: key, stake: 1, odds: key === "a" ? 400 : -400, toWin: 1 });
    const s = settleMarket([pick("w1", "a"), pick("w2", "a"), pick("l1", "b"), pick("l2", "b"), pick("l3", "b")], "a", { whole: true, each: true });
    expect(s.transfers).toHaveLength(6);
    expect(s.transfers.every((t) => t.amount === 1)).toBe(true);
    expect(s.results.find((r) => r.pickId === "w1")!.net).toBe(3);
    expect(s.results.find((r) => r.pickId === "l1")!.net).toBe(-2);
    // Nobody on the other side: nothing is owed.
    expect(settleMarket([pick("w1", "a")], "a", { whole: true, each: true }).transfers).toEqual([]);
    expect(settleMarket([pick("w1", "a"), pick("l1", "b")], null, { whole: true, each: true }).transfers).toEqual([]);
  });

  it("mark paid and undo work like any other IOU", async () => {
    const bet = await mk(A.id);
    const [dog, fav] = bet.markets[0].outcomes;
    await placePick(db, { userId: A.id, outcomeId: dog.id });
    await placePick(db, { userId: B.id, outcomeId: fav.id });
    await settleBet(db, { userId: A.id, betId: bet.id, results: { [bet.markets[0].id]: "a" } });
    const t = await db.transfer.findFirstOrThrow({ where: { betId: bet.id } });

    await expect(markPaid(db, { userId: C.id, transferIds: [t.id] })).rejects.toBeInstanceOf(BetError);
    expect(await markPaid(db, { userId: B.id, transferIds: [t.id] })).toBe(1);
    const paid = await db.transfer.findUniqueOrThrow({ where: { id: t.id } });
    expect(paid.paidAt).not.toBeNull();
    expect(paid.paidById).toBe(B.id);
    const row = await db.activity.findFirstOrThrow({ where: { type: "PAID", userId: B.id, betId: bet.id } });
    expect(row.text).toBe(`paid ${A.username} 1 favor · settled up`);
    expect(row.text).not.toContain(LABEL);

    expect(await unmarkPaid(db, { userId: B.id, transferIds: [t.id] })).toBe(1);
    expect((await db.transfer.findUniqueOrThrow({ where: { id: t.id } })).paidAt).toBeNull();
  });
});

describe("custom stake: who sees the label", () => {
  let bet: Awaited<ReturnType<typeof mk>>;

  beforeAll(async () => {
    bet = await mk(A.id, { groupId });
    const [dog, fav] = bet.markets[0].outcomes;
    await placePick(db, { userId: A.id, outcomeId: dog.id });
    await placePick(db, { userId: B.id, outcomeId: fav.id });
    await settleBet(db, { userId: A.id, betId: bet.id, results: { [bet.markets[0].id]: "a" } });
  });

  const sees = (viewerId: string | null) =>
    canSeeAmounts({ viewerId, creatorId: A.id, pickerIds: [A.id, B.id], creatorName: A.username, sides: betSideNames(bet.input, ["Lefty", "Righty"]) });

  it("the people on the bet do; a bystander, a group member off the bet and a signed-out visitor do not", () => {
    expect([sees(A.id), sees(B.id)]).toEqual([true, true]);
    expect([sees(BY.id), sees(MEMBER.id), sees(null)]).toEqual([false, false, false]);
  });

  it("an organizer with no pick who is not a named side does not", async () => {
    const ref = await mk(MEMBER.id, { groupId });
    expect(canSeeAmounts({ viewerId: MEMBER.id, creatorId: MEMBER.id, pickerIds: [], creatorName: MEMBER.username, sides: betSideNames(ref.input, ["Lefty", "Righty"]) })).toBe(false);
  });

  it("the bet page loader never carries the label; only betAmounts (insiders) does", async () => {
    // `db` here has no client-wide omit, so this checks the loader's own omit.
    const page = await loadBetPage(db, bet.slug);
    expect(page).not.toBeNull();
    expect(page).not.toHaveProperty("stakeLabel");
    expect(json(page)).not.toContain(LABEL);
    expect(json(await betCardData(db, bet.slug))).not.toContain(LABEL);
    expect((await betAmounts(db, bet.id)).stakeLabel).toBe(LABEL);
  });

  it("the view models built without amounts have no label to print", () => {
    // What the page does for a bystander: amounts is null, so no label is passed anywhere.
    expect(stakeSummary("CUSTOM", 0, false, undefined, undefined)).toBe("Stakes private");
    // Even handed the label by mistake, a hidden summary stays hidden.
    expect(stakeSummary("CUSTOM", 0, false, undefined, LABEL)).toBe("Stakes private");
    const hidden = slipView("CUSTOM", null, 400, LABEL);
    expect(hidden).toEqual({ visible: false, stake: "Stakes private", note: "Amounts show once you're in the bet." });
    expect(json(hidden)).not.toContain(LABEL);
    expect(stakeTypeLabel("CUSTOM")).toBe("A favor");
  });

  it("insiders read the label on the chip and in both slip rows, with no units and no odds scaling", () => {
    expect(stakeSummary("CUSTOM", 1, true, undefined, LABEL)).toBe(LABEL);
    expect(stakeSummary("CUSTOM", 1, true, -400, LABEL)).toBe(LABEL);
    for (const odds of [-400, 400]) {
      expect(slipView("CUSTOM", 1, odds, LABEL)).toEqual({ visible: true, stake: LABEL, win: `You're owed: ${LABEL}`, lose: `You owe: ${LABEL}`, suggestPoints: false });
    }
  });

  it("the app's database client leaves the label out unless a query asks for it by name", async () => {
    const row = await appDb.bet.findUniqueOrThrow({ where: { id: bet.id } });
    expect(row).not.toHaveProperty("stakeLabel");
    const nested = await appDb.transfer.findFirstOrThrow({ where: { betId: bet.id }, include: { bet: true } });
    expect(nested.bet).not.toHaveProperty("stakeLabel");
    expect(json(await appDb.bet.findMany({ where: { groupId }, include: { markets: true, creator: true } }))).not.toContain(LABEL);
    const asked = await appDb.bet.findUniqueOrThrow({ where: { id: bet.id }, select: { stakeLabel: true } });
    expect(asked.stakeLabel).toBe(LABEL);
  });

  it("feeds, leaderboards and other people's ledgers never carry it", async () => {
    for (const u of [MEMBER, BY, A, B]) {
      const feed = await getFeedForViewer(u.id, { take: 60, db });
      expect(json(feed), `feed of ${u.username}`).not.toContain(LABEL);
    }
    // Outside the bet, the count of favors is hidden like any other amount.
    const memberFeed = await getFeedForViewer(MEMBER.id, { take: 60, db });
    expect(memberFeed.some((a) => a.betId === bet.id)).toBe(true);
    expect(memberFeed.filter((a) => a.betId === bet.id).some((a) => /\d\s*favors?\b/.test(a.text))).toBe(false);
    expect(hideAmounts("settled “Shed bet” · 1 favor changed hands")).toBe("settled “Shed bet”");
    expect(hideAmounts("paid TJ 2 favors · settled up")).toBe("paid TJ · settled up");

    expect(json(await groupLeaderboard(db, groupId))).not.toContain(LABEL);
    for (const u of [MEMBER, BY, A, B]) expect(json(await loadHomeLedgers(db, u.id)), `ledgers of ${u.username}`).not.toContain(LABEL);
    // A third person's rivalry with either player has no row from this bet at all.
    expect((await rivalry(db, MEMBER.id, A.id)).transfers).toEqual([]);
    expect((await rivalry(db, BY.id, B.id)).transfers).toEqual([]);
  });

  it("the winner's ledger counts the favor without naming it", async () => {
    const rows = await loadHomeLedgers(db, A.id);
    const row = rows.find((r) => r.kind === "friend" && r.name === B.username);
    expect(row).toBeDefined();
    expect(row!.nets.find((n) => n.stakeType === "CUSTOM")?.text).toMatch(/^\+\d+ favors?$/);
    expect(row!.owed?.theyOwe.some((n) => n.stakeType === "CUSTOM")).toBe(true);
  });
});
