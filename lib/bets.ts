/**
 * Bet lifecycle: create, pick (with live odds), user lines (propose / review / withdraw / counter),
 * parlays built on a posted bet, live updates that re-price the open lines, settle (creator or group vote), disputes, void/reopen, and marking debts paid (with a 24h undo). Framework-free so the seed script and tests
 * can reuse it. Callers validate input shape (lib/validation.ts); this file enforces the rules.
 */
import { americanToDecimal, formatAmericanDisplay } from "./odds/american";
import type { Prisma, PrismaClient } from "@prisma/client";
import { awardBadges, awardBadgesFor, revokeUnearnedPaidBadges } from "./badges";
import { categoryForTemplate, isCategory } from "./categories";
import { formatAmerican, priceOutcomes } from "./odds/american";
import { isFixedLine, liveMarket } from "./odds/live";
import { resultsFromScore } from "./sports/settle-score";
import { LIVE_MOVE_EPS, clampNormalize, MAX_LINE_UPDATES, cleanUpdateText, mainSides, mathReprice, type LiveInput, type LiveMarket, type LiveReprice } from "./live-math";
import { PARLAY_MAX_LEGS, PARLAY_MIN_LEGS, PARLAY_NO, PARLAY_NO_LABEL, PARLAY_YES, PARLAY_YES_LABEL, legSetKey, parlayLabel, parlayProb, parlayResult, parseLegs, validLegs, type ParlayLeg } from "./parlay";
import { precheckRefusal } from "./ai/behavior";
import { MARKET_ODDS_SOURCES, type BetInput, type Market, type MarketOddsSource, type Research } from "./odds/types";
import { settleMarket } from "./settle";
import { decodeRef, type PreGame } from "./sports/game";
import { STAKES, countBase, formatStake, isCountStake, isCustomStake, isStakeType, stakeLabelFor, stakeTerms } from "./stakes";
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
  /** CUSTOM stakes only: what the loser owes ("wash the car"). Required there, ignored for every other type. */
  stakeLabel?: string | null;
  /** Everything the creator said or typed (no cut). Private; read only by the live-update re-pricer. */
  context?: string | null;
  /** A real game this bet follows (lib/sports/game.ts encodeRef). */
  gameRef?: string | null;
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
  // A custom stake is its text, once: the amount is always 1 and a label on any other type is dropped.
  const stakeLabel = stakeLabelFor(a.stakeType, a.stakeLabel);
  if (isCustomStake(a.stakeType)) {
    if (!stakeLabel) throw new BetError("Say what you're playing for (2 to 60 characters)");
    a = { ...a, stakeAmount: 1 };
  }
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

  // Keys are settled first (a repeat gets a suffix), so a parlay's legs can point at the final ones.
  const usedKeys = new Set<string>();
  const finalKeys = markets.map((m, i) => {
    let key = m.key || `m${i}`;
    while (usedKeys.has(key)) key = `${key}_${i}`;
    usedKeys.add(key);
    return key;
  });
  const outcomeKeys = markets.map((m) => m.outcomes.map((o, j) => o.key || `o${j}`));
  /** A creation-time parlay's legs, re-pointed at the final keys. Null (a plain hand-settled line) unless every leg checks out. */
  const legsFor = (m: Market, i: number): ParlayLeg[] | null => {
    const legs = parseLegs(m.legs ?? null);
    if (!legs || !outcomeKeys[i].includes(PARLAY_YES) || !outcomeKeys[i].includes(PARLAY_NO) || outcomeKeys[i].length !== 2) return null;
    const mapped: ParlayLeg[] = [];
    for (const l of legs) {
      const j = markets.findIndex((x, k) => k !== i && !x.legs?.length && (x.key || `m${k}`) === l.key);
      if (j < 0) return null;
      mapped.push({ key: finalKeys[j], outcome: l.outcome });
    }
    const pool = markets.map((x, k) => ({ key: finalKeys[k], outcomeKeys: outcomeKeys[k] })).filter((_, k) => k !== i && !markets[k].legs?.length);
    return validLegs(mapped, pool) ? mapped : null;
  };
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
      stakeLabel,
      context: a.context?.trim().slice(0, 20000) || null,
      gameRef: a.gameRef && decodeRef(a.gameRef) ? a.gameRef : null,
      vig,
      settleMode: a.settleMode ?? "CREATOR",
      lineMode: a.lineMode ?? "APPROVAL",
      creatorId: a.creatorId,
      groupId: a.groupId || null,
      createdAt: a.createdAt,
      updatedAt: a.createdAt,
      markets: {
        create: markets.map((m, i) => {
          const key = finalKeys[i];
          const priced = price(m.outcomes, vig);
          const oddsSource = marketOddsSource(m.oddsSource);
          const legs = legsFor(m, i);
          return {
            key,
            kind: m.kind,
            label: m.label.slice(0, 80),
            line: m.line ?? null,
            sort: i,
            oddsSource,
            // A line the creator set or edited by hand is theirs.
            setById: oddsSource === "user" ? a.creatorId : null,
            // Fixed price (voice-created or hand-set): picks never move it.
            // A parlay's price is the product of its legs, never the pick flow on it.
            fixed: isFixedLine({ fixed: m.fixed, oddsSource }) || !!legs,
            legs: legs ? JSON.stringify(legs) : null,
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
      // A custom stake's text is stake information (private like amounts): it never goes in feed text.
      text: `opened “${bet.title}” · ${isCustomStake(bet.stakeType) ? "playing for a favor" : isCountStake(bet.stakeType) ? "meals, whole units" : `${formatStake(bet.stakeAmount, bet.stakeType)} a pick`}`,
      userId: a.creatorId,
      betId: bet.id,
      groupId: bet.groupId,
      createdAt: a.createdAt,
    },
  });
  await awardBadges(db, a.creatorId, a.createdAt);
  return bet;
}

