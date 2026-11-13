import { ScalesIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Suspense } from "react";
import { QuoteStrip, type Quote } from "@/components/QuoteStrip";
import { redirect } from "next/navigation";
import { ActivityList, activityInclude } from "@/components/ActivityList";
import { betCardInclude } from "@/components/BetCard";
import { ColdStart } from "@/components/ColdStart";
import { HomeComposer } from "@/components/home/HomeComposer";
import { HomeLeadMoment } from "@/components/lead/HomeLeadMoment";
import { HomeRail, HomeRailSkeleton } from "@/components/home/HomeRail";
import { LedgerStack, LedgerStackSkeleton } from "@/components/home/LedgerStack";
import { SeasonStrip } from "@/components/home/SeasonStrip";
import { Live } from "@/components/Live";
import { SuggestedBets } from "@/components/SuggestedBets";
import { SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { BADGES } from "@/lib/badges";
import { coldStartIdeas } from "@/lib/cold-start";
import { getFeedForViewer } from "@/lib/feed";
import { inviteCategoryFor } from "@/lib/invite";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { loadSuggestions } from "@/lib/personalize";
import { moveFromHistory } from "@/lib/market-view";
import { userRecord } from "@/lib/stats";

export const dynamic = "force-dynamic";

/**
 * Home: a stack of ledgers (DIRECTION §3.2, §4.14). Line control, my season, the quote strip, then
 * every friend and group ledger in one surface; needs-you rows, ideas and a compact activity list
 * under it. At 1280 a right column holds open picks, rival standings and latest results.
 * The ledger view-model is lib/home-ledgers.ts; the UI lives in components/home/*.
 */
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
    getFeedForViewer(user.id, { take: 6 }),
    prisma.pick.findMany({ where: { userId: user.id }, select: { betId: true, net: true } }),
    loadSuggestions(prisma, user, 4),
    prisma.userBadge.findMany({ where: { userId: user.id }, orderBy: { unlockedAt: "desc" } }),
    prisma.transfer.count({ where: { paidAt: null, OR: [{ fromId: user.id }, { toId: user.id }], stakeType: { in: ["MONEY", "MEALS", "CENTS"] } } }),
  ]);
  const netByBet = new Map<string, number>();
  myPicks.forEach((p) => netByBet.set(p.betId, (netByBet.get(p.betId) ?? 0) + p.net));
  const needsSettle = open.filter((b) => b.creatorId === user.id);
  // Quote strip: the lead market's prices on each open bet, with movement only where OddsTick history exists.
  const quoteOutcomes = open.flatMap((b) => b.markets.slice(0, 1).flatMap((m) => m.outcomes.map((o) => ({ b, o }))));
  const ticks = quoteOutcomes.length
    ? await prisma.oddsTick.findMany({ where: { outcomeId: { in: quoteOutcomes.map((x) => x.o.id) } }, orderBy: { createdAt: "asc" }, select: { outcomeId: true, prob: true } })
    : [];
  const historyOf = new Map<string, number[]>();
  for (const t of ticks) historyOf.set(t.outcomeId, [...(historyOf.get(t.outcomeId) ?? []), t.prob]);
  const ticker: Quote[] = quoteOutcomes.map(({ b, o }) => ({ k: `${b.id}${o.id}`, slug: b.slug, label: o.label, odds: o.odds, move: moveFromHistory(historyOf.get(o.id) ?? [], o.prob) }));
  const results = recent.map((b) => ({ id: b.id, slug: b.slug, title: b.title, status: b.status, settledAt: b.settledAt, stakeType: b.stakeType, net: netByBet.has(b.id) ? netByBet.get(b.id)! : null }));

  return (
    <div className="bleed-desktop">
      <Live topic="feed" />
      <HomeLeadMoment user={user} />
      <h1 className="sr-only">Home</h1>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_304px] lg:items-start lg:gap-x-10">
        <div className="min-w-0">
          <HomeComposer />
          <SeasonStrip username={user.username} rec={rec} />
          {ticker.length > 0 && <QuoteStrip quotes={ticker} />}

          <SectionTitle action={owed > 0 ? <span className="num-sm text-ink-2">{owed} open IOU{owed === 1 ? "" : "s"}</span> : undefined}>Ledgers</SectionTitle>
          <Suspense fallback={<LedgerStackSkeleton />}>
            <LedgerStack userId={user.id} />
          </Suspense>

          {needsSettle.length > 0 && (
            <>
              <SectionTitle>Waiting on you to settle</SectionTitle>
              <ul className="raised divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1">
                {needsSettle.slice(0, 3).map((b) => (
                  <li key={b.id} className="border-l-2 border-l-gold">
                    <Link href={`/b/${b.slug}`} className="flex min-h-12 items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                      <span className="min-w-0 flex-1 truncate text-body">{b.title}</span>
                      <span className="flex shrink-0 items-center gap-1.5 text-label font-semibold text-ink">
                        <ScalesIcon size={16} aria-hidden />
                        Settle
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        <aside className="mt-7 lg:sticky lg:top-[72px] lg:row-span-2 lg:mt-0" aria-label="Your open picks and standings">
          <Suspense fallback={<HomeRailSkeleton />}>
            <HomeRail userId={user.id} results={results} badges={{ have: badges.length, of: BADGES.length }} />
          </Suspense>
        </aside>

        <div className="min-w-0">
          {suggestions.length > 0 && (
            <>
              <SectionTitle>Ideas for you</SectionTitle>
              <SuggestedBets initial={suggestions} ai={aiEnabled()} />
            </>
          )}

          <SectionTitle action={<Link href="/feed" className="flex h-11 items-center text-label text-ink-2 hover:text-ink">See all</Link>}>Live activity</SectionTitle>
          <ActivityList items={activity} viewerId={user.id} />
        </div>
      </div>
    </div>
  );
}
