import { existsSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import { awardBadgesFor } from "../lib/badges";
import { castVote, createBet, markPaid, placePick, proposeLine, proposeSettlement, settleBet } from "../lib/bets";
import { parseBetText } from "../lib/nl/parse";
import { defaultTitle, generateLines } from "../lib/odds";
import type { BetInput, OddsResult } from "../lib/odds/types";
import { seedRefusal } from "../lib/seed-guard";

// Dev only (PRD R11). Refuse before a client exists: never in production, never against Postgres.
// Prisma reads .env by itself later, so load it here first or a Postgres URL in .env would slip by.
if (!process.env.DATABASE_URL && existsSync(".env")) process.loadEnvFile(".env");
const refusal = seedRefusal(process.env);
if (refusal) {
  console.error(`[seed] ${refusal}`);
  process.exit(1);
}
// `tsx prisma/seed.ts --check` only runs the guard: npm run setup calls it before `db push`.
if (process.argv.includes("--check")) process.exit(0);

const db = new PrismaClient();
const daysAgo = (d: number, h = 0) => new Date(Date.now() - d * 86400_000 - h * 3600_000);

async function main() {
  console.log("Resetting demo data…");
  await db.settleVote.deleteMany();
  await db.settleProposal.deleteMany();
  await db.userBadge.deleteMany();
  await db.oddsTick.deleteMany();
  await db.session.deleteMany();
  await db.rateHit.deleteMany();
  await db.activity.deleteMany();
  await db.transfer.deleteMany();
  await db.pick.deleteMany();
  await db.outcome.deleteMany();
  await db.market.deleteMany();
  await db.bet.deleteMany();
  await db.groupMember.deleteMany();
  await db.group.deleteMany();
  await db.user.deleteMany();

  const mk = (username: string, d: number) =>
    // Demo users have no email/password: they only exist for the dev-only "continue as" login.
    // No emoji: avatars are monograms from id + username.
    db.user.create({ data: { username, usernameKey: username.toLowerCase(), isDemo: true, createdAt: daysAgo(d) } });
  const akhil = await mk("Akhil", 30);
  const aj = await mk("AJ", 30);
  const rishi = await mk("Rishi", 29);
  const tj = await mk("TJ", 28);
  const U = { akhil, aj, rishi, tj };
  for (const u of Object.values(U))
    await db.activity.create({ data: { type: "JOINED", text: "joined", userId: u.id, createdAt: u.createdAt } });

  const group = await db.group.create({
    data: { name: "Sunday Run Club", iconKey: "Basketball", inviteCode: "sundayrun", createdAt: daysAgo(28) },
  });
  for (const u of Object.values(U)) await db.groupMember.create({ data: { userId: u.id, groupId: group.id, joinedAt: daysAgo(28) } });
  await db.activity.create({
    data: { type: "GROUP_CREATED", text: `started ${group.name}`, userId: akhil.id, groupId: group.id, createdAt: daysAgo(28) },
  });

  type PickSpec = [keyof typeof U, string, string]; // user, marketKey, outcomeKey
  async function bet(opts: {
    creator: keyof typeof U;
    input?: BetInput;
    text?: string;
    settleMode?: "CREATOR" | "VOTE";
    lineMode?: "OPEN" | "APPROVAL";
    stakeType: string;
    stakeAmount: number;
    group?: boolean;
    ago: number;
    picks: PickSpec[];
    settle?: Record<string, string>; // marketKey -> outcomeKey | PUSH
    title?: string;
  }) {
    const parsed = opts.text ? parseBetText(opts.text, { me: U[opts.creator].username, friends: ["Akhil", "AJ", "Rishi", "TJ"] }) : null;
    const input = parsed?.input ?? opts.input!;
    const lines: OddsResult = parsed ?? generateLines(input);
    const keep = new Set(opts.picks.map((p) => p[1]).concat(Object.keys(opts.settle ?? {})));
    const markets = lines.markets.filter((m, i) => i === 0 || keep.has(m.key));
    const b = await createBet(db, {
      creatorId: U[opts.creator].id,
      title: opts.title ?? parsed?.title ?? defaultTitle(input),
      input,
      category: parsed?.category,
      settleMode: opts.settleMode,
      lineMode: opts.lineMode,
      markets,
      why: lines.why,
      source: lines.source,
      stakeType: opts.stakeType,
      stakeAmount: opts.stakeAmount,
      groupId: opts.group === false ? null : group.id,
      createdAt: daysAgo(opts.ago),
    });
    const full = await db.market.findMany({ where: { betId: b.id }, include: { outcomes: true } });
    let h = 1;
    for (const [user, mKey, oKey] of opts.picks) {
      const m = full.find((x) => x.key === mKey)!;
      const o = m.outcomes.find((x) => x.key === oKey)!;
      await placePick(db, { userId: U[user].id, outcomeId: o.id, createdAt: daysAgo(opts.ago, -h++ * 0.2), localHour: 20 });
    }
    if (opts.settle) {
      const results: Record<string, string> = {};
      for (const m of full) results[m.id] = opts.settle[m.key] ?? "PUSH";
      await settleBet(db, { userId: U[opts.creator].id, betId: b.id, results, at: daysAgo(opts.ago - 0.5) });
    }
    return b;
  }

  // ---- Settled history ----
  await bet({
    creator: "aj",
    ago: 21,
    stakeType: "MONEY",
    stakeAmount: 10,
    input: { template: "VIDEO_GAME", game: "FC 26", playerA: "AJ", playerB: "Rishi", teamA: "real-madrid", teamB: "barcelona", skill: 0 },
    picks: [["aj", "ml", "a"], ["rishi", "ml", "b"], ["akhil", "ml", "b"], ["tj", "ml", "a"], ["akhil", "total", "over"], ["tj", "total", "under"]],
    settle: { ml: "b", total: "over" },
  });
  await bet({
    creator: "akhil",
    ago: 17,
    stakeType: "MEALS",
    stakeAmount: 1,
    title: "Akhil vs TJ · FIFA rematch",
    input: { template: "H2H", activity: "FIFA", playerA: "Akhil", playerB: "TJ", wins: 7, games: 10, skill: 0, bestOf: 1 },
    picks: [["akhil", "ml", "a"], ["tj", "ml", "b"]],
    settle: { ml: "b" },
  });
  await bet({
    creator: "akhil",
    ago: 12,
    stakeType: "MONEY",
    stakeAmount: 5,
    title: "AJ 8/20 vs Rishi 12/20 · 15 threes each",
    input: { template: "SHOOTING", shotType: "threes", playerA: "AJ", playerB: "Rishi", aMade: 8, aAttempts: 20, bMade: 12, bAttempts: 20, shotsEach: 15 },
    picks: [["aj", "ml", "a"], ["rishi", "ml", "b"], ["tj", "ml", "a"], ["tj", "total", "over"], ["akhil", "total", "under"]],
    settle: { ml: "b", total: "under" },
  });
  await bet({
    creator: "rishi",
    ago: 9,
    stakeType: "POINTS",
    stakeAmount: 100,
    input: { template: "CUSTOM", question: "TJ shows up on time Saturday", sideA: "On time", sideB: "Late", gut: 25 },
    picks: [["tj", "ml", "a"], ["akhil", "ml", "b"], ["aj", "ml", "b"], ["rishi", "ml", "b"]],
    settle: { ml: "b" },
  });
  await bet({
    creator: "akhil",
    ago: 6,
    stakeType: "MONEY",
    stakeAmount: 5,
    input: { template: "H2H", activity: "Ping pong", playerA: "Akhil", playerB: "AJ", wins: 6, games: 10, skill: 1, bestOf: 3 },
    picks: [["akhil", "ml", "a"], ["aj", "ml", "b"], ["rishi", "ml", "b"], ["tj", "distance", "yes"]],
    settle: { ml: "a", distance: "no" },
  });
  await bet({
    creator: "tj",
    ago: 3,
    stakeType: "MONEY",
    stakeAmount: 10,
    input: { template: "VIDEO_GAME", game: "FC 26", playerA: "Akhil", playerB: "TJ", teamA: "man-city", teamB: "liverpool", skill: 1, h2hWins: 7, h2hGames: 10 },
    picks: [["akhil", "ml", "a"], ["tj", "ml", "b"], ["aj", "ml", "draw"], ["rishi", "total", "under"], ["aj", "total", "over"]],
    settle: { ml: "a", total: "over" },
  });
  await bet({
    creator: "aj",
    ago: 1.5,
    stakeType: "CENTS",
    stakeAmount: 50,
    group: false,
    input: { template: "CUSTOM", question: "Akhil beats AJ at Mario Kart Rainbow Road", sideA: "Akhil", sideB: "AJ", gut: 55 },
    picks: [["akhil", "ml", "a"], ["aj", "ml", "b"]],
    settle: { ml: "a" },
  });

  await bet({
    creator: "rishi",
    ago: 4,
    stakeType: "MEALS",
    stakeAmount: 1,
    text: "Catan game night, Akhil, AJ, Rishi and TJ",
    picks: [["akhil", "winner", "p0"], ["aj", "winner", "p1"], ["rishi", "winner", "p2"], ["tj", "winner", "p1"]],
    settle: { winner: "p2" },
  });
  await bet({
    creator: "aj",
    ago: 2,
    stakeType: "MONEY",
    stakeAmount: 5,
    text: "TJ vs AJ, who eats a burrito faster",
    picks: [["tj", "ml", "a"], ["aj", "ml", "b"], ["akhil", "ml", "b"], ["rishi", "ml", "a"]],
    settle: { ml: "a" },
  });

  // ---- Open bets ----
  await bet({
    creator: "rishi",
    ago: 0.4,
    stakeType: "MONEY",
    stakeAmount: 10,
    input: { template: "VIDEO_GAME", game: "FC 26", playerA: "Rishi", playerB: "TJ", teamA: "arsenal", teamB: "psg", skill: -1 },
    picks: [["rishi", "ml", "a"], ["tj", "ml", "b"], ["akhil", "total", "over"]],
  });
  await bet({
    creator: "tj",
    ago: 0.2,
    stakeType: "MEALS",
    stakeAmount: 1,
    input: { template: "SHOOTING", shotType: "free throws", playerA: "TJ", playerB: "Akhil", aMade: 14, aAttempts: 20, bMade: 11, bAttempts: 20, shotsEach: 15 },
    picks: [["tj", "ml", "a"], ["aj", "total", "under"]],
  });
  await bet({
    creator: "akhil",
    ago: 0.05,
    stakeType: "CENTS",
    stakeAmount: 25,
    input: { template: "CUSTOM", question: "Rishi runs the half marathon under 2 hours", sideA: "Sub-2", sideB: "Over 2h", gut: 40 },
    picks: [["rishi", "ml", "a"]],
  });

  // Group-vote bet with a result up for a vote, and a proposed line waiting on the creator.
  const vote = await bet({
    creator: "tj",
    ago: 0.3,
    stakeType: "POINTS",
    stakeAmount: 100,
    settleMode: "VOTE",
    lineMode: "APPROVAL",
    text: "Rishi does the dishes before 9pm",
    picks: [["rishi", "yn", "yes"], ["aj", "yn", "no"], ["tj", "yn", "no"]],
  });
  const vm = await db.market.findFirstOrThrow({ where: { betId: vote.id } });
  await proposeSettlement(db, { userId: U.aj.id, betId: vote.id, results: { [vm.id]: "no" }, at: daysAgo(0.1) });
  await castVote(db, { userId: U.rishi.id, proposalId: (await db.settleProposal.findFirstOrThrow({ where: { betId: vote.id } })).id, vote: "DISPUTE", reason: "I finished at 8:58", at: daysAgo(0.08) });
  const fifa = await db.bet.findFirstOrThrow({ where: { status: "OPEN", template: "VIDEO_GAME" } });
  await proposeLine(db, {
    userId: U.aj.id,
    betId: fifa.id,
    label: "Rishi scores a bicycle kick",
    kind: "prop",
    line: null,
    outcomes: [
      { label: "Yes", prob: 0.1 },
      { label: "No", prob: 0.9 },
    ],
  });

  // Some debts already settled up.
  const paid = await db.transfer.findMany({ where: { fromId: U.rishi.id }, take: 2 });
  if (paid.length) await markPaid(db, { userId: U.rishi.id, transferIds: paid.map((t) => t.id), at: daysAgo(1) });
  await awardBadgesFor(db, Object.values(U).map((u) => u.id));

  console.log(`Seeded 4 demo users, 1 group (/join/sundayrun), ${await db.bet.count()} bets.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
