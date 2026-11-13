import { CaretRightIcon, ChartBarIcon, MedalIcon, PlusIcon, UsersThreeIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { QuoteStrip, type Quote } from "@/components/QuoteStrip";
import { redirect } from "next/navigation";
import { ActivityList, activityInclude } from "@/components/ActivityList";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { BetCard, BetList, betCardInclude } from "@/components/BetCard";
import { ColdStart } from "@/components/ColdStart";
import { Live } from "@/components/Live";
import { StakeNumber } from "@/components/StakeNumber";
import { SuggestedBets } from "@/components/SuggestedBets";
import { ButtonLink, Card, Empty, ResultDots, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { BADGE_BY_ID, BADGES } from "@/lib/badges";
import { coldStartIdeas } from "@/lib/cold-start";
import { inviteCategoryFor } from "@/lib/invite";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { loadSuggestions } from "@/lib/personalize";
import { moveFromHistory, streakText } from "@/lib/market-view";
import { STAKE_TYPES } from "@/lib/stakes";
import { userRecord } from "@/lib/stats";

export const dynamic = "force-dynamic";

/** Net by stake: the unit is the text in the number ("+40 pts", "+$25.68", "−2 meals", "+41¢"), never a glyph (§2.4). */
const STAKE_NAME: Record<string, string> = { POINTS: "Points", MONEY: "IOU dollars", MEALS: "Meals", CENTS: "Cents" };

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome");

  const groups = await prisma.groupMember.findMany({ where: { userId: user.id }, select: { groupId: true } });
  const groupIds = groups.map((g) => g.groupId);

  // Cold start (R13 §2, DIRECTION §4.12 B): no group, and no bet created or picked.
  if (groupIds.length === 0) {
    const [created, picked] = await Promise.all([prisma.bet.count({ where: { creatorId: user.id } }), prisma.pick.count({ where: { userId: user.id } })]);
    if (created === 0 && picked === 0) {
      const ideas = coldStartIdeas({ inviteCategory: await inviteCategoryFor(prisma, user.id).catch(() => null) });
      return <ColdStart username={user.username} ideas={ideas} />;
    }
  }
  const visible = {
    OR: [{ creatorId: user.id }, { groupId: { in: groupIds } }, { picks: { some: { userId: user.id } } }],
  };
  const [rec, open, recent, activity, myPicks, { suggestions }, badges, owed] = await Promise.all([
    userRecord(prisma, user.id),
    prisma.bet.findMany({ where: { status: "OPEN", ...visible }, include: betCardInclude, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.bet.findMany({ where: { status: { not: "OPEN" }, ...visible }, include: betCardInclude, orderBy: { settledAt: "desc" }, take: 5 }),
    prisma.activity.findMany({
      where: { OR: [{ groupId: { in: groupIds } }, { userId: user.id }, { bet: visible }] },
      include: activityInclude,
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    prisma.pick.findMany({ where: { userId: user.id }, select: { betId: true, net: true } }),
    loadSuggestions(prisma, user, 4),
    prisma.userBadge.findMany({ where: { userId: user.id }, orderBy: { unlockedAt: "desc" } }),
    prisma.transfer.count({ where: { paidAt: null, OR: [{ fromId: user.id }, { toId: user.id }], stakeType: { in: ["MONEY", "MEALS", "CENTS"] } } }),
  ]);
  const isNew = groupIds.length === 0 && open.length === 0 && recent.length === 0;
  const netByBet = new Map<string, number>();
  myPicks.forEach((p) => netByBet.set(p.betId, (netByBet.get(p.betId) ?? 0) + p.net));
  const needsSettle = open.filter((b) => b.creatorId === user.id);
  const nets = STAKE_TYPES.filter((t) => rec.net[t] != null);
  // Quote strip: the lead market's prices on each open bet, with movement only where OddsTick history exists.
  const quoteOutcomes = open.flatMap((b) => b.markets.slice(0, 1).flatMap((m) => m.outcomes.map((o) => ({ b, o }))));
  const ticks = quoteOutcomes.length
    ? await prisma.oddsTick.findMany({ where: { outcomeId: { in: quoteOutcomes.map((x) => x.o.id) } }, orderBy: { createdAt: "asc" }, select: { outcomeId: true, prob: true } })
    : [];
  const historyOf = new Map<string, number[]>();
  for (const t of ticks) historyOf.set(t.outcomeId, [...(historyOf.get(t.outcomeId) ?? []), t.prob]);
  const ticker: Quote[] = quoteOutcomes.map(({ b, o }) => ({ k: `${b.id}${o.id}`, slug: b.slug, label: o.label, odds: o.odds, move: moveFromHistory(historyOf.get(o.id) ?? [], o.prob) }));

  return (
    <div>
      <Live topic="feed" />
      <p className="text-label text-ink-2">Welcome back,</p>
      <h1 className="title-lg">{user.username}</h1>

      {/* Ledger (§3.2): one surface, hairlines, typographic streak, stake units as text. */}
      <section aria-label="Your ledger" className="raised mt-4 overflow-hidden rounded-[14px] border border-line bg-surface-1">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <h2 className="text-label font-semibold">Your ledger</h2>
          {rec.streak.type && rec.streak.count >= 2 && (
            <span className={`num-mono text-[13px] ${rec.streak.type === "W" ? "text-gold" : "text-no"}`} aria-label={`${rec.streak.type === "W" ? "Win" : "Loss"} streak of ${rec.streak.count}`}>
              {streakText({ kind: rec.streak.type, count: rec.streak.count })}
            </span>
          )}
        </div>
        <div className="grid grid-cols-3 divide-x divide-line">
          <div className="px-4 py-3">
            <p className="text-micro text-ink-3">Record</p>
            <p className="num mt-1 text-xl font-bold">
              <AnimatedNumber value={rec.wins} />
              <span className="text-ink-3">-</span>
              <AnimatedNumber value={rec.losses} />
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-micro text-ink-3">Win rate</p>
            <p className="num mt-1 text-xl font-bold">
              <AnimatedNumber value={rec.winPct * 100} preset="pct" />
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-micro text-ink-3">Best run</p>
            <p className="num mt-1 text-xl font-bold">W-{rec.bestStreak}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-3 border-t border-line px-4 py-3">
          {nets.length ? (
            nets.map((t) => (
              <div key={t} className="flex items-baseline" title={STAKE_NAME[t]}>
                <StakeNumber amount={rec.net[t] ?? 0} type={t} className="text-lg font-semibold" />
              </div>
            ))
          ) : (
            <span className="text-label text-ink-2">No settled bets yet. Your net shows here after the first result.</span>
          )}
        </div>
        {rec.recent.length > 0 && (
          <div className="border-t border-line px-4 py-2.5">
            <ResultDots results={rec.recent} />
          </div>
        )}
      </section>

      {ticker.length > 0 && <QuoteStrip quotes={ticker} />}

      <Link href="/new" className="press mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-ink text-body font-semibold text-bg">
        <PlusIcon size={18} weight="bold" aria-hidden />
        Call a new bet
      </Link>

      {isNew && (
        <Card className="mt-4 p-4">
          <p className="text-sm font-bold">Get your crew in</p>
          <p className="mt-1 text-xs text-mute">Bets are better with friends. Start a group and drop the invite link in your group chat.</p>
          <ButtonLink href="/groups" variant="ghost" className="mt-3 w-full">
            <UsersThreeIcon size={18} aria-hidden />
            Start a group
          </ButtonLink>
        </Card>
      )}

      {owed > 0 && (
        <Link href="/rivals" className="mt-4 flex items-center justify-between rounded-xl border border-gold/30 bg-gold/5 px-3.5 py-3 text-sm">
          <span className="font-semibold">
            {owed} open debt{owed > 1 ? "s" : ""} to settle up
          </span>
          <span className="text-xs font-bold text-gold">Settle up →</span>
        </Link>
      )}

      {suggestions.length > 0 && (
        <>
          <SectionTitle>Suggested bets for you</SectionTitle>
          <SuggestedBets initial={suggestions} ai={aiEnabled()} />
        </>
      )}

      {needsSettle.length > 0 && (
        <>
          <SectionTitle>Waiting on you to settle</SectionTitle>
          <div className="space-y-2">
            {needsSettle.slice(0, 3).map((b) => (
              <Link key={b.id} href={`/b/${b.slug}`} className="flex items-center justify-between rounded-xl border border-gold/30 bg-gold/5 px-3.5 py-3 text-sm">
                <span className="truncate font-semibold">{b.title}</span>
                <span className="shrink-0 text-xs font-bold text-gold">Settle →</span>
              </Link>
            ))}
          </div>
        </>
      )}

      <SectionTitle>Open bets</SectionTitle>
      {open.length ? (
        <BetList>
          {open.map((b) => (
            <BetCard key={b.id} bet={b} template={b.template} />
          ))}
        </BetList>
      ) : (
        <Empty>Nothing open. Start one.</Empty>
      )}

      <SectionTitle action={<Link href="/badges" className="text-label text-ink-2 hover:text-ink">See all</Link>}>
        Badges · {badges.length}/{BADGES.length}
      </SectionTitle>
      <div className="flex flex-wrap items-center gap-2">
        {badges.slice(0, 6).map((b) => {
          const d = BADGE_BY_ID.get(b.badge);
          return d ? (
            <Link key={b.id} href="/badges" title={d.desc} className="press flex h-11 items-center gap-1.5 rounded-[10px] border border-line bg-surface-1 px-3 text-label hover:border-line-strong">
              <MedalIcon size={16} className="text-gold" aria-hidden />
              {d.name}
            </Link>
          ) : null;
        })}
        {badges.length === 0 && <Empty>Lock in your first pick to earn a badge.</Empty>}
      </div>

      <Link href="/wrapped" className="press raised mt-4 flex items-center gap-3 rounded-[14px] border border-line bg-surface-1 p-4 hover:border-line-strong">
        <span className="grid h-11 w-11 place-items-center rounded-[10px] bg-surface-2 text-ink" aria-hidden>
          <ChartBarIcon size={20} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-body font-semibold">Your Callit Wrapped</span>
          <span className="block text-label text-ink-2">Win rate, biggest hit, your nemesis. Share the cards.</span>
        </span>
        <CaretRightIcon size={18} className="text-ink-3" aria-hidden />
      </Link>

      <SectionTitle action={<Link href="/feed" className="text-label text-ink-2 hover:text-ink">See all</Link>}>Live activity</SectionTitle>
      <ActivityList items={activity} viewerId={user.id} />

      {recent.length > 0 && (
        <>
          <SectionTitle>Recently settled</SectionTitle>
          <BetList>
            {recent.map((b) => (
              <BetCard key={b.id} bet={b} template={b.template} myNet={netByBet.has(b.id) ? netByBet.get(b.id)! : null} />
            ))}
          </BetList>
        </>
      )}
    </div>
  );
}
