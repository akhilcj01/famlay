/**
 * Bet lifecycle: create, pick (with live odds), user lines (propose / review / withdraw / counter),
 * settle (creator or group vote), disputes, void/reopen, and marking debts paid (with a 24h undo). Framework-free so the seed script and tests
 * can reuse it. Callers validate input shape (lib/validation.ts); this file enforces the rules.
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { awardBadges, awardBadgesFor, revokeUnearnedPaidBadges } from "./badges";
import { categoryForTemplate, isCategory } from "./categories";
import { formatAmerican, priceOutcomes } from "./odds/american";
import { liveMarket } from "./odds/live";
import { MARKET_ODDS_SOURCES, type BetInput, type Market, type MarketOddsSource, type Research } from "./odds/types";
import { settleMarket } from "./settle";
import { STAKES, countBase, formatStake, isCountStake, isStakeType, stakeTerms } from "./stakes";
import { randomCode, safeJson } from "./util";
import { tallyVotes, type VoteChoice } from "./votes";

export class BetError extends Error {}

type Db = PrismaClient | Prisma.TransactionClient;

export const MAX_MARKETS = 16;

export type CreateBetArgs = {
  creatorId: string;
  title: string;
  input: BetInput;
  markets: Market[];
  why: string[];
  research?: Research | null;
  source?: string;
  category?: string;
  stakeType: string;
  stakeAmount: number;
  vig?: number;
  groupId?: string | null;
  settleMode?: "CREATOR" | "VOTE";
  lineMode?: "OPEN" | "APPROVAL";
  createdAt?: Date;
};

/** Server-side pricing: never trust client odds; recompute from probabilities + vig. */
function price(outcomes: { prob: number }[], vig: number) {
  return priceOutcomes(
    outcomes.map((o) => o.prob),
    vig,
  );
}

/** Normalize a client-supplied odds source; anything unknown is "math". */
export function marketOddsSource(s: string | null | undefined): MarketOddsSource {
  return (MARKET_ODDS_SOURCES as readonly string[]).includes(s ?? "") ? (s as MarketOddsSource) : "math";
}

const touch = (db: Db, betId: string) => db.bet.update({ where: { id: betId }, data: { updatedAt: new Date() } });

export async function createBet(db: PrismaClient, a: CreateBetArgs) {
  if (!isStakeType(a.stakeType)) throw new BetError("Unknown stake type");
  if (!(a.stakeAmount > 0)) throw new BetError("Stake must be positive");
  // Count stakes (meals) are whole units; the odds set each side's count at pick time.
  if (isCountStake(a.stakeType)) a = { ...a, stakeAmount: countBase(a.stakeAmount) };
  const markets = a.markets.filter((m) => m.outcomes.length >= 2).slice(0, MAX_MARKETS);
  if (markets.length === 0) throw new BetError("Add at least one market with two sides");
  for (const m of markets) {
    const keys = new Set(m.outcomes.map((o, j) => o.key || `o${j}`));
    if (keys.size !== m.outcomes.length) throw new BetError(`Duplicate sides in “${m.label}”`);
  }
  if (a.groupId) {
    const member = await db.groupMember.findUnique({ where: { userId_groupId: { userId: a.creatorId, groupId: a.groupId } } });
    if (!member) throw new BetError("You're not in that group");
  }
  let slug = randomCode(7);
  while (await db.bet.findUnique({ where: { slug } })) slug = randomCode(7);
  const vig = a.vig ?? 0;
  const prompt = a.input.template === "ANY" ? a.input.prompt : null;
  const category =
    a.category && isCategory(a.category) && a.category !== "other"
      ? a.category
      : categoryForTemplate(a.input.template, `${a.title} ${prompt ?? ""} ${"activity" in a.input ? a.input.activity : ""}`);

  const usedKeys = new Set<string>();
  const bet = await db.bet.create({
    data: {
      slug,
      title: a.title.trim().slice(0, 120) || "Untitled bet",
      template: a.input.template,
      category,
      prompt,
      input: JSON.stringify(a.input),
      why: JSON.stringify(a.why.slice(0, 8)),
      research: a.research ? JSON.stringify(a.research) : null,
      source: a.source ?? "math",
      stakeType: a.stakeType,
      stakeAmount: a.stakeAmount,
      vig,
      settleMode: a.settleMode ?? "CREATOR",
      lineMode: a.lineMode ?? "APPROVAL",
      creatorId: a.creatorId,
      groupId: a.groupId || null,
      createdAt: a.createdAt,
      updatedAt: a.createdAt,
      markets: {
        create: markets.map((m, i) => {
          let key = m.key || `m${i}`;
          while (usedKeys.has(key)) key = `${key}_${i}`;
          usedKeys.add(key);
          const priced = price(m.outcomes, vig);
          const oddsSource = marketOddsSource(m.oddsSource);
          return {
            key,
            kind: m.kind,
            label: m.label.slice(0, 80),
            line: m.line ?? null,
            sort: i,
            oddsSource,
            // A line the creator set or edited by hand is theirs.
            setById: oddsSource === "user" ? a.creatorId : null,
            createdAt: a.createdAt,
            outcomes: {
              create: m.outcomes.map((o, j) => ({
                key: o.key || `o${j}`,
                label: o.label.slice(0, 60),
                modelProb: priced[j].prob,
                prob: priced[j].prob,
                odds: priced[j].odds,
                sort: j,
              })),
            },
          };
        }),
      },
    },
    include: { markets: { include: { outcomes: true } } },
  });
  // Opening tick for every outcome (start of the sparkline).
  await db.oddsTick.createMany({
    data: bet.markets.flatMap((m) => m.outcomes.map((o) => ({ marketId: m.id, outcomeId: o.id, prob: o.prob, odds: o.odds, createdAt: a.createdAt }))),
  });
  await db.activity.create({
    data: {
      type: "BET_CREATED",
      // Count stakes (meals) aren't a flat amount per pick; the odds set whole units per side (stakeTerms).
      text: `opened “${bet.title}” · ${isCountStake(bet.stakeType) ? "meals, whole units" : `${formatStake(bet.stakeAmount, bet.stakeType)} a pick`}`,
      userId: a.creatorId,
      betId: bet.id,
      groupId: bet.groupId,
      createdAt: a.createdAt,
    },
  });
  await awardBadges(db, a.creatorId, a.createdAt);
  return bet;
}

