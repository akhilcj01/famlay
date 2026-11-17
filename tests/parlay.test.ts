import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BetError, MAX_MARKETS, castVote, createBet, createParlay, placePick, proposeLine, proposeSettlement, reopenBet, settleBet } from "@/lib/bets";
import { buildMarket, totalMarket } from "@/lib/odds/models";
import { isFixedLine } from "@/lib/odds/live";
import type { AnyInput, Market } from "@/lib/odds/types";
import { legPhrase, legSetKey, parlayLabel, parlayOdds, parlayPrice, parlayProb, parlayResult, parseLegs, payoutMultiple, validLegs } from "@/lib/parlay";
import { stakeTerms } from "@/lib/stakes";
import { createBetSchema } from "@/lib/validation";
import { voiceBetToCreatePayload } from "@/lib/voice/bet";
import { parseVoiceBet } from "@/lib/voice/fallback";

/**
 * Parlays: the pure price / label / result logic (lib/parlay.ts), building one on a posted bet
 * (lib/bets.ts createParlay) and settling a bet that has one, by the creator and by group vote, under
 * each stake family. Runs against the throwaway SQLite DB (tests/global-setup.ts).
 */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const tag = `pl${Date.now().toString(36)}`;
let A: string, B: string, C: string, D: string;

const input: AnyInput = { template: "ANY", prompt: "2v2 fifa", participants: ["Team RN", "Team AK"], category: "video_games" };
/** Three lines: a coin-flip winner, a 40% over, a 50% prop. Their product is 10%, so the parlay is +900. */
const lines = (): Market[] => [
  buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "Team RN", prob: 0.5 }, { key: "b", label: "Team AK", prob: 0.5 }], 0, { fixed: true }),
  buildMarket("tot", "total", "Total goals 4.5", [{ key: "over", label: "Over 4.5", prob: 0.4 }, { key: "under", label: "Under 4.5", prob: 0.6 }], 0, { line: 4.5, fixed: true }),
  buildMarket("btts", "prop", "Both teams score", [{ key: "yes", label: "Yes", prob: 0.5 }, { key: "no", label: "No", prob: 0.5 }], 0, { fixed: true }),
];
const mk = (creatorId: string, extra: Partial<Parameters<typeof createBet>[1]> = {}) =>
  createBet(db, { creatorId, title: "RN vs AK", input, markets: lines(), why: [], stakeType: "MONEY", stakeAmount: 10, ...extra });
const load = (betId: string) =>
  db.bet.findUniqueOrThrow({ where: { id: betId }, include: { markets: { orderBy: { sort: "asc" }, include: { outcomes: { orderBy: { sort: "asc" } }, picks: true } }, transfers: true } });
type Loaded = Awaited<ReturnType<typeof load>>;
const mkt = (bet: Loaded, key: string) => bet.markets.find((m) => m.key === key)!;
const out = (bet: Loaded, key: string, outcome: string) => mkt(bet, key).outcomes.find((o) => o.key === outcome)!;
const leg = (bet: Loaded, key: string, outcome: string) => ({ marketId: mkt(bet, key).id, outcomeId: out(bet, key, outcome).id });
const threeLegs = (bet: Loaded) => [leg(bet, "ml", "a"), leg(bet, "tot", "over"), leg(bet, "btts", "yes")];
const parlayOn = (bet: Loaded) => bet.markets.find((m) => m.legs)!;
/** Hand results for the three lines, keyed by market id. */
const results = (bet: Loaded, r: { ml: string; tot: string; btts: string }) => ({ [mkt(bet, "ml").id]: r.ml, [mkt(bet, "tot").id]: r.tot, [mkt(bet, "btts").id]: r.btts });

beforeAll(async () => {
  const u = (n: string) => db.user.create({ data: { username: `${tag}${n}`, usernameKey: `${tag}${n}`, email: `${tag}${n}@parlay.test` } });
  [A, B, C, D] = (await Promise.all([u("a"), u("b"), u("c"), u("d")])).map((x) => x.id);
});
afterAll(() => db.$disconnect());

