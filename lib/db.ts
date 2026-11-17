import { PrismaClient } from "@prisma/client";

/**
 * Bet.stakeLabel (a custom stake's text, "loser washes the car") is stake information, private like
 * amounts (lib/market-view.ts canSeeAmounts). The app's client leaves it out of every Bet it returns,
 * nested includes too, so a loader that returns whole Bet rows can never carry it to a page, feed, OG
 * card or JSON by accident. The few insider reads ask for it by name (`select: { stakeLabel: true }`),
 * each behind a participant check: lib/bet-share-data.ts betAmounts and lib/stats.ts rivalry.
 *
 * Bet.context (everything the creator said when making the bet) is left out the same way: only the
 * live-update re-pricer reads it, by name, on the server.
 */
const create = () => new PrismaClient({ omit: { bet: { stakeLabel: true, context: true } } }) as unknown as PrismaClient;

const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? create();
if (process.env.NODE_ENV !== "production") g.prisma = prisma;
