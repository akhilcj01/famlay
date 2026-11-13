import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createBet, placePick, settleBet } from "@/lib/bets";
import { homeLedgers } from "@/lib/home-ledgers";
import { markLeadSeen, unseenLeadKeys } from "@/lib/lead-seen";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";
import { ensureRivalryLink } from "@/lib/rivalry-link";
import { leadEventsFor, leadMomentsFor, loadRivalryShare } from "@/lib/rivalry-load";
import { headToHeadGames, pairGames, pairResult, rivalStreaks, rivalry, type H2HPick } from "@/lib/stats";

/**
 * The head-to-head rule (B5b, agreed with Product + cbet): a market is a game for a pair only when
 * they were on different sides and ONE OF THE TWO won. Shared losses and games a third person won
 * don't count; voids are pushes; first pick per person; records always mirror.
 */

const d = (n: number) => new Date(Date.UTC(2026, 10, n, 12));
let k = 0;
/** One market: each entry is [userId, outcome, result]. */
function market(entries: [string, string, "WIN" | "LOSS" | "PUSH" | "PENDING"][], day = 1, betId = `b${++k}`): H2HPick[] {
  const marketId = `m${++k}`;
  return entries.map(([userId, o, result], i) => ({
    userId,
    betId,
    marketId,
    outcomeId: `${marketId}${o}`,
    result,
    createdAt: new Date(d(day).getTime() - 3_600_000 + i * 1000),
    settledAt: result === "PENDING" ? null : d(day),
  }));
}

const tally = (me: string, them: string, picks: H2HPick[]) => {
  const g = pairGames(me, picks, them).filter((x) => x.result);
  return { w: g.filter((x) => x.result === "W").length, l: g.filter((x) => x.result === "L").length, p: g.filter((x) => x.result === "P").length };
};

describe("pairResult", () => {
  it("counts only when one of the two won", () => {
    expect(pairResult({ outcomeId: "a", result: "WIN" }, { outcomeId: "b", result: "LOSS" })).toBe("W");
    expect(pairResult({ outcomeId: "a", result: "LOSS" }, { outcomeId: "b", result: "WIN" })).toBe("L");
    expect(pairResult({ outcomeId: "a", result: "LOSS" }, { outcomeId: "b", result: "LOSS" })).toBeNull(); // shared loss
    expect(pairResult({ outcomeId: "a", result: "PUSH" }, { outcomeId: "b", result: "PUSH" })).toBe("P"); // void
    expect(pairResult({ outcomeId: "a", result: "PENDING" }, { outcomeId: "b", result: "PENDING" })).toBe("open");
    expect(pairResult({ outcomeId: "a", result: "WIN" }, { outcomeId: "a", result: "WIN" })).toBeNull(); // same side
    expect(pairResult({ outcomeId: "a", result: "PUSH" }, { outcomeId: "b", result: "LOSS" })).toBeNull(); // mixed
  });
});

describe("multi-way markets", () => {
  // Four-way "who wins the board game": me on A, tj on B, aj on C, dev on D.
  const fourWay = (winner: string, day: number) =>
    market(
      (["me", "tj", "aj", "dev"] as const).map((u, i) => [u, "ABCD"[i], "ABCD"[i] === winner ? "WIN" : "LOSS"] as [string, string, "WIN" | "LOSS"]),
      day,
    );
  const picks = [...fourWay("A", 1), ...fourWay("B", 2), ...fourWay("C", 3), ...fourWay("C", 4), ...fourWay("D", 5)];

  it("a win counts against every other player; a third person's win counts for nobody else", () => {
    expect(tally("me", "tj", picks)).toEqual({ w: 1, l: 1, p: 0 }); // day 1 me, day 2 tj; days 3-5 not theirs
    expect(tally("me", "aj", picks)).toEqual({ w: 1, l: 2, p: 0 });
    expect(tally("tj", "dev", picks)).toEqual({ w: 1, l: 1, p: 0 });
  });

  it("shared losses are not games (both lost to a third side)", () => {
    const only = fourWay("C", 9);
    expect(pairGames("me", only, "tj")).toEqual([]);
    expect(pairGames("me", only, "aj")).toHaveLength(1);
  });

  it("every pair's record mirrors exactly", () => {
    const users = ["me", "tj", "aj", "dev"];
    for (const a of users)
      for (const b of users) {
        if (a === b) continue;
        const x = tally(a, b, picks);
        const y = tally(b, a, picks);
        expect({ w: x.w, l: x.l, p: x.p }, `${a} vs ${b}`).toEqual({ w: y.l, l: y.w, p: y.p });
      }
  });

  it("streaks use the same rule (no streak from someone else's win)", () => {
    const s = rivalStreaks("me", picks.map((p) => ({ ...p })));
    expect(s.find((x) => x.opponentId === "tj")).toEqual({ opponentId: "tj", kind: "L", count: 1 });
    expect(s.find((x) => x.opponentId === "aj")).toEqual({ opponentId: "aj", kind: "L", count: 2 });
  });

  it("a side bet on two other people (me on AJ, tj on Rishi) is still a game between us", () => {
    const m = market([
      ["me", "aj", "WIN"],
      ["tj", "rishi", "LOSS"],
    ]);
    expect(tally("me", "tj", m)).toEqual({ w: 1, l: 0, p: 0 });
  });
});

