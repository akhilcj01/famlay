import { CaretRightIcon, QrCodeIcon, UsersThreeIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ActivityList } from "@/components/ActivityList";
import { betCardInclude } from "@/components/BetCard";
import { ColdStart } from "@/components/ColdStart";
import { HomeComposer } from "@/components/home/HomeComposer";
import { HomeLeadMoment } from "@/components/lead/HomeLeadMoment";
import { HomeRail, HomeRailSkeleton } from "@/components/home/HomeRail";
import { LedgerStack, LedgerStackSkeleton } from "@/components/home/LedgerStack";
import { SeasonStrip } from "@/components/home/SeasonStrip";
import { Live } from "@/components/Live";
import { SuggestedBets } from "@/components/SuggestedBets";
import { getCurrentUser } from "@/lib/auth";
import { BADGES } from "@/lib/badges";
import { coldStartIdeas } from "@/lib/cold-start";
import { getFeedForViewer } from "@/lib/feed";
import { inviteCategoryFor } from "@/lib/invite";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { loadSuggestions } from "@/lib/personalize";
import { userRecord } from "@/lib/stats";

export const dynamic = "force-dynamic";

/**
 * Home: my season as the one hero, the line capsule, then every friend and group ledger as hairline
 * rows on the canvas. Open bets, latest results, rival standings and a short activity list follow
 * (a second column at 1280). The ledger view-model is lib/home-ledgers.ts; the UI lives in
 * components/home/*.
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
    prisma.transfer.count({ where: { paidAt: null, OR: [{ fromId: user.id }, { toId: user.id }], stakeType: { in: ["MONEY", "MEALS", "CENTS", "CUSTOM"] } } }),
  ]);
  const netByBet = new Map<string, number>();
  myPicks.forEach((p) => netByBet.set(p.betId, (netByBet.get(p.betId) ?? 0) + p.net));
  const needsSettle = open.filter((b) => b.creatorId === user.id);
  const results = recent.map((b) => ({ id: b.id, slug: b.slug, title: b.title, status: b.status, settledAt: b.settledAt, stakeType: b.stakeType, net: netByBet.has(b.id) ? netByBet.get(b.id)! : null }));
  const label = "text-[13px] text-ink-3";

  return (
    <div className="bleed-desktop">
      <Live topic="feed" />
      <HomeLeadMoment user={user} />
      <h1 className="sr-only">Home</h1>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,360px)] lg:items-start lg:gap-x-16">
        <div className="min-w-0">
          <SeasonStrip username={user.username} rec={rec} open={open.length} />
          <div className="mt-6">
            <HomeComposer />
          </div>
          {suggestions.length > 0 && (
            <section className="mt-2" aria-label="Ideas for you">
              <SuggestedBets initial={suggestions} ai={aiEnabled()} />
            </section>
          )}

          {/* The way in for a friend: QR, share sheet and a prefilled text all live on /invite. */}
          <Link href="/invite" className="press mt-4 flex h-11 items-center gap-2.5 rounded-full border border-line bg-surface-2 px-4 text-[13px] text-ink transition-colors duration-[var(--dur-1)] hover:bg-surface-3" data-invite-entry>
            <UsersThreeIcon size={16} className="shrink-0 text-ink-2" aria-hidden />
            <span className="min-w-0 flex-1 truncate">Invite friends</span>
            <QrCodeIcon size={16} className="shrink-0 text-ink-3" aria-hidden />
          </Link>

          <section className="mt-10">
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className={label}>Ledgers</h2>
              {owed > 0 && (
                <span className={`num ${label}`}>
                  {owed} open IOU{owed === 1 ? "" : "s"}
                </span>
              )}
            </div>
            <Suspense fallback={<LedgerStackSkeleton />}>
              <LedgerStack userId={user.id} />
            </Suspense>
          </section>

          {needsSettle.length > 0 && (
            <section className="mt-10">
              <h2 className={`mb-2 ${label}`}>Waiting on you to settle</h2>
              <ul className="divide-y divide-line border-t border-line">
                {needsSettle.slice(0, 3).map((b) => (
                  <li key={b.id}>
                    <Link href={`/b/${b.slug}`} className="flex min-h-12 items-center gap-3 py-3">
                      <span className="min-w-0 flex-1 truncate text-[15px] text-ink">{b.title}</span>
                      <span className="flex shrink-0 items-center gap-1 text-[13px] text-ink">
                        Settle
                        <CaretRightIcon size={12} className="text-ink-3" aria-hidden />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>

        <aside className="mt-10 min-w-0 lg:mt-0" aria-label="Your open picks and standings">
          <Suspense fallback={<HomeRailSkeleton />}>
            <HomeRail userId={user.id} open={open} results={results} badges={{ have: badges.length, of: BADGES.length }}>
              <section>
                <div className="mb-4 flex items-baseline justify-between border-b border-line pb-2">
                  <h2 className={label}>Live activity</h2>
                  <Link href="/feed" className="relative text-[13px] text-ink-2 after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] hover:text-ink">
                    See all
                  </Link>
                </div>
                <ActivityList items={activity} viewerId={user.id} />
              </section>
            </HomeRail>
          </Suspense>
        </aside>
      </div>
    </div>
  );
}