/**
 * Re-price a market from model probability + pick flow, and record a tick if anything moved.
 * A fixed line (isFixedLine: voice-created, user-set, proposed) is left alone: its price, its
 * locked odds and its tick history stay at what the person who set it posted.
 */
export async function repriceMarket(db: Db, marketId: string, vig: number, at = new Date()) {
  const market = await db.market.findUnique({ where: { id: marketId }, select: { fixed: true, oddsSource: true, proposerId: true } });
  if (!market || isFixedLine(market)) return;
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

export type PickArgs = {
  userId: string;
  outcomeId: string;
  localHour?: number;
  createdAt?: Date;
  /** The price the person was looking at when they tapped. A line that has since moved against them is refused. */
  seenOdds?: number;
};

/** Raised when the price moved against the picker between seeing it and locking it. */
export class LineMovedError extends BetError {}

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
    // Lines on real games move by themselves. "Locks at the price you see" has to stay true: a price
    // that got worse since the tap is refused (a better one is simply taken).
    if (a.seenOdds != null && Number.isFinite(a.seenOdds) && outcome.odds !== a.seenOdds && americanToDecimal(outcome.odds) < americanToDecimal(a.seenOdds) - 1e-9)
      throw new LineMovedError(`The line just moved to ${formatAmericanDisplay(outcome.odds)}. Check the new price and lock again.`);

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
        data: { stakeType: "POINTS", stakeAmount: amount, stakeLabel: null, updatedAt: at },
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
      fixed: true,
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

// ---------------- Parlays ----------------

export type ParlayArgs = { userId: string; betId: string; legs: { marketId: string; outcomeId: string }[]; localHour?: number; at?: Date };

/**
 * Build a parlay on an open bet and lock the builder's pick on it, atomically.
 *
 * A parlay is its own Yes / No market ("All legs hit" / "Any leg misses") so friends can take the
 * other side. Its legs are 2 to 8 different live, unsettled, non-parlay lines of this bet, one side
 * each; its price is the product of those sides' current probabilities (through the bet's vig, like
 * every market). The price is derived, not anyone's opinion, so the line goes live at once whatever
 * the bet's lineMode, with no proposer: it never waits on approval, never reads "Offered by", and
 * cannot be withdrawn. It is fixed (picks on it do not move it); live updates re-price it from its legs.
 * A parlay with the same leg set already on the bet is reused: the builder is picked onto it at its
 * posted price instead of a duplicate line being made.
 */
export async function createParlay(db: PrismaClient, a: ParlayArgs) {
  const at = a.at ?? new Date();
  const out = await db.$transaction(async (tx) => {
    const bet = await tx.bet.findUnique({
      where: { id: a.betId },
      include: { markets: { where: { status: { notIn: CLOSED_LINE_STATUSES } }, orderBy: { sort: "asc" }, include: { outcomes: { orderBy: { sort: "asc" } } } } },
    });
    if (!bet) throw new BetError("Bet not found");
    if (bet.status !== "OPEN") throw new BetError("This bet is closed");
    if (a.legs.length < PARLAY_MIN_LEGS) throw new BetError("Pick a side on at least two lines");
    if (a.legs.length > PARLAY_MAX_LEGS) throw new BetError(`A parlay has at most ${PARLAY_MAX_LEGS} legs`);
    if (new Set(a.legs.map((l) => l.marketId)).size !== a.legs.length) throw new BetError("One side per line in a parlay");

    const picked = a.legs.map((l) => {
      const market = bet.markets.find((m) => m.id === l.marketId);
      if (!market) throw new BetError("That line isn't on this bet");
      if (market.status !== "ACTIVE") throw new BetError("That line isn't live yet");
      if (market.result) throw new BetError("That line is already settled");
      if (market.legs) throw new BetError("A parlay can't be a leg of another parlay");
      const outcome = market.outcomes.find((o) => o.id === l.outcomeId);
      if (!outcome) throw new BetError("That side isn't on that line");
      return { market, outcome };
    });
    // Leg order follows the bet's own line order, so the same picks always make the same parlay.
    picked.sort((x, y) => bet.markets.indexOf(x.market) - bet.markets.indexOf(y.market));
    const legs: ParlayLeg[] = picked.map((p) => ({ key: p.market.key, outcome: p.outcome.key }));
    if (new Set(legs.map((l) => l.key)).size !== legs.length) throw new BetError("One side per line in a parlay");

    const same = legSetKey(legs);
    const existing = bet.markets.find((m) => {
      if (m.status !== "ACTIVE" || m.result) return false;
      const theirs = parseLegs(m.legs);
      return !!theirs && legSetKey(theirs) === same;
    });
    let market = existing ?? null;
    if (existing) {
      const mine = await tx.pick.findUnique({ where: { userId_marketId: { userId: a.userId, marketId: existing.id } } });
      if (mine) throw new BetError("You're already in on this parlay");
    } else {
      if (bet.markets.length >= MAX_MARKETS) throw new BetError("This bet already has the max number of lines");
      const p = parlayProb(picked.map((x) => x.outcome.prob));
      const priced = price([{ prob: p }, { prob: 1 - p }], bet.vig);
      const sort = 100 + (await tx.market.count({ where: { betId: bet.id } }));
      market = await tx.market.create({
        data: {
          betId: bet.id,
          key: `p_${randomCode(6)}`,
          kind: "custom",
          label: parlayLabel(picked.map((x) => ({ marketLabel: x.market.label, outcomeLabel: x.outcome.label, kind: x.market.kind }))),
          line: null,
          sort,
          status: "ACTIVE",
          // No proposer on purpose (see above). setById records who built it.
          proposerId: null,
          oddsSource: "math",
          setById: a.userId,
          fixed: true,
          legs: JSON.stringify(legs),
          createdAt: at,
          outcomes: {
            create: [
              { key: PARLAY_YES, label: PARLAY_YES_LABEL, modelProb: priced[0].prob, prob: priced[0].prob, odds: priced[0].odds, sort: 0 },
              { key: PARLAY_NO, label: PARLAY_NO_LABEL, modelProb: priced[1].prob, prob: priced[1].prob, odds: priced[1].odds, sort: 1 },
            ],
          },
        },
        include: { outcomes: { orderBy: { sort: "asc" } } },
      });
      await tx.oddsTick.createMany({ data: market.outcomes.map((o) => ({ marketId: market!.id, outcomeId: o.id, prob: o.prob, odds: o.odds, createdAt: at })) });
    }
    const yes = market!.outcomes.find((o) => o.key === PARLAY_YES);
    if (!yes) throw new BetError("That parlay can't be backed");
    const pick = await placePickTx(tx, { userId: a.userId, outcomeId: yes.id, localHour: a.localHour, createdAt: at });
    return { market: market!, pick, reused: !!existing, legs: legs.length };
  });
  await awardBadges(db, a.userId, at);
  return out;
}

// ---------------- Settlement ----------------

const betWithBook = { markets: { include: { outcomes: true, picks: { include: { outcome: true } } } } } as const;
type BetWithBook = Prisma.BetGetPayload<{ include: typeof betWithBook }>;

export function participantsOf(bet: { creatorId: string; markets: { status?: string; picks: { userId: string }[] }[] }): string[] {
  const ids = new Set<string>([bet.creatorId]);
  for (const m of bet.markets) for (const p of m.picks) ids.add(p.userId);
  return [...ids];
}

/**
 * The result of every live market, from a results map (marketId -> outcome key | "PUSH").
 * Hand-settled lines must each name one of their own outcomes or a push. A parlay (a market with
 * legs) is never taken from the map: its result is parlayResult over its legs' results, whatever the
 * client sent for it.
 */
function resolveResults(bet: BetWithBook, results: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  const byKey: Record<string, string> = {};
  const live = bet.markets.filter((m) => m.status === "ACTIVE");
  for (const m of live) {
    if (parseLegs(m.legs)) continue;
    const r = results[m.id];
    if (!r) throw new BetError(`Pick a result for “${m.label}”`);
    if (r !== "PUSH" && !m.outcomes.some((o) => o.key === r)) throw new BetError("Invalid result");
    out[m.id] = r;
    byKey[m.key] = r;
  }
  for (const m of live) {
    const legs = parseLegs(m.legs);
    if (!legs) continue;
    const r = parlayResult(legs, byKey);
    // A parlay whose own sides are not yes / no cannot be decided: it pushes.
    out[m.id] = r !== "PUSH" && !m.outcomes.some((o) => o.key === r) ? "PUSH" : r;
  }
  return out;
}

/** The results map as it stands on a settled bet (its live markets; parlays compared by what their legs give). */
function sameResults(bet: BetWithBook, results: Record<string, string>) {
  const live = bet.markets.filter((m) => m.status === "ACTIVE");
  let resolved: Record<string, string>;
  try {
    resolved = resolveResults(bet, results);
  } catch {
    return false;
  }
  return live.length > 0 && live.every((m) => m.result != null && m.result === resolved[m.id]);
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
  // Parlays take their result from their legs here, whatever was passed in for them.
  results = resolveResults(bet, results);
  const whole = isCountStake(bet.stakeType);
  // Custom stakes: every loser owes every winner the stated thing, once per pair per bet.
  const each = isCustomStake(bet.stakeType);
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
      { whole, each },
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
    // A pair that met on several lines of a custom-stake bet still owes the thing once, not once per line.
    const amount = each ? Math.min(1, Math.round(Math.abs(v))) : Math.round(Math.abs(v) * 100) / 100;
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
    if (bet.settleMode === "VOTE") throw new BetError("This bet settles by group vote. Propose the result instead.");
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
    // What gets voted on is the resolved map: hand-entered lines as sent, parlays as their legs make them.
    const results = resolveResults(bet, a.results);
    const pending = await tx.settleProposal.findFirst({ where: { betId: bet.id, status: "OPEN" } });
    if (pending) {
      const same = pending.proposerId === a.userId && JSON.stringify(sortKeys(safeJson<Record<string, string>>(pending.results, {}))) === JSON.stringify(sortKeys(results));
      if (same) return { status: "OPEN" as const, settled: null }; // double submit
      throw new BetError("A result is already up for a vote");
    }
    const proposal = await tx.settleProposal.create({
      data: { betId: bet.id, proposerId: a.userId, results: JSON.stringify(results), createdAt: at, votes: { create: { userId: a.userId, vote: "CONFIRM", createdAt: at } } },
    });
    await tx.activity.create({
      data: { type: "PROPOSAL", text: `proposed the result for “${bet.title}” · vote to confirm`, userId: a.userId, betId: bet.id, groupId: bet.groupId, createdAt: at },
    });
    return resolveProposalTx(tx, proposal.id, at);
  });
  if (out.settled) await awardBadgesFor(db, out.settled, at);
  return out.status;
}