describe("repeat picks and voids", () => {
  it("each person's first pick on a market counts, once", () => {
    const m = market([
      ["me", "a", "WIN"],
      ["tj", "b", "LOSS"],
      ["me", "a", "WIN"],
      ["tj", "a", "WIN"],
    ]);
    expect(headToHeadGames("me", m)).toHaveLength(1);
    expect(tally("me", "tj", m)).toEqual({ w: 1, l: 0, p: 0 });
    expect(tally("tj", "me", m)).toEqual({ w: 0, l: 1, p: 0 });
  });

  it("a voided bet is a push for both", () => {
    const m = market([
      ["me", "a", "PUSH"],
      ["tj", "b", "PUSH"],
    ]);
    expect(tally("me", "tj", m)).toEqual({ w: 0, l: 0, p: 1 });
    expect(tally("tj", "me", m)).toEqual({ w: 0, l: 0, p: 1 });
  });
});

// ---------------------------------------------------------------------------------------------
// Integration: rivalry() is the single source; the home ledger, lead-change and share agree.
// ---------------------------------------------------------------------------------------------

const db = new PrismaClient();
const tag = Date.now().toString(36).slice(-5);
const input: AnyInput = { template: "ANY", prompt: "t", participants: ["A", "B", "C"], category: "other" };
const ids: Record<"me" | "tj" | "aj", string> = { me: "", tj: "", aj: "" };
const names = { me: `Me${tag}`, tj: `Tj${tag}`, aj: `Aj${tag}` };
const recent = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3_600_000);

/** A three-way bet: me on "a", tj on "b", aj on "c"; `winner` wins. Returns the bet id. */
async function threeWay(winner: "a" | "b" | "c", at: Date) {
  const bet = await createBet(db, {
    creatorId: ids.me,
    title: `Mario Kart ${winner} ${at.getTime()}`,
    input,
    markets: [buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "Me", prob: 0.34 }, { key: "b", label: "Tj", prob: 0.33 }, { key: "c", label: "Aj", prob: 0.33 }], 0)],
    why: [],
    stakeType: "MONEY",
    stakeAmount: 5,
    createdAt: new Date(at.getTime() - 3_600_000),
  });
  const full = await db.bet.findUniqueOrThrow({ where: { id: bet.id }, include: { markets: { include: { outcomes: true } } } });
  const m = full.markets[0];
  const o = (key: string) => m.outcomes.find((x) => x.key === key)!.id;
  await placePick(db, { userId: ids.me, outcomeId: o("a"), createdAt: new Date(at.getTime() - 3_000_000) });
  await placePick(db, { userId: ids.tj, outcomeId: o("b"), createdAt: new Date(at.getTime() - 2_900_000) });
  await placePick(db, { userId: ids.aj, outcomeId: o("c"), createdAt: new Date(at.getTime() - 2_800_000) });
  await settleBet(db, { userId: ids.me, betId: bet.id, results: { [m.id]: winner }, at });
  return bet.id;
}

let lastBet = "";

beforeAll(async () => {
  for (const u of ["me", "tj", "aj"] as const) ids[u] = (await db.user.create({ data: { username: names[u], usernameKey: names[u].toLowerCase(), emoji: "" } })).id;
  await threeWay("b", recent(50)); // tj beats me
  await threeWay("c", recent(40)); // aj won: not a game for me vs tj
  await threeWay("c", recent(30)); // same
  await threeWay("a", recent(20)); // me beats tj: 1-1
  lastBet = await threeWay("a", recent(2)); // me beats tj: 2-1, me took the lead
}, 60_000);

afterAll(async () => {
  await db.$disconnect();
});