/** Re-price a market from model probability + pick flow, and record a tick if anything moved. */
export async function repriceMarket(db: Db, marketId: string, vig: number, at = new Date()) {
  const outcomes = await db.outcome.findMany({ where: { marketId }, orderBy: { sort: "asc" }, include: { _count: { select: { picks: true } } } });
  const live = liveMarket(
    outcomes.map((o) => o.modelProb),
    outcomes.map((o) => o._count.picks),
    vig,
  );
  for (let i = 0; i < outcomes.length; i++) {
    const o = outcomes[i];
    const n = live[i];
    if (Math.abs(n.prob - o.prob) < 1e-6 && n.odds === o.odds) continue;
    await db.outcome.update({ where: { id: o.id }, data: { prob: n.prob, odds: n.odds } });
    await db.oddsTick.create({ data: { marketId, outcomeId: o.id, prob: n.prob, odds: n.odds, createdAt: at } });
  }
}

export type PickArgs = { userId: string; outcomeId: string; localHour?: number; createdAt?: Date };

export async function placePick(db: PrismaClient, a: PickArgs) {
  const at = a.createdAt ?? new Date();
  const pick = await db.$transaction((tx) => placePickTx(tx, { ...a, createdAt: at }));
  await awardBadges(db, a.userId, at);
  return pick;
}

/**
 * The pick itself, inside the caller's transaction (placePick, or an invite hold being redeemed
 * together with its consume). Re-checks the bet is OPEN and the line is live. Badges are the
 * caller's job, after commit.
 */
export async function placePickTx(tx: Prisma.TransactionClient, a: PickArgs) {
  const at = a.createdAt ?? new Date();
  {
    const outcome = await tx.outcome.findUnique({
      where: { id: a.outcomeId },
      include: { market: { include: { bet: true } } },
    });
    if (!outcome) throw new BetError("That line no longer exists");
    const { market } = outcome;
    const bet = market.bet;
    if (bet.status !== "OPEN" || market.result) throw new BetError("This bet is closed");
    if (market.status !== "ACTIVE") throw new BetError("That line isn't live yet");
    const existing = await tx.pick.findUnique({ where: { userId_marketId: { userId: a.userId, marketId: market.id } } });
    if (existing) throw new BetError("You already locked in on this market");

    const pick = await tx.pick.create({
      data: {
        betId: bet.id,
        marketId: market.id,
        outcomeId: outcome.id,
        userId: a.userId,
        // What you put up at the locked price: the stake, or for count stakes the whole units the odds set.
        stake: stakeTerms(bet.stakeAmount, outcome.odds, bet.stakeType).risk,
        odds: outcome.odds, // locked at the live price you saw
        localHour: a.localHour ?? at.getHours(),
        createdAt: at,
      },
    });
    await repriceMarket(tx, market.id, bet.vig, at);
    if (bet.groupId) {
      await tx.groupMember.upsert({
        where: { userId_groupId: { userId: a.userId, groupId: bet.groupId } },
        create: { userId: a.userId, groupId: bet.groupId },
        update: {},
      });
    }
    await tx.activity.create({
      data: {
        type: "PICK",
        text: `locked ${outcome.label} ${formatAmerican(outcome.odds)} · ${market.label}`,
        userId: a.userId,
        betId: bet.id,
        groupId: bet.groupId,
        createdAt: at,
      },
    });
    await touch(tx, bet.id);
    return pick;
  }
}

// ---------------- Stake switch (creator, before anyone else picks) ----------------

export const STAKE_SWITCH_LOCKED = "A friend already picked, so the stake is set for this bet.";

/** May `viewerId` switch this bet's stake to points right now? Mirrors switchStakeToPoints' guard (UI only). */
export function canSwitchStakeToPoints(bet: { creatorId: string; status: string; stakeType: string }, viewerId: string | null | undefined, pickerIds: string[]): boolean {
  return !!viewerId && bet.creatorId === viewerId && bet.status === "OPEN" && bet.stakeType !== "POINTS" && pickerIds.every((id) => id === viewerId);
}

/**
 * Creator-only: switch a posted bet's stake to points (bragging rights). Only while the bet is open
 * and nobody but the creator has picked, so nobody locked in on terms that change under them. The
 * guard is part of the UPDATE itself (a conditional updateMany in a serializable transaction): a
 * friend's pick racing the switch either lands first (the switch is rejected) or reads the new stake.
 * The creator's own picks are re-staked at their locked odds. Writes a feed row.
 */