describe("parlay math (pure)", () => {
  it("prices at the product of its legs", () => {
    expect(parlayProb([0.5, 0.5, 0.4])).toBeCloseTo(0.1, 10);
    expect(parlayOdds([0.5, 0.5, 0.4])).toBe(900);
    expect(parlayPrice([0.5, 0.5, 0.4]).map((p) => p.odds)).toEqual([900, -900]);
    expect(parlayOdds([0.5, 0.5])).toBe(300);
    expect(parlayOdds([0.8, 0.9])).toBe(-257); // 72%
    // The same vig every market gets: +900 fair shortens a little.
    expect(parlayOdds([0.5, 0.5, 0.4], 0.045)).toBeLessThan(900);
    // Never outside what a market may carry.
    expect(parlayProb([0.01, 0.01, 0.01])).toBe(0.005);
    expect(parlayProb([1, 1])).toBe(0.995);
    expect(parlayProb([])).toBe(0.005);
  });

  it("says the payout as a multiple, never an amount", () => {
    expect(payoutMultiple(900)).toBe("9");
    expect(payoutMultiple(650)).toBe("6.5");
    expect(payoutMultiple(-200)).toBe("0.5");
    expect(payoutMultiple(1245)).toBe("12");
  });

  it("builds a label from the legs and keeps it within 80 characters", () => {
    expect(parlayLabel([{ marketLabel: "Winner", outcomeLabel: "Team RN" }, { marketLabel: "Total goals 4.5", outcomeLabel: "Over 4.5", kind: "total" }])).toBe("Parlay: Team RN + Over 4.5 goals");
    expect(legPhrase({ marketLabel: "Both teams score", outcomeLabel: "Yes" })).toBe("Both teams score");
    expect(legPhrase({ marketLabel: "Both teams score", outcomeLabel: "No" })).toBe("Both teams score: No");
    expect(legPhrase({ marketLabel: "Total", outcomeLabel: "Under 15.5", kind: "total", unit: "points" })).toBe("Under 15.5 points");
    const long = parlayLabel(Array.from({ length: 8 }, (_, i) => ({ marketLabel: `Line number ${i}`, outcomeLabel: `A fairly long side name ${i}` })));
    expect(long.length).toBeLessThanOrEqual(80);
    expect(long.startsWith("Parlay: A fairly long side name 0")).toBe(true);
    expect(long).toMatch(/\+ \d more$/);
  });

  it("parses and validates legs", () => {
    const legs = [{ key: "ml", outcome: "a" }, { key: "tot", outcome: "over" }];
    expect(parseLegs(JSON.stringify(legs))).toEqual(legs);
    expect(parseLegs(legs)).toEqual(legs);
    expect(parseLegs(null)).toBeNull();
    expect(parseLegs("")).toBeNull();
    expect(parseLegs("not json")).toBeNull();
    expect(parseLegs(JSON.stringify([legs[0]]))).toBeNull(); // one leg is not a parlay
    expect(parseLegs(JSON.stringify([legs[0], legs[0]]))).toBeNull(); // same line twice
    expect(parseLegs(JSON.stringify([{ key: "ml" }, legs[1]]))).toBeNull();
    expect(parseLegs(JSON.stringify(Array.from({ length: 9 }, (_, i) => ({ key: `m${i}`, outcome: "a" }))))).toBeNull();
    const pool = [{ key: "ml", outcomeKeys: ["a", "b"] }, { key: "tot", outcomeKeys: ["over", "under"] }];
    expect(validLegs(legs, pool)).toBe(true);
    expect(validLegs([{ key: "ml", outcome: "zzz" }, legs[1]], pool)).toBe(false);
    expect(validLegs([{ key: "gone", outcome: "a" }, legs[1]], pool)).toBe(false);
    expect(validLegs(null, pool)).toBe(false);
    expect(legSetKey(legs)).toBe(legSetKey([...legs].reverse()));
  });

  it("result: every leg wins, one leg loses, a leg voids", () => {
    const legs = [{ key: "ml", outcome: "a" }, { key: "tot", outcome: "over" }, { key: "btts", outcome: "yes" }];
    expect(parlayResult(legs, { ml: "a", tot: "over", btts: "yes" })).toBe("yes");
    expect(parlayResult(legs, { ml: "a", tot: "under", btts: "yes" })).toBe("no");
    expect(parlayResult(legs, { ml: "a", tot: "PUSH", btts: "yes" })).toBe("PUSH");
    // A lost leg beats a void one, in either order.
    expect(parlayResult(legs, { ml: "PUSH", tot: "over", btts: "no" })).toBe("no");
    expect(parlayResult(legs, { ml: "b", tot: "PUSH", btts: "yes" })).toBe("no");
    // A leg with no result at all (its line is gone) is void.
    expect(parlayResult(legs, { ml: "a", tot: "over" })).toBe("PUSH");
  });
});

