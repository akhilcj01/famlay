/**
 * Bet lifecycle: create, pick, settle. Framework-free so the seed script can reuse it.
 */
import type { PrismaClient } from "@prisma/client";
import { formatAmerican } from "./odds/american";
import type { BetInput, Market, Research } from "./odds/types";
import { settleMarket } from "./settle";
import { formatStake, isStakeType } from "./stakes";
import { randomCode } from "./util";

export class BetError extends Error {}

export type CreateBetArgs = {
  creatorId: string;
  title: string;
  input: BetInput;
  markets: Market[];
  why: string[];
  research?: Research | null;
  source?: string;
  stakeType: string;
  stakeAmount: number;
  vig?: number;
  groupId?: string | null;
  createdAt?: Date;
};

export async function createBet(db: PrismaClient, a: CreateBetArgs) {
  if (!isStakeType(a.stakeType)) throw new BetError("Unknown stake type");
  if (!(a.stakeAmount > 0)) throw new BetError("Stake must be positive");
  const markets = a.markets.filter((m) => m.outcomes.length >= 2);
  if (markets.length === 0) throw new BetError("Add at least one market with two sides");
  if (a.groupId) {
    const member = await db.groupMember.findUnique({ where: { userId_groupId: { userId: a.creatorId, groupId: a.groupId } } });
    if (!member) throw new BetError("You're not in that group");
  }
  let slug = randomCode(7);
  while (await db.bet.findUnique({ where: { slug } })) slug = randomCode(7);

  const bet = await db.bet.create({
    data: {
      slug,
      title: a.title.trim().slice(0, 120) || "Untitled bet",
      template: a.input.template,
      input: JSON.stringify(a.input),
      why: JSON.stringify(a.why.slice(0, 8)),
      research: a.research ? JSON.stringify(a.research) : null,
      source: a.source ?? "math",
      stakeType: a.stakeType,
      stakeAmount: a.stakeAmount,
      vig: a.vig ?? 0,
      creatorId: a.creatorId,
      groupId: a.groupId || null,
      createdAt: a.createdAt,
      markets: {
        create: markets.map((m, i) => ({
          key: m.key || `m${i}`,
          kind: m.kind,
          label: m.label.slice(0, 80),
          line: m.line ?? null,
          sort: i,
          outcomes: {
            create: m.outcomes.map((o, j) => ({
              key: o.key || `o${j}`,
              label: o.label.slice(0, 60),
              prob: o.prob,
              odds: Math.round(o.odds),
              sort: j,
            })),
          },
        })),
      },
    },
  });
  await db.activity.create({
    data: {
      type: "BET_CREATED",
      text: `opened “${bet.title}” · ${formatStake(bet.stakeAmount, bet.stakeType)} a pick`,
      userId: a.creatorId,
      betId: bet.id,
      groupId: bet.groupId,
      createdAt: a.createdAt,
    },
  });
  return bet;
}

export async function placePick(db: PrismaClient, a: { userId: string; outcomeId: string; createdAt?: Date }) {
  const outcome = await db.outcome.findUnique({
    where: { id: a.outcomeId },
    include: { market: { include: { bet: true } } },
  });
  if (!outcome) throw new BetError("That line no longer exists");
  const { market } = outcome;
  const bet = market.bet;
  if (bet.status !== "OPEN" || market.result) throw new BetError("This bet is closed");
  const existing = await db.pick.findUnique({ where: { userId_marketId: { userId: a.userId, marketId: market.id } } });
  if (existing) throw new BetError("You already locked in on this market");

  const pick = await db.pick.create({
    data: {
      betId: bet.id,
      marketId: market.id,
      outcomeId: outcome.id,
      userId: a.userId,
      stake: bet.stakeAmount,
      odds: outcome.odds,
      createdAt: a.createdAt,
    },
  });
  if (bet.groupId) {
    await db.groupMember.upsert({
      where: { userId_groupId: { userId: a.userId, groupId: bet.groupId } },
      create: { userId: a.userId, groupId: bet.groupId },
      update: {},
    });
  }
  await db.activity.create({
    data: {
      type: "PICK",
      text: `locked ${outcome.label} ${formatAmerican(outcome.odds)} · ${market.label}`,
      userId: a.userId,
      betId: bet.id,
      groupId: bet.groupId,
      createdAt: a.createdAt,
    },
  });
  return pick;
}

/** results: marketId -> winning outcome key, or "PUSH". */
export async function settleBet(
  db: PrismaClient,
  a: { userId: string; betId: string; results: Record<string, string>; at?: Date },
) {
  const bet = await db.bet.findUnique({
    where: { id: a.betId },
    include: { markets: { include: { outcomes: true, picks: { include: { outcome: true } } } } },
  });
  if (!bet) throw new BetError("Bet not found");
  if (bet.creatorId !== a.userId) throw new BetError("Only the creator can settle");
  if (bet.status !== "OPEN") throw new BetError("Already settled");
  const at = a.at ?? new Date();

  const ops = [];
  let moved = 0;
  for (const m of bet.markets) {
    const r = a.results[m.id];
    if (!r) throw new BetError(`Pick a result for “${m.label}”`);
    if (r !== "PUSH" && !m.outcomes.some((o) => o.key === r)) throw new BetError("Invalid result");
    const s = settleMarket(
      m.picks.map((p) => ({ pickId: p.id, userId: p.userId, outcomeKey: p.outcome.key, stake: p.stake, odds: p.odds })),
      r === "PUSH" ? null : r,
    );
    ops.push(db.market.update({ where: { id: m.id }, data: { result: r } }));
    for (const res of s.results)
      ops.push(db.pick.update({ where: { id: res.pickId }, data: { result: res.result, net: res.net, settledAt: at } }));
    for (const t of s.transfers) {
      moved += t.amount;
      ops.push(
        db.transfer.create({
          data: { betId: bet.id, fromId: t.from, toId: t.to, amount: t.amount, stakeType: bet.stakeType, createdAt: at },
        }),
      );
    }
  }
  ops.push(db.bet.update({ where: { id: bet.id }, data: { status: "SETTLED", settledAt: at } }));
  ops.push(
    db.activity.create({
      data: {
        type: "SETTLED",
        text: `settled “${bet.title}”${moved > 0 ? ` · ${formatStake(moved, bet.stakeType)} changed hands` : ""}`,
        userId: a.userId,
        betId: bet.id,
        groupId: bet.groupId,
        createdAt: at,
      },
    }),
  );
  await db.$transaction(ops);
}

export async function voidBet(db: PrismaClient, a: { userId: string; betId: string }) {
  const bet = await db.bet.findUnique({ where: { id: a.betId } });
  if (!bet) throw new BetError("Bet not found");
  if (bet.creatorId !== a.userId) throw new BetError("Only the creator can void");
  if (bet.status !== "OPEN") throw new BetError("Already closed");
  await db.$transaction([
    db.pick.updateMany({ where: { betId: bet.id }, data: { result: "PUSH", net: 0, settledAt: new Date() } }),
    db.market.updateMany({ where: { betId: bet.id }, data: { result: "PUSH" } }),
    db.bet.update({ where: { id: bet.id }, data: { status: "VOID", settledAt: new Date() } }),
    db.activity.create({
      data: { type: "SETTLED", text: `voided “${bet.title}”`, userId: a.userId, betId: bet.id, groupId: bet.groupId },
    }),
  ]);
}