export async function switchStakeToPoints(db: PrismaClient, a: { betId: string; userId: string; at?: Date }) {
  const at = a.at ?? new Date();
  return db.$transaction(
    async (tx) => {
      const bet = await tx.bet.findUnique({ where: { id: a.betId }, select: { id: true, creatorId: true, status: true, stakeType: true, groupId: true } });
      if (!bet) throw new BetError("Bet not found");
      if (bet.creatorId !== a.userId) throw new BetError("Only the creator can change the stake");
      if (bet.status !== "OPEN") throw new BetError("This bet is closed");
      if (bet.stakeType === "POINTS") throw new BetError("This bet is already for points");
      const amount = STAKES.POINTS.defaultAmount;
      const updated = await tx.bet.updateMany({
        where: { id: bet.id, creatorId: a.userId, status: "OPEN", stakeType: bet.stakeType, picks: { none: { userId: { not: a.userId } } } },
        data: { stakeType: "POINTS", stakeAmount: amount, updatedAt: at },
      });
      if (updated.count !== 1) throw new BetError(STAKE_SWITCH_LOCKED);
      // Belt and braces: a friend's pick must not have slipped in (then the whole switch rolls back).
      if (await tx.pick.count({ where: { betId: bet.id, userId: { not: a.userId } } })) throw new BetError(STAKE_SWITCH_LOCKED);
      const mine = await tx.pick.findMany({ where: { betId: bet.id, userId: a.userId }, select: { id: true, odds: true } });
      for (const p of mine) await tx.pick.update({ where: { id: p.id }, data: { stake: stakeTerms(amount, p.odds, "POINTS").risk } });
      await tx.activity.create({
        data: { type: "STAKE_SWITCHED", text: "switched the stake to points", userId: a.userId, betId: bet.id, groupId: bet.groupId, createdAt: at },
      });
      return { stakeType: "POINTS" as const, stakeAmount: amount };
    },
    { isolationLevel: "Serializable" },
  );
}

// ---------------- User-proposed lines ----------------

export type LineArgs = { label: string; kind: string; line: number | null; outcomes: { label: string; prob: number }[] };

/** Statuses that no longer occupy a slot on the bet (and are hidden on the bet page). */
export const CLOSED_LINE_STATUSES = ["REJECTED", "WITHDRAWN"];

/** Who may approve, reject or counter a proposed line. */
const canReviewLines = (bet: { creatorId: string }, userId: string) => bet.creatorId === userId;

/**
 * Validate and insert a user line. Shared by proposeLine and counterLine so a counter goes
 * through exactly the same checks as a fresh proposal. Runs inside the caller's transaction.
 */
async function insertLine(
  db: Db,
  bet: { id: string; title: string; status: string; creatorId: string; lineMode: string; vig: number; groupId: string | null },
  userId: string,
  a: LineArgs,
) {
  if (bet.status !== "OPEN") throw new BetError("This bet is closed");
  const live = await db.market.count({ where: { betId: bet.id, status: { notIn: CLOSED_LINE_STATUSES } } });
  if (live >= MAX_MARKETS) throw new BetError("This bet already has the max number of lines");
  const labels = a.outcomes.map((o) => o.label.trim().toLowerCase());
  if (new Set(labels).size !== labels.length) throw new BetError("Sides need different labels");
  const pending = await db.market.count({ where: { betId: bet.id, proposerId: userId, status: "PROPOSED" } });
  if (pending >= 3) throw new BetError("You already have 3 lines waiting on approval");

  const isCreator = bet.creatorId === userId;
  const status = isCreator || bet.lineMode === "OPEN" ? "ACTIVE" : "PROPOSED";
  const priced = price(a.outcomes, bet.vig);
  const keyFor = (label: string, j: number) => {
    const l = label.trim().toLowerCase();
    if (a.kind === "total") return l.startsWith("over") ? "over" : l.startsWith("under") ? "under" : `o${j}`;
    if (l === "yes" || l === "no") return l;
    return `o${j}`;
  };
  const keys = a.outcomes.map((o, j) => keyFor(o.label, j));
  const unique = new Set(keys).size === keys.length;
  const sort = 100 + (await db.market.count({ where: { betId: bet.id } }));
  const market = await db.market.create({
    data: {
      betId: bet.id,
      key: `u_${randomCode(6)}`,
      kind: a.kind === "moneyline" ? "moneyline" : a.kind === "total" ? "total" : "prop",
      label: a.label.slice(0, 80),
      line: a.kind === "total" ? a.line : null,
      sort,
      status,
      proposerId: userId,
      // Proposed, accepted and countered lines are user-set: the proposer owns the price.
      oddsSource: "user",
      setById: userId,
      outcomes: {
        create: a.outcomes.map((o, j) => ({
          key: unique ? keys[j] : `o${j}`,
          label: o.label.slice(0, 60),
          modelProb: priced[j].prob,
          prob: priced[j].prob,
          odds: priced[j].odds,
          sort: j,
        })),
      },
    },
    include: { outcomes: true },
  });
  if (status === "ACTIVE") {
    await db.oddsTick.createMany({ data: market.outcomes.map((o) => ({ marketId: market.id, outcomeId: o.id, prob: o.prob, odds: o.odds })) });
  }
  return { market, isCreator };
}

export async function proposeLine(db: PrismaClient, a: LineArgs & { userId: string; betId: string }) {
  const bet = await db.bet.findUnique({ where: { id: a.betId } });
  if (!bet) throw new BetError("Bet not found");
  const { market, isCreator } = await insertLine(db, bet, a.userId, a);
  const status = market.status;
  await db.activity.create({
    data: {
      type: status === "ACTIVE" ? "LINE_ADDED" : "LINE_PROPOSED",
      text: `${status === "ACTIVE" ? "added a line" : "proposed a line"}: ${market.label} on “${bet.title}”`,
      userId: a.userId,
      betId: bet.id,
      groupId: bet.groupId,
    },
  });
  await touch(db, bet.id);
  if (status === "ACTIVE" && !isCreator) await awardBadges(db, a.userId);
  return market;
}

