import Link from "next/link";
import { redirect } from "next/navigation";
import { ActivityList, activityInclude } from "@/components/ActivityList";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { BetCard, betCardInclude } from "@/components/BetCard";
import { LiveRefresh } from "@/components/LiveRefresh";
import { StakeNumber } from "@/components/StakeNumber";
import { StreakFlame } from "@/components/StreakFlame";
import { ButtonLink, Card, Empty, ResultDots, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { formatAmerican } from "@/lib/odds/american";
import { STAKES, STAKE_TYPES } from "@/lib/stakes";
import { userRecord } from "@/lib/stats";

export const dynamic = "force-dynamic";

export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome");

  const groups = await prisma.groupMember.findMany({ where: { userId: user.id }, select: { groupId: true } });
  const groupIds = groups.map((g) => g.groupId);
  const visible = {
    OR: [{ creatorId: user.id }, { groupId: { in: groupIds } }, { picks: { some: { userId: user.id } } }],
  };
  const [rec, open, recent, activity, myPicks] = await Promise.all([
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
  ]);
  const netByBet = new Map<string, number>();
  myPicks.forEach((p) => netByBet.set(p.betId, (netByBet.get(p.betId) ?? 0) + p.net));
  const needsSettle = open.filter((b) => b.creatorId === user.id);
  const nets = STAKE_TYPES.filter((t) => rec.net[t] != null);
  const ticker = open.flatMap((b) => b.markets.slice(0, 1).flatMap((m) => m.outcomes.map((o) => ({ k: `${b.id}${o.id}`, label: o.label, odds: o.odds }))));

  return (
    <div>
      <LiveRefresh interval={8000} />
      <p className="text-sm text-mute">Welcome back,</p>
      <h1 className="text-2xl font-black tracking-tight">
        {user.username} {user.emoji}
      </h1>

      {/* Ledger */}
      <Card className="mt-4 overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">Your ledger</span>
          <StreakFlame count={rec.streak.count} type={rec.streak.type} />
        </div>
        <div className="grid grid-cols-3 divide-x divide-line">
          <div className="px-4 py-3">
            <p className="text-[11px] text-mute">Record</p>
            <p className="num text-xl font-bold">
              <AnimatedNumber value={rec.wins} className="text-yes" />
              <span className="text-mute">-</span>
              <AnimatedNumber value={rec.losses} className="text-no" />
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] text-mute">Win rate</p>
            <p className="num text-xl font-bold">
              <AnimatedNumber value={rec.winPct * 100} preset="pct" />
            </p>
          </div>
          <div className="px-4 py-3">
            <p className="text-[11px] text-mute">Best run</p>
            <p className="num text-xl font-bold">
              <AnimatedNumber value={rec.bestStreak} preset="streak" />
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2 border-t border-line px-4 py-3">
          {nets.length ? (
            nets.map((t) => (
              <div key={t} className="flex items-baseline gap-1.5">
                <span className="text-sm">{STAKES[t].emoji}</span>
                <StakeNumber amount={rec.net[t] ?? 0} type={t} className="text-lg font-bold" />
              </div>
            ))
          ) : (
            <span className="text-sm text-mute">No settled bets yet — your net will tick here.</span>
          )}
        </div>
        {rec.recent.length > 0 && (
          <div className="border-t border-line px-4 py-2.5">
            <ResultDots results={rec.recent} />
          </div>
        )}
      </Card>

      {ticker.length > 0 && (
        <div className="relative mt-4 overflow-hidden rounded-xl border border-line bg-panel py-2 [mask-image:linear-gradient(90deg,transparent,black_10%,black_90%,transparent)]">
          <div className="animate-ticker flex w-max gap-6 whitespace-nowrap px-3 text-xs">
            {[...ticker, ...ticker].map((t, i) => (
              <span key={i} className="flex items-center gap-1.5">
                <span className="text-mute">{t.label}</span>
                <span className={`num font-bold ${t.odds < 0 ? "text-yes" : "text-no"}`}>{formatAmerican(t.odds)}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      <ButtonLink href="/new" className="mt-4 w-full py-3.5 text-base">
        + Call a new bet
      </ButtonLink>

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
      <div className="space-y-2.5">
        {open.length ? open.map((b) => <BetCard key={b.id} bet={b} template={b.template} />) : <Empty>Nothing open. Start one.</Empty>}
      </div>

      <SectionTitle action={<Link href="/feed" className="text-xs font-semibold text-yes">All →</Link>}>Live activity</SectionTitle>
      <ActivityList items={activity} />

      {recent.length > 0 && (
        <>
          <SectionTitle>Recently settled</SectionTitle>
          <div className="space-y-2.5">
            {recent.map((b) => (
              <BetCard key={b.id} bet={b} template={b.template} myNet={netByBet.has(b.id) ? netByBet.get(b.id)! : null} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