describe("rivalry() is the single source", () => {
  it("multi-way: only games one of the pair won; both sides mirror", async () => {
    const mine = await rivalry(db, ids.me, ids.tj);
    const theirs = await rivalry(db, ids.tj, ids.me);
    expect({ w: mine.wins, l: mine.losses, p: mine.pushes }).toEqual({ w: 2, l: 1, p: 0 });
    expect({ w: theirs.wins, l: theirs.losses, p: theirs.pushes }).toEqual({ w: 1, l: 2, p: 0 });
    expect(mine.games).toHaveLength(3);
    expect(mine.streak).toEqual({ kind: "W", count: 2 });
    expect(theirs.streak).toEqual({ kind: "L", count: 2 });
    // aj vs me: aj's two wins and my two; tj's win isn't a game for us.
    const aj = await rivalry(db, ids.aj, ids.me);
    expect({ w: aj.wins, l: aj.losses }).toEqual({ w: 2, l: 2 });
  });

  it("the lead-change event, the home ledger and the share card count the same games", async () => {
    const r = await rivalry(db, ids.me, ids.tj);
    const [e] = await leadEventsFor(db, ids.me, { friendId: ids.tj });
    expect(e.kind).toBe("took_lead");
    expect(e.recordAfter).toEqual({ w: r.wins, l: r.losses, t: r.pushes });
    expect(e.recordBefore).toEqual({ w: 1, l: 1, t: 0 });
    expect(e.betIds).toEqual([lastBet]);

    // Home's all-friends path (headToHeadGames) agrees with the friend path.
    const all = await leadEventsFor(db, ids.me);
    expect(all.find((x) => x.friendId === ids.tj)!.recordAfter).toEqual(e.recordAfter);

    const picks = await db.pick.findMany({ where: { userId: { in: Object.values(ids) } }, include: { bet: { select: { stakeType: true, groupId: true } } } });
    const rows = homeLedgers({
      viewerId: ids.me,
      users: (["tj", "aj"] as const).map((u) => ({ id: ids[u], username: names[u] })),
      picks: picks.map((p) => ({ ...p, stakeType: p.bet.stakeType, groupId: p.bet.groupId })),
      transfers: [],
      groups: [],
    });
    expect(rows.find((x) => x.id === ids.tj)!.record).toEqual({ wins: 2, losses: 1, pushes: 0 });

    const token = await ensureRivalryLink(db, ids.me, ids.tj);
    const share = (await loadRivalryShare(db, token, null))!;
    expect({ w: share.view.wins, l: share.view.losses, t: share.view.pushes }).toEqual(e.recordAfter);
  });

  it("the friend who lost the lead gets a quiet line, never a moment", async () => {
    const [e] = await leadEventsFor(db, ids.tj, { friendId: ids.me });
    expect(e.kind).toBe("lost_lead");
    expect(await leadMomentsFor(db, { id: ids.tj, username: names.tj }, { friendId: ids.me, base: "https://callit.app" })).toEqual([]);
  });
});

describe("server-side seen (per user, not per device)", () => {
  it("the moment is offered until it's marked seen, then never again on any surface", async () => {
    const me = { id: ids.me, username: names.me };
    const base = "https://callit.app";
    const home = await leadMomentsFor(db, me, { base });
    const onBet = await leadMomentsFor(db, me, { base, friendIds: [ids.tj, ids.aj], betId: lastBet });
    const onRivalry = await leadMomentsFor(db, me, { base, friendId: ids.tj });
    const key = onRivalry[0].id;
    expect(home.map((x) => x.id)).toContain(key);
    // The last settle also levelled me with aj (2-2): two moments are due from this bet; one plays per view.
    expect(onBet.map((x) => x.id)).toContain(key);
    expect(onBet.map((x) => x.id)).toContain(`${ids.aj}:${lastBet}:tied`);
    // Another bet the event doesn't include: nothing on that bet's page.
    expect(await leadMomentsFor(db, me, { base, friendIds: [ids.tj], betId: "not-this-bet" })).toEqual([]);
    // The share link the moment carries is the viewer's live /r/ link (minted above).
    expect(onRivalry[0].share.url).toMatch(/^https:\/\/callit\.app\/r\/[A-Za-z0-9_-]{22}$/);

    expect(await markLeadSeen(db, me.id, key)).toBe(true);
    expect(await markLeadSeen(db, me.id, key)).toBe(true); // idempotent (second device)
    expect(await db.leadMomentSeen.count({ where: { userId: me.id, eventKey: key } })).toBe(1);

    expect((await leadMomentsFor(db, me, { base })).map((x) => x.id)).not.toContain(key);
    expect((await leadMomentsFor(db, me, { base, friendIds: [ids.tj, ids.aj], betId: lastBet })).map((x) => x.id)).toEqual([`${ids.aj}:${lastBet}:tied`]);
    expect(await leadMomentsFor(db, me, { base, friendId: ids.tj })).toEqual([]);
  });

  it("seen is per user: another user's seen row changes nothing for me", async () => {
    const keys = [`${ids.tj}:x1:took_lead`, `${ids.tj}:x2:tied`];
    await markLeadSeen(db, ids.aj, keys[0]);
    expect([...(await unseenLeadKeys(db, ids.me, keys))]).toEqual(keys);
    expect([...(await unseenLeadKeys(db, ids.aj, keys))]).toEqual([keys[1]]);
  });

  it("rejects malformed keys", async () => {
    expect(await markLeadSeen(db, ids.me, "nope")).toBe(false);
    expect(await markLeadSeen(db, ids.me, `${ids.tj}:b:lost_lead`)).toBe(false);
    expect(await markLeadSeen(db, ids.me, "a:b:took_lead; DROP TABLE")).toBe(false);
  });
});