export async function reviewLine(db: PrismaClient, a: { userId: string; marketId: string; approve: boolean }) {
  const market = await db.market.findUnique({ where: { id: a.marketId }, include: { bet: true, outcomes: true } });
  if (!market) throw new BetError("Line not found");
  if (!canReviewLines(market.bet, a.userId)) throw new BetError("Only the creator can review lines");
  if (market.status === "WITHDRAWN") throw new BetError("That line was withdrawn");
  if (market.status !== "PROPOSED") throw new BetError("Already reviewed");
  if (market.bet.status !== "OPEN") throw new BetError("This bet is closed");
  await db.market.update({ where: { id: market.id }, data: { status: a.approve ? "ACTIVE" : "REJECTED" } });
  if (a.approve) {
    await db.oddsTick.createMany({ data: market.outcomes.map((o) => ({ marketId: market.id, outcomeId: o.id, prob: o.prob, odds: o.odds })) });
    await db.activity.create({
      data: { type: "LINE_ADDED", text: `approved a line: ${market.label}`, userId: a.userId, betId: market.betId, groupId: market.bet.groupId },
    });
    if (market.proposerId) await awardBadges(db, market.proposerId);
  }
  await touch(db, market.betId);
}

/** The proposer pulls their own line back while it's still waiting on review. */
export async function withdrawLine(db: PrismaClient, a: { userId: string; marketId: string }) {
  await db.$transaction(async (tx) => {
    const market = await tx.market.findUnique({ where: { id: a.marketId }, include: { bet: true } });
    if (!market) throw new BetError("Line not found");
    if (market.proposerId !== a.userId) throw new BetError("Only the person who proposed this line can withdraw it");
    if (market.status !== "PROPOSED") throw new BetError("This line was already reviewed");
    // Conditional update so a concurrent approve/reject can't be overwritten.
    const { count } = await tx.market.updateMany({ where: { id: market.id, status: "PROPOSED" }, data: { status: "WITHDRAWN" } });
    if (count !== 1) throw new BetError("This line was already reviewed");
    await tx.activity.create({
      data: { type: "LINE_WITHDRAWN", text: `withdrew a line: ${market.label} on “${market.bet.title}”`, userId: a.userId, betId: market.betId, groupId: market.bet.groupId },
    });
    await touch(tx, market.betId);
  });
}

/**
 * Counter a pending line: reject it and post a revised version, atomically. Only someone who can
 * review lines (the creator) can counter. The new line goes through the same checks as
 * proposeLine; since the creator's own lines go live instantly, so does the counter.
 */
export async function counterLine(db: PrismaClient, a: LineArgs & { userId: string; marketId: string }) {
  return db.$transaction(async (tx) => {
    const original = await tx.market.findUnique({ where: { id: a.marketId }, include: { bet: true, proposer: { select: { username: true } } } });
    if (!original) throw new BetError("Line not found");
    if (!canReviewLines(original.bet, a.userId)) throw new BetError("Only the creator can counter a line");
    if (original.status === "WITHDRAWN") throw new BetError("That line was withdrawn");
    if (original.status !== "PROPOSED") throw new BetError("Already reviewed");
    const { count } = await tx.market.updateMany({ where: { id: original.id, status: "PROPOSED" }, data: { status: "REJECTED" } });
    if (count !== 1) throw new BetError("Already reviewed");
    const { market } = await insertLine(tx, original.bet, a.userId, a);
    await tx.activity.create({
      data: {
        type: "LINE_COUNTERED",
        text: `countered ${original.proposer ? `${original.proposer.username}’s line` : "a line"} on “${original.bet.title}”: ${market.label}`,
        userId: a.userId,
        betId: original.betId,
        groupId: original.bet.groupId,
      },
    });
    await touch(tx, original.betId);
    return market;
  });
}

// ---------------- Settlement ----------------

const betWithBook = { markets: { include: { outcomes: true, picks: { include: { outcome: true } } } } } as const;
type BetWithBook = Prisma.BetGetPayload<{ include: typeof betWithBook }>;

export function participantsOf(bet: { creatorId: string; markets: { status?: string; picks: { userId: string }[] }[] }): string[] {
  const ids = new Set<string>([bet.creatorId]);
  for (const m of bet.markets) for (const p of m.picks) ids.add(p.userId);
  return [...ids];
}

/** Validate a results map against the bet's live markets. results: marketId -> outcome key | "PUSH". */
function checkResults(bet: BetWithBook, results: Record<string, string>) {
  for (const m of bet.markets) {
    if (m.status !== "ACTIVE") continue;
    const r = results[m.id];
    if (!r) throw new BetError(`Pick a result for “${m.label}”`);
    if (r !== "PUSH" && !m.outcomes.some((o) => o.key === r)) throw new BetError("Invalid result");
  }
}

/** The results map as it stands on a settled bet (its live markets). */
function sameResults(bet: BetWithBook, results: Record<string, string>) {
  const live = bet.markets.filter((m) => m.status === "ACTIVE");
  return live.length > 0 && live.every((m) => m.result != null && m.result === results[m.id]);
}