const sortKeys = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));

/** Does a proposal still name exactly one result for every hand-settled live market on the bet? (Parlays follow their legs.) */
function proposalFits(bet: BetWithBook, results: Record<string, string>) {
  try {
    resolveResults(bet, results);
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

// ---------------- Live updates ----------------

/** Turns an update into new prices. The default is the pure math; the server action passes the model-backed one (lib/live-update.ts). */
export type Repricer = (input: LiveInput, opts: { userId: string }) => LiveReprice | Promise<LiveReprice>;

export const LINE_UPDATE_LENGTH_ERROR = "An update is 2 to 280 characters";
export const LINE_UPDATE_FORBIDDEN = "Only people on this bet or in its group can post an update";

/** May `userId` post a live update? The creator, anyone with a pick, or a member of the bet's group. */
export async function canPostLineUpdate(db: Db, bet: { id: string; creatorId: string; groupId: string | null }, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  if (bet.creatorId === userId) return true;
  if (await db.pick.findFirst({ where: { betId: bet.id, userId }, select: { id: true } })) return true;
  if (!bet.groupId) return false;
  return !!(await db.groupMember.findUnique({ where: { userId_groupId: { userId, groupId: bet.groupId } }, select: { userId: true } }));
}

/**
 * Post a mid-game update on an open bet ("halftime, 3-2 Colombia") and re-price its open lines.
 *
 * The update is cleaned to one line of 2 to 280 characters and run through the refusal rules; a bet
 * takes at most 20. The new prices come from `reprice` (the model, with the math as its fallback)
 * BEFORE the transaction opens, so no lock is held while a model thinks. Then, in one transaction:
 * every live, unsettled line that moved gets its new probabilities (Outcome.modelProb / prob / odds,
 * through the bet's vig) and an OddsTick per side, so the sparkline and the move arrows show it; the
 * LineUpdate row and a feed row are written. These are explicit re-prices, so fixed lines move too.
 * Picks already locked are not touched: they keep the odds they locked at. That is the point.
 */
export async function postLineUpdate(db: PrismaClient, a: { userId: string; betId: string; text: string; reprice?: Repricer; at?: Date }) {
  const at = a.at ?? new Date();
  const text = cleanUpdateText(a.text);
  if (!text) throw new BetError(LINE_UPDATE_LENGTH_ERROR);
  const bet = await db.bet.findUnique({
    where: { id: a.betId },
    select: { id: true, title: true, prompt: true, status: true, creatorId: true, groupId: true, vig: true, creator: { select: { username: true } } },
  });
  if (!bet) throw new BetError("Bet not found");
  if (bet.status !== "OPEN") throw new BetError("This bet is closed");
  if (!(await canPostLineUpdate(db, bet, a.userId))) throw new BetError(LINE_UPDATE_FORBIDDEN);
  const poster = await db.user.findUnique({ where: { id: a.userId }, select: { username: true } });
  const refused = precheckRefusal(text, { me: poster?.username });
  if (refused) throw new BetError(refused.reason);
  const tooMany = `This bet already has its ${MAX_LINE_UPDATES} updates`;
  if ((await db.lineUpdate.count({ where: { betId: bet.id, source: { not: "feed" } } })) >= MAX_LINE_UPDATES) throw new BetError(tooMany);

  // Bet.context is private and left out of every Bet the app reads: asked for by name, here only.
  const priv = await db.bet.findUnique({ where: { id: bet.id }, select: { context: true } });
  const rows = await db.market.findMany({
    where: { betId: bet.id, status: "ACTIVE", result: null },
    orderBy: { sort: "asc" },
    include: { outcomes: { orderBy: { sort: "asc" }, include: { ticks: { orderBy: { createdAt: "asc" }, take: 1, select: { prob: true } } } } },
  });
  const earlier = await db.lineUpdate.findMany({ where: { betId: bet.id }, orderBy: { createdAt: "asc" }, select: { text: true, summary: true } });
  const markets: LiveMarket[] = rows.map((m) => ({
    key: m.key,
    kind: m.kind,
    label: m.label,
    line: m.line,
    legs: parseLegs(m.legs),
    // The opening tick is the pre-game price: what the line said about each side before a ball was kicked.
    outcomes: m.outcomes.map((o) => ({ key: o.key, label: o.label, prob: o.prob, openProb: o.ticks[0]?.prob ?? o.prob })),
  }));
  const input: LiveInput = {
    title: bet.title,
    context: priv?.context?.trim() || bet.prompt || null,
    creator: bet.creator.username,
    poster: poster?.username ?? null,
    markets,
    updates: earlier,
    text,
  };
  const math = (): LiveReprice => {
    const r = mathReprice(input);
    return { probs: r.probs, summary: r.summary, source: "math" };
  };
  let priced: LiveReprice;
  try {
    priced = a.reprice ? await a.reprice(input, { userId: a.userId }) : math();
  } catch {
    priced = math();
  }

  return db.$transaction(async (tx) => {
    if (!(await lockBet(tx, bet.id, ["OPEN"], at))) throw new BetError("This bet is closed");
    if ((await tx.lineUpdate.count({ where: { betId: bet.id, source: { not: "feed" } } })) >= MAX_LINE_UPDATES) throw new BetError(tooMany);
    let moved = 0;
    for (const m of rows) {
      const next = priced.probs[m.key];
      if (!next) continue;
      const ps = m.outcomes.map((o) => next[o.key]);
      if (ps.some((p) => typeof p !== "number" || !Number.isFinite(p) || p <= 0 || p >= 1)) continue;
      // Settled or pulled since the prices were worked out: leave it.
      const fresh = await tx.market.findUnique({ where: { id: m.id }, select: { status: true, result: true, outcomes: { select: { id: true, prob: true } } } });
      if (!fresh || fresh.status !== "ACTIVE" || fresh.result) continue;
      const now = new Map(fresh.outcomes.map((o) => [o.id, o.prob]));
      if (!m.outcomes.some((o, i) => Math.abs(ps[i] - (now.get(o.id) ?? o.prob)) >= LIVE_MOVE_EPS)) continue;
      const pricedSides = price(ps.map((prob) => ({ prob })), bet.vig);
      for (let i = 0; i < m.outcomes.length; i++) {
        const o = m.outcomes[i];
        const n = pricedSides[i];
        await tx.outcome.update({ where: { id: o.id }, data: { modelProb: n.prob, prob: n.prob, odds: n.odds } });
        await tx.oddsTick.create({ data: { marketId: m.id, outcomeId: o.id, prob: n.prob, odds: n.odds, createdAt: at } });
      }
      moved++;
    }
    const update = await tx.lineUpdate.create({
      data: { betId: bet.id, userId: a.userId, text, summary: priced.summary.replace(/\s+/g, " ").trim().slice(0, 280) || null, source: priced.source === "ai" ? "ai" : "math", createdAt: at },
    });
    await tx.activity.create({
      data: { type: "LINE_UPDATE", text: `posted an update: ${text} on “${bet.title}”`, userId: a.userId, betId: bet.id, groupId: bet.groupId, createdAt: at },
    });
    return { update, moved, source: update.source as "ai" | "math" };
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

/**
 * A bet that follows a real game (Bet.gameRef): move its open lines to where the game now stands.
 * The caller fetched the game; this is the same re-pricing a typed update gets, fed the score and
 * clock directly, with one rolling "feed" row in the Live section instead of a new row per score.
 * Locked picks keep their odds. Nothing is written when the game has not started or nothing changed.
 */
export async function applyGameState(db: PrismaClient, a: { betId: string; game: NonNullable<LiveInput["game"]>; /** Pre-game prices from the feed, first side's view. */ pre?: PreGame | null; text: string; at?: Date }): Promise<{ moved: number; changed: boolean }> {
  const at = a.at ?? new Date();
  const text = cleanUpdateText(a.text);
  const bet = await db.bet.findUnique({ where: { id: a.betId }, select: { id: true, title: true, status: true, creatorId: true, groupId: true, vig: true, gameRef: true, creator: { select: { username: true } } } });
  if (!bet || bet.status !== "OPEN" || !bet.gameRef || !text) return { moved: 0, changed: false };
  if (a.game.elapsed <= 0 && !a.game.final) return { moved: 0, changed: false };
  const last = await db.lineUpdate.findFirst({ where: { betId: bet.id }, orderBy: { createdAt: "desc" }, select: { id: true, source: true, text: true } });
  if (last?.source === "feed" && last.text === text) return { moved: 0, changed: false };
  const rows = await db.market.findMany({
    where: { betId: bet.id, status: "ACTIVE", result: null },
    orderBy: { sort: "asc" },
    include: { outcomes: { orderBy: { sort: "asc" }, include: { ticks: { orderBy: { createdAt: "asc" }, take: 1, select: { prob: true } } } } },
  });
  const markets: LiveMarket[] = rows.map((m) => ({ key: m.key, kind: m.kind, label: m.label, line: m.line, legs: parseLegs(m.legs), outcomes: m.outcomes.map((o) => ({ key: o.key, label: o.label, prob: o.prob, openProb: o.ticks[0]?.prob ?? o.prob })) }));
  // A bet made after the game started opened at a live price, not the pre-game one. Where the feed
  // posts the pre-game number (the winner, the posted total and spread), start from that instead, so
  // the score is not counted twice.
  if (a.pre) {
    const main = mainSides(markets);
    for (const m of markets) {
      if (m.legs?.length) continue;
      const real = m.outcomes.filter((o) => !/^(draw|tie)$/i.test(o.label.trim()));
      if (main && m.key === main.market.key && a.pre.win0 != null && real.length === 2) {
        const d = m.outcomes.length === 3 ? (a.pre.draw ?? 0) : 0;
        for (const o of m.outcomes) o.openProb = o === real[0] ? a.pre.win0 : o === real[1] ? Math.max(0.01, 1 - d - a.pre.win0) : d;
      } else if (m.kind === "total" && a.pre.total != null && m.line === a.pre.total && m.outcomes.length === 2) {
        for (const o of m.outcomes) o.openProb = 0.5;
      } else if (m.kind === "moneyline" && a.pre.spread0 != null && m.line != null && Math.abs(m.line) === Math.abs(a.pre.spread0) && m.outcomes.length === 2 && m.outcomes.every((o) => /[+\-\u2212]\s?\d/.test(o.label))) {
        for (const o of m.outcomes) o.openProb = 0.5;
      }
    }
  }
  const priced = mathReprice({ title: bet.title, context: null, creator: bet.creator.username, markets, updates: [], text, game: a.game });

  return db.$transaction(async (tx) => {
    if (!(await lockBet(tx, bet.id, ["OPEN"], at))) return { moved: 0, changed: false };
    let moved = 0;
    for (const m of rows) {
      const next = priced.probs[m.key];
      if (!next) continue;
      const ps = m.outcomes.map((o) => next[o.key]);
      if (ps.some((p) => typeof p !== "number" || !Number.isFinite(p) || p <= 0 || p >= 1)) continue;
      const fresh = await tx.market.findUnique({ where: { id: m.id }, select: { status: true, result: true, outcomes: { select: { id: true, prob: true } } } });
      if (!fresh || fresh.status !== "ACTIVE" || fresh.result) continue;
      const now = new Map(fresh.outcomes.map((o) => [o.id, o.prob]));
      if (!m.outcomes.some((o, i) => Math.abs(ps[i] - (now.get(o.id) ?? o.prob)) >= LIVE_MOVE_EPS)) continue;
      const pricedSides = price(ps.map((prob) => ({ prob })), bet.vig);
      for (let i = 0; i < m.outcomes.length; i++) {
        const o = m.outcomes[i];
        const n = pricedSides[i];
        await tx.outcome.update({ where: { id: o.id }, data: { modelProb: n.prob, prob: n.prob, odds: n.odds } });
        await tx.oddsTick.create({ data: { marketId: m.id, outcomeId: o.id, prob: n.prob, odds: n.odds, createdAt: at } });
      }
      moved++;
    }
    const summary = priced.summary.replace(/\s+/g, " ").trim().slice(0, 280) || null;
    // One rolling row while the feed is the latest voice; a person's update in between starts a new one.
    // The explanation is rewritten every time, so it never describes an older score than the row shows.
    if (last?.source === "feed") await tx.lineUpdate.update({ where: { id: last.id }, data: { text, summary, createdAt: at } });
    else await tx.lineUpdate.create({ data: { betId: bet.id, userId: bet.creatorId, text, summary, source: "feed", createdAt: at } });
    if (a.game.final) await tx.activity.create({ data: { type: "LINE_UPDATE", text: `the game ended: ${text} on \u201c${bet.title}\u201d`, userId: bet.creatorId, betId: bet.id, groupId: bet.groupId, createdAt: at } });
    return { moved, changed: true };
  });
}

/**
 * A bet on a game with no score feed follows the sportsbooks instead: the main line (who wins, or
 * win/draw/win) is set to the books' current chances and nothing else is touched. Same rules as
 * applyGameState: open bets only, locked picks keep their odds, one rolling "feed" row.
 */
export async function applyBookLine(db: PrismaClient, a: { betId: string; /** The bet's first side, a draw (when priced), the other side. */ first: number; draw: number | null; other: number; text: string; at?: Date }): Promise<{ moved: number; changed: boolean }> {
  const none = { moved: 0, changed: false };
  const at = a.at ?? new Date();
  const text = cleanUpdateText(a.text);
  const ok = (p: number) => Number.isFinite(p) && p > 0 && p < 1;
  if (!text || !ok(a.first) || !ok(a.other) || (a.draw != null && !ok(a.draw))) return none;
  const bet = await db.bet.findUnique({ where: { id: a.betId }, select: { id: true, status: true, creatorId: true, vig: true, gameRef: true } });
  if (!bet || bet.status !== "OPEN" || !bet.gameRef) return none;
  const last = await db.lineUpdate.findFirst({ where: { betId: bet.id }, orderBy: { createdAt: "desc" }, select: { id: true, source: true, text: true } });
  if (last?.source === "feed" && last.text === text) return none;
  const rows = await db.market.findMany({ where: { betId: bet.id, status: "ACTIVE", result: null }, orderBy: { sort: "asc" }, include: { outcomes: { orderBy: { sort: "asc" } } } });
  const main = rows.find((m) => !parseLegs(m.legs)?.length && m.line == null && (m.kind === "moneyline" || m.kind === "winner") && (m.outcomes.length === 2 || m.outcomes.length === 3));
  if (!main) return none;
  const isDraw = (label: string) => /^(draw|tie)$/i.test(label.trim());
  const real = main.outcomes.filter((o) => !isDraw(o.label));
  if (real.length !== 2) return none;
  // A two-way line on a game the books price three ways shares the draw out between the sides.
  const d = main.outcomes.length === 3 ? (a.draw ?? 0) : 0;
  const scale = (1 - d) / (a.first + a.other);
  const next = clampNormalize(main.outcomes.map((o) => (o === real[0] ? a.first * scale : o === real[1] ? a.other * scale : d)));
  const pctOf = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;

  return db.$transaction(async (tx) => {
    if (!(await lockBet(tx, bet.id, ["OPEN"], at))) return none;
    const fresh = await tx.market.findUnique({ where: { id: main.id }, select: { status: true, result: true, outcomes: { select: { id: true, prob: true } } } });
    if (!fresh || fresh.status !== "ACTIVE" || fresh.result) return none;
    const now = new Map(fresh.outcomes.map((o) => [o.id, o.prob]));
    const moves = main.outcomes.map((o, i) => ({ label: o.label, from: now.get(o.id) ?? o.prob, to: next[i] })).filter((m) => Math.abs(m.to - m.from) >= LIVE_MOVE_EPS);
    if (moves.length) {
      const priced = price(next.map((prob) => ({ prob })), bet.vig);
      for (let i = 0; i < main.outcomes.length; i++) {
        await tx.outcome.update({ where: { id: main.outcomes[i].id }, data: { modelProb: priced[i].prob, prob: priced[i].prob, odds: priced[i].odds } });
        await tx.oddsTick.create({ data: { marketId: main.id, outcomeId: main.outcomes[i].id, prob: priced[i].prob, odds: priced[i].odds, createdAt: at } });
      }
    }
    const summary = moves.length ? `${moves.sort((x, y) => Math.abs(y.to - y.from) - Math.abs(x.to - x.from)).slice(0, 2).map((m) => `${m.label} ${pctOf(m.from)} to ${pctOf(m.to)}`).join(", ")}.` : "No line moved: the price already reflects this.";
    if (last?.source === "feed") await tx.lineUpdate.update({ where: { id: last.id }, data: { text, summary, createdAt: at } });
    else await tx.lineUpdate.create({ data: { betId: bet.id, userId: bet.creatorId, text, summary, source: "feed", createdAt: at } });
    return { moved: moves.length ? 1 : 0, changed: true };
  });
}

/**
 * A real game ended: settle the bet from the final score, when the score decides every open line
 * (lib/sports/settle-score.ts). Runs as the creator, under the same lock and through the same
 * settlement as a hand settle, so it happens once and can be reopened like any other. Returns false
 * (and changes nothing) when the bet is not open, follows no game, or has a line the score cannot decide.
 */
export async function settleFromScore(db: PrismaClient, a: { betId: string; bySide: [number, number]; at?: Date }): Promise<boolean> {
  const at = a.at ?? new Date();
  const settled = await db.$transaction(async (tx) => {
    if (!(await lockBet(tx, a.betId, ["OPEN"], at))) return null;
    const bet = await loadBook(tx, a.betId);
    const live = bet.markets.filter((m) => m.status === "ACTIVE");
    const results = live.length && (await tx.bet.findUnique({ where: { id: bet.id }, select: { gameRef: true } }))?.gameRef ? resultsFromScore(live.map((m) => ({ id: m.id, kind: m.kind, label: m.label, line: m.line, parlay: Boolean(parseLegs(m.legs)), outcomes: m.outcomes.map((o) => ({ key: o.key, label: o.label })) })), a.bySide) : null;
    // Not decidable: undo the lock's status change by throwing out of the transaction.
    if (!results) throw new NotDecidable();
    return applySettlementTx(tx, bet, results, bet.creatorId, at, "settled from the final score");
  }).catch((e) => {
    if (e instanceof NotDecidable) return null;
    throw e;
  });
  if (settled) await awardBadgesFor(db, settled, at);
  return Boolean(settled);
}
class NotDecidable extends Error {}

/**
 * A game with no score feed ended and an exchange has published who won: settle the bet, but only
 * when its one open line is the winner line (nothing else can be decided from "who won").
 */
export async function settleFromWinner(db: PrismaClient, a: { betId: string; winner: "first" | "other" | "draw"; at?: Date }): Promise<boolean> {
  const at = a.at ?? new Date();
  const settled = await db
    .$transaction(async (tx) => {
      if (!(await lockBet(tx, a.betId, ["OPEN"], at))) return null;
      const bet = await loadBook(tx, a.betId);
      const follows = (await tx.bet.findUnique({ where: { id: bet.id }, select: { gameRef: true } }))?.gameRef;
      const open = bet.markets.filter((m) => m.status === "ACTIVE" && !parseLegs(m.legs));
      const main = open[0];
      const isDraw = (label: string) => /^(draw|tie)$/i.test(label.trim());
      const real = main ? main.outcomes.filter((o) => !isDraw(o.label)) : [];
      const draw = main?.outcomes.find((o) => isDraw(o.label));
      if (!follows || open.length !== 1 || main.line != null || !["moneyline", "winner"].includes(main.kind) || real.length !== 2) throw new NotDecidable();
      const key = a.winner === "first" ? real[0].key : a.winner === "other" ? real[1].key : draw ? draw.key : "PUSH";
      return applySettlementTx(tx, bet, { [main.id]: key }, bet.creatorId, at, "settled from the official result");
    })
    .catch((e) => {
      if (e instanceof NotDecidable) return null;
      throw e;
    });
  if (settled) await awardBadgesFor(db, settled, at);
  return Boolean(settled);
}