describe("createParlay", () => {
  it("makes a live Yes / No line at the product of its legs and locks the builder on it", async () => {
    const bet0 = await mk(A, { lineMode: "APPROVAL" });
    const bet = await load(bet0.id);
    const r = await createParlay(db, { userId: B, betId: bet.id, legs: threeLegs(bet), localHour: 14 });
    expect(r.reused).toBe(false);
    expect(r.legs).toBe(3);
    const after = await load(bet.id);
    const p = parlayOn(after);
    // B is not the creator and the bet is on approval, yet the parlay is live: its price is derived.
    expect(p.status).toBe("ACTIVE");
    expect(p.proposerId).toBeNull();
    expect(p.setById).toBe(B);
    expect(p.fixed).toBe(true);
    expect(isFixedLine(p)).toBe(true);
    expect(p.kind).toBe("custom");
    expect(p.label).toBe("Parlay: Team RN + Over 4.5 goals + Both teams score");
    expect(parseLegs(p.legs)).toEqual([{ key: "ml", outcome: "a" }, { key: "tot", outcome: "over" }, { key: "btts", outcome: "yes" }]);
    expect(p.outcomes.map((o) => [o.key, o.label, o.odds])).toEqual([["yes", "All legs hit", 900], ["no", "Any leg misses", -900]]);
    expect(p.outcomes[0].prob).toBeCloseTo(0.1, 9);
    expect(await db.oddsTick.count({ where: { marketId: p.id } })).toBe(2);
    // The pick: on "All legs hit", at +900, for the bet's stake.
    expect(p.picks).toHaveLength(1);
    expect(p.picks[0]).toMatchObject({ userId: B, outcomeId: p.outcomes[0].id, odds: 900, stake: 10, localHour: 14 });
    expect(stakeTerms(10, 900, "MONEY").win).toBe(90);
    // Nothing is waiting on approval and nothing reads as an offered line.
    expect(await db.market.count({ where: { betId: bet.id, status: "PROPOSED" } })).toBe(0);
    // Picks on a parlay do not move it: a friend fades it at the posted price.
    await placePick(db, { userId: C, outcomeId: p.outcomes[1].id });
    const again = parlayOn(await load(bet.id));
    expect(again.outcomes.map((o) => o.odds)).toEqual([900, -900]);
    expect(await db.oddsTick.count({ where: { marketId: p.id } })).toBe(2);
  });

  it("prices from the legs' current live prices, not their opening ones", async () => {
    const live = (): Market[] => [
      buildMarket("ml", "moneyline", "Winner", [{ key: "a", label: "Team RN", prob: 0.5 }, { key: "b", label: "Team AK", prob: 0.5 }], 0),
      buildMarket("btts", "prop", "Both teams score", [{ key: "yes", label: "Yes", prob: 0.5 }, { key: "no", label: "No", prob: 0.5 }], 0),
    ];
    const bet0 = await mk(A, { markets: live() });
    let bet = await load(bet0.id);
    await placePick(db, { userId: C, outcomeId: out(bet, "ml", "a").id }); // moves the winner line toward Team RN
    bet = await load(bet.id);
    const pA = out(bet, "ml", "a").prob;
    expect(pA).toBeGreaterThan(0.5);
    await createParlay(db, { userId: B, betId: bet.id, legs: [leg(bet, "ml", "a"), leg(bet, "btts", "yes")] });
    const p = parlayOn(await load(bet.id));
    expect(p.outcomes[0].prob).toBeCloseTo(pA * 0.5, 9);
    expect(p.outcomes[0].odds).toBe(parlayOdds([pA, 0.5]));
  });

  it("validates the legs", async () => {
    const bet = await load((await mk(A)).id);
    const other = await load((await mk(A)).id);
    const bad = (legs: { marketId: string; outcomeId: string }[], msg: RegExp) => expect(createParlay(db, { userId: B, betId: bet.id, legs })).rejects.toThrow(msg);
    await bad([leg(bet, "ml", "a")], /at least two/);
    await bad([], /at least two/);
    await bad([leg(bet, "ml", "a"), leg(bet, "ml", "b")], /One side per line/);
    await bad([leg(bet, "ml", "a"), leg(other, "tot", "over")], /isn't on this bet/);
    await bad([leg(bet, "ml", "a"), { marketId: mkt(bet, "tot").id, outcomeId: out(bet, "btts", "yes").id }], /isn't on that line/);
    await bad([...threeLegs(bet), ...Array.from({ length: 6 }, (_, i) => ({ marketId: `x${i}`, outcomeId: "y" }))], /at most 8/);
    await expect(createParlay(db, { userId: B, betId: "nope", legs: threeLegs(bet) })).rejects.toThrow(/not found/);
    // A line still waiting on approval is not live.
    const pending = await proposeLine(db, { userId: C, betId: bet.id, label: "First goal", kind: "prop", line: null, outcomes: [{ label: "Team RN", prob: 0.5 }, { label: "Team AK", prob: 0.5 }] });
    expect(pending.status).toBe("PROPOSED");
    await bad([leg(bet, "ml", "a"), { marketId: pending.id, outcomeId: pending.outcomes[0].id }], /isn't live yet/);
    // A parlay cannot ride on a parlay.
    await createParlay(db, { userId: B, betId: bet.id, legs: [leg(bet, "ml", "a"), leg(bet, "tot", "over")] });
    const p = parlayOn(await load(bet.id));
    await bad([{ marketId: p.id, outcomeId: p.outcomes[0].id }, leg(bet, "btts", "yes")], /leg of another parlay/);
    expect((await load(bet.id)).markets.filter((m) => m.legs)).toHaveLength(1);
    // Every failure is a BetError (the action shows its message).
    await expect(createParlay(db, { userId: B, betId: bet.id, legs: [leg(bet, "ml", "a")] })).rejects.toBeInstanceOf(BetError);
    // Closed bets take no parlays.
    await settleBet(db, { userId: A, betId: other.id, results: results(other, { ml: "a", tot: "over", btts: "yes" }) });
    await expect(createParlay(db, { userId: B, betId: other.id, legs: threeLegs(other) })).rejects.toThrow(/closed/);
  });

  it("reuses a parlay with the same leg set instead of making a duplicate", async () => {
    const bet = await load((await mk(A)).id);
    const first = await createParlay(db, { userId: B, betId: bet.id, legs: threeLegs(bet) });
    const second = await createParlay(db, { userId: C, betId: bet.id, legs: [...threeLegs(bet)].reverse() });
    expect(second.reused).toBe(true);
    expect(second.market.id).toBe(first.market.id);
    const after = await load(bet.id);
    expect(after.markets.filter((m) => m.legs)).toHaveLength(1);
    expect(parlayOn(after).picks.map((p) => p.userId).sort()).toEqual([B, C].sort());
    // Same person, same legs: already in.
    await expect(createParlay(db, { userId: B, betId: bet.id, legs: threeLegs(bet) })).rejects.toThrow(/already in on this parlay/);
    // A different side of one leg is a different parlay.
    const third = await createParlay(db, { userId: B, betId: bet.id, legs: [leg(bet, "ml", "b"), leg(bet, "tot", "over"), leg(bet, "btts", "yes")] });
    expect(third.reused).toBe(false);
    expect((await load(bet.id)).markets.filter((m) => m.legs)).toHaveLength(2);
  });

  it("respects the bet's line cap", async () => {
    const many = Array.from({ length: MAX_MARKETS }, (_, i) => buildMarket(`m${i}`, "prop", `Prop ${i}`, [{ key: "yes", label: "Yes", prob: 0.5 }, { key: "no", label: "No", prob: 0.5 }], 0));
    const bet = await load((await mk(A, { markets: many })).id);
    expect(bet.markets).toHaveLength(MAX_MARKETS);
    await expect(createParlay(db, { userId: B, betId: bet.id, legs: [leg(bet, "m0", "yes"), leg(bet, "m1", "yes")] })).rejects.toThrow(/max number of lines/);
  });
});

describe("a parlay made with the bet carries its legs", () => {
  it("createBet re-points legs at the final keys when a key is renamed on collision", async () => {
    const markets: Market[] = [
      { ...buildMarket("parlay", "custom", "Parlay: Team RN + Over 4.5", [{ key: "yes", label: "All legs hit", prob: 0.2 }, { key: "no", label: "Any leg misses", prob: 0.8 }], 0), legs: [{ key: "ml", outcome: "a" }, { key: "tot", outcome: "over" }] },
      // Two lines arrive with the same key: the second one is renamed, and it is the one the parlay means.
      buildMarket("dup", "prop", "Decoy", [{ key: "yes", label: "Yes", prob: 0.5 }, { key: "no", label: "No", prob: 0.5 }], 0),
      buildMarket("dup", "prop", "Decoy two", [{ key: "yes", label: "Yes", prob: 0.5 }, { key: "no", label: "No", prob: 0.5 }], 0),
      ...lines().slice(0, 2),
    ];
    markets[0].legs = [{ key: "ml", outcome: "a" }, { key: "tot", outcome: "over" }];
    const bet = await load((await mk(A, { markets })).id);
    expect(bet.markets.map((m) => m.key)).toEqual(["parlay", "dup", "dup_2", "ml", "tot"]);
    expect(parseLegs(bet.markets[0].legs)).toEqual([{ key: "ml", outcome: "a" }, { key: "tot", outcome: "over" }]);
    expect(bet.markets[0].fixed).toBe(true);

    // Legs that point at a renamed duplicate follow it to its final key.
    const renamed: Market[] = [
      buildMarket("x", "prop", "First x", [{ key: "yes", label: "Yes", prob: 0.5 }, { key: "no", label: "No", prob: 0.5 }], 0),
      buildMarket("y", "prop", "A y", [{ key: "yes", label: "Yes", prob: 0.5 }, { key: "no", label: "No", prob: 0.5 }], 0),
      { ...buildMarket("x", "custom", "Parlay: First x + A y", [{ key: "yes", label: "All legs hit", prob: 0.25 }, { key: "no", label: "Any leg misses", prob: 0.75 }], 0), legs: [{ key: "x", outcome: "yes" }, { key: "y", outcome: "no" }] },
    ];
    const bet2 = await load((await mk(A, { markets: renamed })).id);
    expect(bet2.markets.map((m) => m.key)).toEqual(["x", "y", "x_2"]);
    expect(parseLegs(bet2.markets[2].legs)).toEqual([{ key: "x", outcome: "yes" }, { key: "y", outcome: "no" }]);
  });

  it("drops legs that do not check out, leaving a plain hand-settled line", async () => {
    const bad = (legs: { key: string; outcome: string }[]): Market[] => [
      { ...buildMarket("parlay", "custom", "Parlay", [{ key: "yes", label: "All legs hit", prob: 0.2 }, { key: "no", label: "Any leg misses", prob: 0.8 }], 0), legs },
      ...lines().slice(0, 2),
    ];
    for (const legs of [
      [{ key: "ml", outcome: "nope" }, { key: "tot", outcome: "over" }],
      [{ key: "gone", outcome: "a" }, { key: "tot", outcome: "over" }],
      [{ key: "parlay", outcome: "yes" }, { key: "tot", outcome: "over" }],
    ]) {
      const bet = await load((await mk(A, { markets: bad(legs) })).id);
      expect(bet.markets[0].legs).toBeNull();
    }
  });

  it("the voice create path sends legs, and they survive the schema and createBet", async () => {
    const parse = parseVoiceBet("Parlay: I'll beat TJ in 1v1 to 11 and AJ beats Rishi at FIFA", { me: "Akhil", friends: ["AJ", "Rishi", "TJ"] });
    const r = voiceBetToCreatePayload(parse);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [parlay, ...legMarkets] = r.payload.markets;
    expect(parlay.key).toBe("parlay");
    expect(parlay.legs).toEqual(legMarkets.map((m) => ({ key: m.key, outcome: m.outcomes[0].key })));
    const p = createBetSchema.parse(r.payload);
    const bet0 = await createBet(db, { ...p, input: p.input as AnyInput, markets: p.markets.map((m) => ({ ...m, line: m.line ?? undefined, outcomes: m.outcomes.map((o) => ({ ...o, odds: o.odds ?? 0 })) })) as Market[], research: null, creatorId: A });
    const bet = await load(bet0.id);
    const stored = parseLegs(bet.markets[0].legs);
    expect(stored).toEqual(parlay.legs);
    // It settles from its legs: both first sides win, so the parlay is "yes" without being asked.
    const hand = Object.fromEntries(bet.markets.slice(1).map((m) => [m.id, m.outcomes[0].key]));
    await settleBet(db, { userId: A, betId: bet.id, results: hand });
    expect((await load(bet.id)).markets[0].result).toBe("yes");
    // The other side of a parlay pick index is carried too.
    const flipped = voiceBetToCreatePayload(parse, { parlayPicks: { 1: 1 } });
    if (flipped.ok) expect(flipped.payload.markets[0].legs?.[1]).toEqual({ key: legMarkets[1].key, outcome: legMarkets[1].outcomes[1].key });
  });
});

describe("settling a bet that has a parlay", () => {
  /** B builds and backs the 3-leg parlay (+900), C fades it (-900). B and C also meet on the winner line: B on Team RN, C on Team AK. */
  async function setup(extra: Partial<Parameters<typeof createBet>[1]> = {}) {
    const bet = await load((await mk(A, extra)).id);
    await createParlay(db, { userId: B, betId: bet.id, legs: threeLegs(bet) });
    const withParlay = await load(bet.id);
    await placePick(db, { userId: C, outcomeId: parlayOn(withParlay).outcomes[1].id });
    await placePick(db, { userId: B, outcomeId: out(bet, "ml", "a").id });
    await placePick(db, { userId: C, outcomeId: out(bet, "ml", "b").id });
    return load(bet.id);
  }
  const net = (bet: Loaded) => {
    const n: Record<string, number> = {};
    for (const t of bet.transfers) {
      n[t.fromId] = (n[t.fromId] ?? 0) - t.amount;
      n[t.toId] = (n[t.toId] ?? 0) + t.amount;
    }
    return n;
  };
  const pickOf = (bet: Loaded, marketId: string, userId: string) => bet.markets.find((m) => m.id === marketId)!.picks.find((p) => p.userId === userId)!;

  it("money: every leg hits, the parlay wins without being asked, and the pair nets to one IOU", async () => {
    const bet = await setup();
    const p = parlayOn(bet);
    // The client sends the parlay as lost: ignored, its result comes from its legs.
    await settleBet(db, { userId: A, betId: bet.id, results: { ...results(bet, { ml: "a", tot: "over", btts: "yes" }), [p.id]: "no" } });
    const s = await load(bet.id);
    expect(parlayOn(s).result).toBe("yes");
    expect(pickOf(s, p.id, B)).toMatchObject({ result: "WIN", net: 10 }); // owed 90, but C only put up 10
    expect(pickOf(s, p.id, C)).toMatchObject({ result: "LOSS", net: -10 });
    // Winner line: C owes B 10. Parlay: C owes B 10. One transfer, 20.
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: C, toId: B, amount: 20, stakeType: "MONEY" });
    expect(s.status).toBe("SETTLED");
    // Idempotent: the same hand results again (with any junk for the parlay) are a no-op.
    await settleBet(db, { userId: A, betId: bet.id, results: { ...results(bet, { ml: "a", tot: "over", btts: "yes" }), [p.id]: "PUSH" } });
    expect((await load(bet.id)).transfers).toHaveLength(1);
    await expect(settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "b", tot: "over", btts: "yes" }) })).rejects.toThrow(/Already settled/);
  });

  it("money: one leg loses, the parlay loses, and the two lines net against each other", async () => {
    const bet = await setup();
    const p = parlayOn(bet);
    // No result is sent for the parlay at all; the over misses.
    await settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "a", tot: "under", btts: "yes" }) });
    const s = await load(bet.id);
    expect(parlayOn(s).result).toBe("no");
    expect(pickOf(s, p.id, B).result).toBe("LOSS");
    expect(pickOf(s, p.id, C).result).toBe("WIN");
    // C laid -900: owed 10 x 100/900 = 1.11. B owes C 1.11 on the parlay, C owes B 10 on the winner: C pays B 8.89.
    expect(pickOf(s, p.id, C).net).toBeCloseTo(1.11, 2);
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: C, toId: B });
    expect(s.transfers[0].amount).toBeCloseTo(8.89, 2);
    expect(net(s)[B] + net(s)[C]).toBeCloseTo(0, 9);
  });

  it("money: a voided leg pushes the parlay; a lost leg still beats a void one", async () => {
    const bet = await setup();
    const p = parlayOn(bet);
    await settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "a", tot: "PUSH", btts: "yes" }) });
    let s = await load(bet.id);
    expect(parlayOn(s).result).toBe("PUSH");
    expect(pickOf(s, p.id, B)).toMatchObject({ result: "PUSH", net: 0 });
    expect(pickOf(s, p.id, C)).toMatchObject({ result: "PUSH", net: 0 });
    expect(s.transfers).toHaveLength(1); // only the winner line moved anything
    expect(s.transfers[0]).toMatchObject({ fromId: C, toId: B, amount: 10 });
    // Reopen clears the parlay's result with everything else; re-settle with a lost leg next to the void one.
    await reopenBet(db, { userId: A, betId: bet.id });
    s = await load(bet.id);
    expect(s.status).toBe("OPEN");
    expect(s.markets.every((m) => m.result == null)).toBe(true);
    expect(s.transfers).toHaveLength(0);
    await settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "b", tot: "PUSH", btts: "yes" }) });
    s = await load(bet.id);
    expect(parlayOn(s).result).toBe("no");
    // Winner: B owes C 10. Parlay: B owes C 1.11.
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: B, toId: C });
    expect(s.transfers[0].amount).toBeCloseTo(11.11, 2);
  });

  it("points: the long shot collects what the other side put up", async () => {
    const bet = await setup({ stakeType: "POINTS", stakeAmount: 100 });
    const p = parlayOn(bet);
    expect(pickOf(bet, p.id, B)).toMatchObject({ odds: 900, stake: 100 });
    await settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "b", tot: "over", btts: "yes" }) });
    const s = await load(bet.id);
    expect(parlayOn(s).result).toBe("no");
    // Parlay: B owes C 100 x 100/900 = 11.11. Winner: B owes C 100.
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: B, toId: C, stakeType: "POINTS" });
    expect(s.transfers[0].amount).toBeCloseTo(111.11, 2);
  });

  it("meals: whole units at the parlay's odds", async () => {
    const bet = await setup({ stakeType: "MEALS", stakeAmount: 1 });
    const p = parlayOn(bet);
    // +900 with 1 meal: the backer puts up 1 to win 9; the fader lays 9 to win 1.
    expect(pickOf(bet, p.id, B).stake).toBe(1);
    expect(pickOf(bet, p.id, C).stake).toBe(9);
    await settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "a", tot: "over", btts: "yes" }) });
    const s = await load(bet.id);
    expect(parlayOn(s).result).toBe("yes");
    expect(pickOf(s, p.id, B)).toMatchObject({ result: "WIN", net: 9 });
    expect(pickOf(s, p.id, C)).toMatchObject({ result: "LOSS", net: -9 });
    // Parlay 9 meals + winner line 1 meal, one whole-unit transfer.
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: C, toId: B, amount: 10, stakeType: "MEALS" });
    expect(Number.isInteger(s.transfers[0].amount)).toBe(true);
  });

  it("meals: the fader wins one meal when a leg misses, netted against the winner line", async () => {
    const bet = await setup({ stakeType: "MEALS", stakeAmount: 1 });
    await settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "a", tot: "over", btts: "no" }) });
    const s = await load(bet.id);
    expect(parlayOn(s).result).toBe("no");
    // B owes C 1 meal on the parlay, C owes B 1 meal on the winner: nothing changes hands.
    expect(s.transfers).toHaveLength(0);
    expect(s.status).toBe("SETTLED");
  });

  it("custom stake: the thing is owed once per pair, whatever the parlay's odds", async () => {
    const bet = await setup({ stakeType: "CUSTOM", stakeAmount: 1, stakeLabel: "Loser washes the car" });
    const p = parlayOn(bet);
    expect(pickOf(bet, p.id, B).stake).toBe(1);
    expect(pickOf(bet, p.id, C).stake).toBe(1);
    await settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "a", tot: "over", btts: "yes" }) });
    let s = await load(bet.id);
    expect(parlayOn(s).result).toBe("yes");
    // C lost to B on the parlay and on the winner line: still one favor, not two.
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: C, toId: B, amount: 1, stakeType: "CUSTOM" });
    // Split results cancel: B wins the winner line, the parlay misses.
    await reopenBet(db, { userId: A, betId: bet.id });
    await settleBet(db, { userId: A, betId: bet.id, results: results(bet, { ml: "a", tot: "under", btts: "yes" }) });
    s = await load(bet.id);
    expect(parlayOn(s).result).toBe("no");
    expect(s.transfers).toHaveLength(0);
  });

  it("still needs a result for every hand-settled line, and never one for the parlay", async () => {
    const bet = await setup();
    const p = parlayOn(bet);
    const partial = { [mkt(bet, "ml").id]: "a", [p.id]: "yes" };
    await expect(settleBet(db, { userId: A, betId: bet.id, results: partial })).rejects.toThrow(/Pick a result for/);
    await expect(settleBet(db, { userId: A, betId: bet.id, results: { ...results(bet, { ml: "a", tot: "sideways", btts: "yes" }) } })).rejects.toThrow(/Invalid result/);
    expect((await load(bet.id)).status).toBe("OPEN");
  });

  it("group vote: the proposal carries the parlay's derived result and settles on a majority", async () => {
    const bet = await setup({ settleMode: "VOTE" });
    const p = parlayOn(bet);
    // B proposes and claims the parlay hit although the over missed: the claim is dropped.
    const status = await proposeSettlement(db, { userId: B, betId: bet.id, results: { ...results(bet, { ml: "a", tot: "under", btts: "yes" }), [p.id]: "yes" } });
    expect(status).toBe("OPEN");
    const proposal = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id, status: "OPEN" } });
    const stored = JSON.parse(proposal.results) as Record<string, string>;
    expect(stored[p.id]).toBe("no");
    expect(stored[mkt(bet, "tot").id]).toBe("under");
    // The same proposal again from the same person is a no-op, junk for the parlay or not.
    expect(await proposeSettlement(db, { userId: B, betId: bet.id, results: { ...results(bet, { ml: "a", tot: "under", btts: "yes" }), [p.id]: "PUSH" } })).toBe("OPEN");
    expect(await db.settleProposal.count({ where: { betId: bet.id } })).toBe(1);
    // Eligible: A (creator), B, C. B's proposal is a confirm; C makes it a majority.
    expect(await castVote(db, { userId: C, proposalId: proposal.id, vote: "CONFIRM" })).toBe("ACCEPTED");
    const s = await load(bet.id);
    expect(s.status).toBe("SETTLED");
    expect(parlayOn(s).result).toBe("no");
    expect(s.transfers).toHaveLength(1);
    expect(s.transfers[0]).toMatchObject({ fromId: C, toId: B });
    expect(s.transfers[0].amount).toBeCloseTo(8.89, 2);
  });

  it("group vote: a parlay built after the proposal does not make it stale, and still follows its legs", async () => {
    const bet = await load((await mk(A, { settleMode: "VOTE" })).id);
    await placePick(db, { userId: B, outcomeId: out(bet, "ml", "a").id });
    await placePick(db, { userId: C, outcomeId: out(bet, "ml", "b").id });
    await proposeSettlement(db, { userId: B, betId: bet.id, results: results(bet, { ml: "a", tot: "over", btts: "yes" }) });
    const proposal = await db.settleProposal.findFirstOrThrow({ where: { betId: bet.id, status: "OPEN" } });
    await createParlay(db, { userId: D, betId: bet.id, legs: threeLegs(bet) });
    // Eligible is now A, B, C, D: needs 3.
    expect(await castVote(db, { userId: C, proposalId: proposal.id, vote: "CONFIRM" })).toBe("OPEN");
    expect(await castVote(db, { userId: D, proposalId: proposal.id, vote: "CONFIRM" })).toBe("ACCEPTED");
    const s = await load(bet.id);
    expect(parlayOn(s).result).toBe("yes");
    expect(s.status).toBe("SETTLED");
  });
});