/**
 * Take the bet's write lock before reading anything, so settles, votes, reopens and voids on one bet
 * run one at a time: a row lock on Postgres, the database write lock on SQLite. The guard is part of
 * the UPDATE (status in `statuses`), so a second settle sees count 0 and becomes a no-op / error.
 */
async function lockBet(tx: Prisma.TransactionClient, betId: string, statuses: string[], at: Date) {
  const { count } = await tx.bet.updateMany({ where: { id: betId, status: { in: statuses } }, data: { updatedAt: at } });
  return count === 1;
}

/**
 * Settle every live market inside the caller's transaction (the bet is already locked and OPEN).
 * Each market settles to exactly one of its own outcomes (by outcome id) or void; a pick is WIN only
 * when its outcomeId is that outcome. Debts are netted per pair across the bet's markets into one
 * Transfer per debtor/creditor. Returns the participants (for badges after commit).
 */
async function applySettlementTx(
  tx: Prisma.TransactionClient,
  bet: BetWithBook,
  results: Record<string, string>,
  actorId: string,
  at: Date,
  how: string,
  opts: { clearDispute?: boolean } = {},
) {
  checkResults(bet, results);
  const whole = isCountStake(bet.stakeType);
  // Unordered pair -> signed amount (positive: lo owes hi).
  const owe = new Map<string, number>();
  for (const m of bet.markets) {
    if (m.status !== "ACTIVE") {
      if (m.status === "PROPOSED") await tx.market.update({ where: { id: m.id }, data: { status: "REJECTED" } });
      continue;
    }
    const r = results[m.id];
    const win = r === "PUSH" ? null : m.outcomes.filter((o) => o.key === r);
    if (win && win.length !== 1) throw new BetError("Invalid result");
    const own = new Set(m.outcomes.map((o) => o.id));
    if (m.picks.some((p) => !own.has(p.outcomeId))) throw new BetError("A pick doesn't belong to its line; refresh and try again");
    const s = settleMarket(
      m.picks.map((p) => {
        // Compared by outcome id within this market only, never by key across markets.
        const base = { pickId: p.id, userId: p.userId, outcomeKey: p.outcomeId, stake: p.stake, odds: p.odds };
        if (!whole) return base;
        // Whole units from the locked odds (also fixes picks locked before count stakes were whole).
        const t = stakeTerms(bet.stakeAmount, p.odds, bet.stakeType);
        return { ...base, stake: t.risk, toWin: t.win };
      }),
      win ? win[0].id : null,
      { whole },
    );
    await tx.market.update({ where: { id: m.id }, data: { result: r } });
    for (const res of s.results) await tx.pick.update({ where: { id: res.pickId }, data: { result: res.result, net: res.net, settledAt: at } });
    for (const t of s.transfers) {
      if (t.from === t.to) continue;
      const [lo, hi] = t.from < t.to ? [t.from, t.to] : [t.to, t.from];
      const k = `${lo}|${hi}`;
      owe.set(k, (owe.get(k) ?? 0) + (t.from === lo ? t.amount : -t.amount));
    }
  }
  // Nothing from an earlier settle may survive (reopen clears them; this is belt and braces).
  await tx.transfer.deleteMany({ where: { betId: bet.id, paidAt: null } });
  let moved = 0;
  for (const [k, v] of owe) {
    const amount = Math.round(Math.abs(v) * 100) / 100;
    if (amount <= 0) continue;
    const [lo, hi] = k.split("|");
    const [fromId, toId] = v > 0 ? [lo, hi] : [hi, lo];
    moved += amount;
    await tx.transfer.create({ data: { betId: bet.id, fromId, toId, amount, stakeType: bet.stakeType, createdAt: at } });
  }
  await tx.bet.update({
    where: { id: bet.id },
    data: { status: "SETTLED", settledAt: at, updatedAt: at, ...(opts.clearDispute ? { disputed: false } : {}) },
  });
  // Any other proposal still open is moot now.
  await tx.settleProposal.updateMany({ where: { betId: bet.id, status: "OPEN" }, data: { status: "WITHDRAWN", closedAt: at } });
  await tx.activity.create({
    data: {
      type: "SETTLED",
      text: `${how} “${bet.title}”${moved > 0 ? ` · ${formatStake(moved, bet.stakeType)} changed hands` : ""}`,
      userId: actorId,
      betId: bet.id,
      groupId: bet.groupId,
      createdAt: at,
    },
  });
  return participantsOf(bet);
}

async function loadBook(db: Db, betId: string) {
  const bet = await db.bet.findUnique({ where: { id: betId }, include: betWithBook });
  if (!bet) throw new BetError("Bet not found");
  return bet;
}

/**
 * Creator settles directly (settleMode CREATOR). Atomic and idempotent: the OPEN -> SETTLED guard is
 * taken first inside one transaction, so a double tap or a concurrent request settles once. Repeating
 * the same result on a settled bet is a no-op; a different one is "Already settled" (reopen first).
 */
export async function settleBet(db: PrismaClient, a: { userId: string; betId: string; results: Record<string, string>; at?: Date }) {
  const at = a.at ?? new Date();
  const settled = await db.$transaction(async (tx) => {
    const open = await lockBet(tx, a.betId, ["OPEN"], at);
    const bet = await loadBook(tx, a.betId);
    if (bet.creatorId !== a.userId) throw new BetError("Only the creator can settle");
    if (bet.settleMode === "VOTE") throw new BetError("This bet settles by group vote — propose the result instead");
    if (!open) {
      if (bet.status === "SETTLED" && sameResults(bet, a.results)) return null; // double submit
      throw new BetError("Already settled");
    }
    return applySettlementTx(tx, bet, a.results, a.userId, at, "settled");
  });
  if (settled) await awardBadgesFor(db, settled, at);
}

