import "server-only";
import type { PrismaClient } from "@prisma/client";
import { CLOSED_LINE_STATUSES } from "./bets";

/**
 * Data for the public bet surfaces: /b/[slug] (anyone with the link) and its /b/[slug]/og card.
 *
 * Share-surface privacy: these loaders never read an amount column. `loadBetPage` omits the bet's
 * stakeAmount, every pick's stake and net, and every transfer's amount, so nothing amount-shaped can
 * reach the HTML or RSC payload of a viewer who isn't on the bet. A custom stake's text (stakeLabel)
 * is stake information under the same rule, omitted here too. `betAmounts` is the one place the
 * page reads them, and the page calls it only for insiders (creator and pickers, §4.6; not the rest of the bet's group).
 */
const person = { select: { id: true, username: true } } as const;

export async function loadBetPage(db: PrismaClient, slug: string) {
  return db.bet.findUnique({
    where: { slug },
    omit: { stakeAmount: true, stakeLabel: true },
    include: {
      creator: person,
      group: { select: { id: true, name: true } },
      markets: {
        where: { status: { notIn: CLOSED_LINE_STATUSES } },
        orderBy: { sort: "asc" },
        include: {
          proposer: { select: { username: true } },
          setBy: { select: { username: true } },
          outcomes: { orderBy: { sort: "asc" }, include: { ticks: { orderBy: { createdAt: "asc" }, select: { prob: true }, take: 200 } } },
          picks: { omit: { stake: true, net: true }, include: { user: person }, orderBy: { createdAt: "asc" } },
        },
      },
      transfers: { omit: { amount: true }, include: { from: person, to: person } },
      proposals: {
        where: { status: "OPEN" },
        include: { proposer: { select: { username: true } }, votes: { include: { user: person } } },
        take: 1,
      },
    },
  });
}

export type BetAmounts = { stakeAmount: number; /** a custom stake's text, null for every other stake */ stakeLabel: string | null; pickStake: Map<string, number>; pickNet: Map<string, number>; transferAmount: Map<string, number> };

/** Insiders only: the stake (and a custom stake's text), each pick's stake and settled net, and each transfer's amount, keyed by id. */
export async function betAmounts(db: PrismaClient, betId: string): Promise<BetAmounts> {
  const [bet, picks, transfers] = await Promise.all([
    db.bet.findUniqueOrThrow({ where: { id: betId }, select: { stakeAmount: true, stakeLabel: true } }),
    db.pick.findMany({ where: { betId }, select: { id: true, stake: true, net: true } }),
    db.transfer.findMany({ where: { betId }, select: { id: true, amount: true } }),
  ]);
  return {
    stakeAmount: bet.stakeAmount,
    stakeLabel: bet.stakeLabel ?? null,
    pickStake: new Map(picks.map((p) => [p.id, p.stake])),
    pickNet: new Map(picks.map((p) => [p.id, p.net])),
    transferAmount: new Map(transfers.map((t) => [t.id, t.amount])),
  };
}

/**
 * Inputs for the 1200x630 bet card (link-preview-spec 1.5): title, sides, prices / implied % and
 * status only. Never the stake, amounts, IOUs, the creator's avatar or who picked what.
 */
export async function betCardData(db: PrismaClient, slug: string) {
  if (!/^[a-zA-Z0-9_-]{1,40}$/.test(slug)) return null;
  return db.bet.findUnique({
    where: { slug },
    select: {
      title: true,
      status: true,
      markets: {
        where: { status: "ACTIVE" },
        orderBy: { sort: "asc" },
        take: 1,
        select: { label: true, result: true, outcomes: { orderBy: { sort: "asc" }, take: 3, select: { key: true, label: true, odds: true, prob: true } } },
      },
    },
  });
}