/**
 * Group vote: a participant proposes the results; the proposer's vote counts as a confirm. One open
 * proposal per bet (checked under the bet's lock); the same person re-sending the same result is a no-op.
 */
export async function proposeSettlement(db: PrismaClient, a: { userId: string; betId: string; results: Record<string, string>; at?: Date }) {
  const at = a.at ?? new Date();
  const out = await db.$transaction(async (tx) => {
    const open = await lockBet(tx, a.betId, ["OPEN"], at);
    const bet = await loadBook(tx, a.betId);
    if (!open) throw new BetError("Already settled");
    if (bet.settleMode !== "VOTE") throw new BetError("Only the creator settles this bet");
    const participants = participantsOf(bet);
    if (!participants.includes(a.userId)) throw new BetError("Only people with a pick can propose the result");
    checkResults(bet, a.results);
    const pending = await tx.settleProposal.findFirst({ where: { betId: bet.id, status: "OPEN" } });
    if (pending) {
      const same = pending.proposerId === a.userId && JSON.stringify(sortKeys(safeJson<Record<string, string>>(pending.results, {}))) === JSON.stringify(sortKeys(a.results));
      if (same) return { status: "OPEN" as const, settled: null }; // double submit
      throw new BetError("A result is already up for a vote");
    }
    const proposal = await tx.settleProposal.create({
      data: { betId: bet.id, proposerId: a.userId, results: JSON.stringify(a.results), createdAt: at, votes: { create: { userId: a.userId, vote: "CONFIRM", createdAt: at } } },
    });
    await tx.activity.create({
      data: { type: "PROPOSAL", text: `proposed the result for “${bet.title}” — vote to confirm`, userId: a.userId, betId: bet.id, groupId: bet.groupId, createdAt: at },
    });
    return resolveProposalTx(tx, proposal.id, at);
  });
  if (out.settled) await awardBadgesFor(db, out.settled, at);
  return out.status;
}

const sortKeys = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));

/** Does a proposal still name exactly one result for every live market on the bet? */
function proposalFits(bet: BetWithBook, results: Record<string, string>) {
  try {
    checkResults(bet, results);
    return true;
  } catch {
    return false;
  }
}

/**
 * One vote per person per proposal (a changed vote replaces the old one). Runs under the bet's lock,
 * so concurrent confirms can't both settle. Votes on a closed proposal, or on a bet that isn't open,
 * are refused. A proposal whose lines changed under it is withdrawn instead of settling stale results.
 */
export async function castVote(db: PrismaClient, a: { userId: string; proposalId: string; vote: VoteChoice; reason?: string; at?: Date }) {
  const at = a.at ?? new Date();
  const head = await db.settleProposal.findUnique({ where: { id: a.proposalId }, select: { betId: true } });
  if (!head) throw new BetError("Vote not found");
  const out = await db.$transaction(async (tx) => {
    await lockBet(tx, head.betId, ["OPEN"], at);
    const proposal = await tx.settleProposal.findUnique({ where: { id: a.proposalId }, include: { votes: true, bet: { include: betWithBook } } });
    if (!proposal) throw new BetError("Vote not found");
    const bet = proposal.bet;
    if (proposal.status !== "OPEN" || bet.status !== "OPEN") throw new BetError("This vote is closed");
    if (!participantsOf(bet).includes(a.userId)) throw new BetError("Only people with a pick can vote");
    if (!proposalFits(bet, safeJson<Record<string, string>>(proposal.results, {}))) {
      await tx.settleProposal.update({ where: { id: proposal.id }, data: { status: "WITHDRAWN", closedAt: at } });
      return { status: "STALE" as const, settled: null };
    }
    const prior = proposal.votes.find((v) => v.userId === a.userId);
    await tx.settleVote.upsert({
      where: { proposalId_userId: { proposalId: proposal.id, userId: a.userId } },
      create: { proposalId: proposal.id, userId: a.userId, vote: a.vote, reason: a.reason || null, createdAt: at },
      update: { vote: a.vote, reason: a.reason || null, createdAt: at },
    });
    if (prior?.vote !== a.vote) {
      if (a.vote === "DISPUTE") {
        await tx.bet.update({ where: { id: bet.id }, data: { disputed: true } });
        await tx.activity.create({
          data: { type: "DISPUTE", text: `disputed the result of “${bet.title}”${a.reason ? `: ${a.reason}` : ""}`, userId: a.userId, betId: bet.id, groupId: bet.groupId, createdAt: at },
        });
      } else {
        await tx.activity.create({ data: { type: "VOTE", text: `confirmed the result of “${bet.title}”`, userId: a.userId, betId: bet.id, groupId: bet.groupId, createdAt: at } });
      }
    }
    return resolveProposalTx(tx, proposal.id, at);
  });
  if (out.status === "STALE") throw new BetError("The lines changed since this result was proposed. Propose it again.");
  if (out.settled) await awardBadgesFor(db, out.settled, at);
  return out.status;
}

/** Tally an open proposal under the bet's lock: settle on a strict majority, reject once it can't reach one. */
async function resolveProposalTx(tx: Prisma.TransactionClient, proposalId: string, at: Date) {
  const proposal = await tx.settleProposal.findUnique({ where: { id: proposalId }, include: { votes: true, bet: { include: betWithBook } } });
  if (!proposal || proposal.status !== "OPEN") return { status: (proposal?.status ?? "OPEN") as "OPEN" | "ACCEPTED" | "REJECTED", settled: null };
  const tally = tallyVotes(
    participantsOf(proposal.bet),
    proposal.votes.map((v) => ({ userId: v.userId, vote: v.vote as VoteChoice })),
  );
  if (tally.status === "ACCEPTED") {
    const claimed = await tx.settleProposal.updateMany({ where: { id: proposal.id, status: "OPEN" }, data: { status: "ACCEPTED", closedAt: at } });
    if (claimed.count !== 1 || proposal.bet.status !== "OPEN") throw new BetError("This vote is closed");
    const settled = await applySettlementTx(tx, proposal.bet, safeJson<Record<string, string>>(proposal.results, {}), proposal.proposerId, at, "group-settled", {
      clearDispute: true,
    });
    return { status: tally.status, settled };
  }
  if (tally.status === "REJECTED") {
    await tx.settleProposal.update({ where: { id: proposal.id }, data: { status: "REJECTED", closedAt: at } });
    await tx.bet.update({ where: { id: proposal.betId }, data: { disputed: true, updatedAt: at } });
  }
  return { status: tally.status, settled: null };
}

/** Flag a result as disputed (any participant). It's a visible social flag; the creator can reopen. */
export async function flagDispute(db: PrismaClient, a: { userId: string; betId: string; reason?: string }) {
  const bet = await loadBook(db, a.betId);
  if (!participantsOf(bet).includes(a.userId)) throw new BetError("Only people with a pick can dispute");
  if (bet.status === "VOID") throw new BetError("This bet was voided");
  await db.bet.update({ where: { id: bet.id }, data: { disputed: true, updatedAt: new Date() } });
  await db.activity.create({
    data: { type: "DISPUTE", text: `flagged “${bet.title}” as disputed${a.reason ? `: ${a.reason}` : ""}`, userId: a.userId, betId: bet.id, groupId: bet.groupId },
  });
}

export async function clearDispute(db: PrismaClient, a: { userId: string; betId: string }) {
  const bet = await db.bet.findUnique({ where: { id: a.betId } });
  if (!bet) throw new BetError("Bet not found");
  if (bet.creatorId !== a.userId) throw new BetError("Only the creator can clear a dispute");
  await db.bet.update({ where: { id: bet.id }, data: { disputed: false, updatedAt: new Date() } });
  await db.activity.create({ data: { type: "SETTLED", text: `stood by the result of “${bet.title}”`, userId: a.userId, betId: bet.id, groupId: bet.groupId } });
}

/**
 * Creator reopens a settled bet (e.g. after a dispute). Blocked once any debt is marked paid. The
 * SETTLED -> OPEN guard (no paid debt) is the UPDATE itself, and everything the settle wrote (IOUs,
 * pick results, market results) is cleared in the same transaction, so a re-settle starts clean.
 */
export async function reopenBet(db: PrismaClient, a: { userId: string; betId: string; at?: Date }) {
  const at = a.at ?? new Date();
  await db.$transaction(async (tx) => {
    const { count } = await tx.bet.updateMany({
      where: { id: a.betId, creatorId: a.userId, status: "SETTLED", transfers: { none: { paidAt: { not: null } } } },
      data: { status: "OPEN", settledAt: null, disputed: false, updatedAt: at },
    });
    const bet = await tx.bet.findUnique({ where: { id: a.betId }, include: { transfers: true } });
    if (!bet) throw new BetError("Bet not found");
    if (count !== 1) {
      if (bet.creatorId !== a.userId) throw new BetError("Only the creator can reopen");
      if (bet.status !== "SETTLED") throw new BetError("Only settled bets can be reopened");
      throw new BetError("Someone already paid up on this bet, so it can't be reopened");
    }
    await tx.transfer.deleteMany({ where: { betId: bet.id } });
    await tx.pick.updateMany({ where: { betId: bet.id }, data: { result: "PENDING", net: 0, settledAt: null } });
    await tx.market.updateMany({ where: { betId: bet.id }, data: { result: null } });
    await tx.settleProposal.updateMany({ where: { betId: bet.id, status: "OPEN" }, data: { status: "WITHDRAWN", closedAt: at } });
    await tx.activity.create({ data: { type: "SETTLED", text: `reopened “${bet.title}” to re-settle`, userId: a.userId, betId: bet.id, groupId: bet.groupId, createdAt: at } });
  });
}

export async function voidBet(db: PrismaClient, a: { userId: string; betId: string }) {
  const now = new Date();
  await db.$transaction(async (tx) => {
    // Guarded like a settle: only an OPEN bet voids, so a void racing a settle can't half-apply.
    const { count } = await tx.bet.updateMany({ where: { id: a.betId, creatorId: a.userId, status: "OPEN" }, data: { status: "VOID", settledAt: now, updatedAt: now } });
    const bet = await tx.bet.findUnique({ where: { id: a.betId } });
    if (!bet) throw new BetError("Bet not found");
    if (count !== 1) {
      if (bet.creatorId !== a.userId) throw new BetError("Only the creator can void");
      throw new BetError("Already closed");
    }
    await tx.transfer.deleteMany({ where: { betId: bet.id, paidAt: null } });
    await tx.pick.updateMany({ where: { betId: bet.id }, data: { result: "PUSH", net: 0, settledAt: now } });
    await tx.market.updateMany({ where: { betId: bet.id }, data: { result: "PUSH" } });
    await tx.settleProposal.updateMany({ where: { betId: bet.id, status: "OPEN" }, data: { status: "WITHDRAWN", closedAt: now } });
    await tx.activity.create({ data: { type: "SETTLED", text: `voided “${bet.title}”`, userId: a.userId, betId: bet.id, groupId: bet.groupId, createdAt: now } });
  });
}

// ---------------- Settling up debts ----------------

/** Either side of a debt can mark it paid / settled up. */
export async function markPaid(db: PrismaClient, a: { userId: string; transferIds: string[]; at?: Date }) {
  const at = a.at ?? new Date();
  const ts = await db.transfer.findMany({ where: { id: { in: a.transferIds } }, include: { from: true, to: true } });
  if (ts.length !== new Set(a.transferIds).size) throw new BetError("Debt not found");
  if (ts.some((t) => t.fromId !== a.userId && t.toId !== a.userId)) throw new BetError("That's not your debt to settle");
  const open = ts.filter((t) => !t.paidAt);
  if (!open.length) return 0;
  await db.transfer.updateMany({ where: { id: { in: open.map((t) => t.id) } }, data: { paidAt: at, paidById: a.userId } });
  // One feed item per counterparty + stake type.
  const groups = new Map<string, { other: string; stakeType: string; amount: number; iOwed: boolean; betId: string }>();
  for (const t of open) {
    const iOwed = t.fromId === a.userId;
    const other = iOwed ? t.to.username : t.from.username;
    const k = `${other}|${t.stakeType}|${iOwed}`;
    const g = groups.get(k) ?? { other, stakeType: t.stakeType, amount: 0, iOwed, betId: t.betId };
    g.amount += t.amount;
    groups.set(k, g);
  }
  for (const g of groups.values()) {
    await db.activity.create({
      data: {
        type: "PAID",
        text: g.iOwed ? `paid ${g.other} ${formatStake(g.amount, g.stakeType)} · settled up` : `got paid ${formatStake(g.amount, g.stakeType)} by ${g.other} · settled up`,
        userId: a.userId,
        createdAt: at,
        betId: open.length === 1 ? g.betId : null,
      },
    });
  }
  for (const betId of new Set(open.map((t) => t.betId))) await touch(db, betId);
  await awardBadgesFor(db, new Set(open.map((t) => t.fromId)), at);
  return open.length;
}

/** How long the person who marked a debt paid can take it back. */
export const UNMARK_PAID_WINDOW_MS = 24 * 60 * 60 * 1000;

/** True when `userId` marked this debt paid and is still inside the undo window. */
export function canUnmarkPaid(t: { paidAt: Date | null; paidById: string | null }, userId: string | null | undefined, now = new Date()) {
  if (!userId || !t.paidAt || t.paidById !== userId) return false;
  return now.getTime() - t.paidAt.getTime() <= UNMARK_PAID_WINDOW_MS;
}

/** "Not settled?": the marker undoes a mark-paid within 24h; the debts are open again, and badges those marks unlocked are revoked if no longer earned. */
export async function unmarkPaid(db: PrismaClient, a: { userId: string; transferIds: string[]; now?: Date }) {
  const now = a.now ?? new Date();
  const ids = [...new Set(a.transferIds)];
  return db.$transaction(async (tx) => {
    const ts = await tx.transfer.findMany({ where: { id: { in: ids } }, include: { from: true, to: true } });
    if (ts.length !== ids.length) throw new BetError("Debt not found");
    if (ts.some((t) => !t.paidAt)) throw new BetError("That debt isn't marked paid");
    if (ts.some((t) => t.paidById !== a.userId)) throw new BetError("Only the person who marked it paid can undo it");
    if (ts.some((t) => !canUnmarkPaid(t, a.userId, now))) throw new BetError("It's been more than 24 hours, so this can't be undone");
    const cutoff = new Date(now.getTime() - UNMARK_PAID_WINDOW_MS);
    const { count } = await tx.transfer.updateMany({
      where: { id: { in: ids }, paidById: a.userId, paidAt: { gte: cutoff } },
      data: { paidAt: null, paidById: null },
    });
    if (count !== ids.length) throw new BetError("That debt changed. Refresh and try again.");
    const groups = new Map<string, { other: string; stakeType: string; amount: number; iOwed: boolean; betId: string }>();
    for (const t of ts) {
      const iOwed = t.fromId === a.userId;
      const other = iOwed ? t.to.username : t.from.username;
      const k = `${other}|${t.stakeType}|${iOwed}`;
      const g = groups.get(k) ?? { other, stakeType: t.stakeType, amount: 0, iOwed, betId: t.betId };
      g.amount += t.amount;
      groups.set(k, g);
    }
    for (const g of groups.values()) {
      await tx.activity.create({
        data: {
          type: "UNPAID",
          text: g.iOwed
            ? `unmarked paid: still owes ${g.other} ${formatStake(g.amount, g.stakeType)}`
            : `unmarked paid: ${g.other} still owes ${formatStake(g.amount, g.stakeType)}`,
          userId: a.userId,
          createdAt: now,
          betId: ts.length === 1 ? g.betId : null,
        },
      });
    }
    for (const betId of new Set(ts.map((t) => t.betId))) await touch(tx, betId);
    // Badges these marks unlocked (Settle-Up Saint) go back if they're no longer earned.
    const undone = new Map<string, Date[]>();
    for (const t of ts) undone.set(t.fromId, [...(undone.get(t.fromId) ?? []), t.paidAt!]);
    await revokeUnearnedPaidBadges(tx, undone);
    return count;
  });
}
