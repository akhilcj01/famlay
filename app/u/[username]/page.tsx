import Link from "next/link";
import { notFound } from "next/navigation";
import { signOutAction } from "@/app/actions";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { BetCard, betCardInclude } from "@/components/BetCard";
import { StakeNumber } from "@/components/StakeNumber";
import { BadgeGrid } from "@/components/BadgeGrid";
import { StreakFlame } from "@/components/StreakFlame";
import { Avatar, ButtonLink, Card, Empty, ResultDots, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { badgeViews } from "@/lib/badges-view";
import { prisma } from "@/lib/db";
import { STAKES, type StakeType } from "@/lib/stakes";
import { userRecord } from "@/lib/stats";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  return { title: decodeURIComponent(username) };
}

export default async function Profile({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const name = decodeURIComponent(username);
  const [u, me] = await Promise.all([
    prisma.user.findUnique({ where: { username: name }, select: { id: true, username: true, emoji: true, createdAt: true } }),
    getCurrentUser(),
  ]);
  if (!u) notFound();
  const isMe = me?.id === u.id;
  const [rec, created, bets, picks, badges] = await Promise.all([
    userRecord(prisma, u.id),
    prisma.bet.count({ where: { creatorId: u.id } }),
    prisma.bet.findMany({
      where: { OR: [{ creatorId: u.id }, { picks: { some: { userId: u.id } } }] },
      include: betCardInclude,
      orderBy: { createdAt: "desc" },
      take: 12,
    }),
    prisma.pick.findMany({ where: { userId: u.id }, select: { betId: true, net: true, result: true } }),
    badgeViews(prisma, u.id),
  ]);
  const unlocked = badges.filter((b) => b.unlockedAt);
  const netByBet = new Map<string, number>();
  picks.forEach((p) => netByBet.set(p.betId, (netByBet.get(p.betId) ?? 0) + p.net));
  const pendingPicks = picks.filter((p) => p.result === "PENDING").length;

  return (
    <div>
      <div className="flex items-center gap-4">
        <Avatar emoji={u.emoji} size="xl" />
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-black tracking-tight">{u.username}</h1>
          <p className="text-xs text-mute">Since {u.createdAt.toLocaleDateString(undefined, { month: "short", year: "numeric" })}</p>
          <div className="mt-1">
            <StreakFlame count={rec.streak.count} type={rec.streak.type} />
          </div>
        </div>
      </div>

      {!isMe && me && (
        <ButtonLink href={`/rivals/${u.id}`} variant="ghost" className="mt-4 w-full">
          ⚔ You vs {u.username}
        </ButtonLink>
      )}

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Stat label="Record">
          <AnimatedNumber value={rec.wins} className="text-yes" />
          <span className="text-mute">-</span>
          <AnimatedNumber value={rec.losses} className="text-no" />
          {rec.pushes > 0 && <span className="ml-1 text-sm text-mute">({rec.pushes}P)</span>}
        </Stat>
        <Stat label="Win rate">
          <AnimatedNumber value={rec.winPct * 100} preset="pct" />
        </Stat>
        <Stat label="Best streak">
          <AnimatedNumber value={rec.bestStreak} preset="streak" className="text-gold" />
        </Stat>
        <Stat label="Bets called">
          <AnimatedNumber value={created} />
          {pendingPicks > 0 && <span className="ml-1 text-sm text-mute">· {pendingPicks} live</span>}
        </Stat>
      </div>

      {isMe && (
        <ButtonLink href="/wrapped" variant="ghost" className="mt-2 w-full">
          🎁 My Callit Wrapped
        </ButtonLink>
      )}

      <div id="badges" />
      <SectionTitle action={isMe ? <Link href="/badges" className="text-xs font-semibold text-yes">All →</Link> : undefined}>
        Badges · {unlocked.length}
      </SectionTitle>
      {unlocked.length ? <BadgeGrid badges={unlocked.slice(0, 6)} /> : <Empty>No badges yet.</Empty>}

      <SectionTitle>Net by stake</SectionTitle>
      {Object.keys(rec.net).length ? (
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(rec.net).map(([t, v]) => (
            <Card key={t} className="p-4">
              <p className="text-[11px] text-mute">
                {STAKES[t as StakeType]?.emoji} {STAKES[t as StakeType]?.label}
              </p>
              <StakeNumber amount={v ?? 0} type={t} className="text-2xl font-black" />
            </Card>
          ))}
        </div>
      ) : (
        <Empty>Nothing settled yet.</Empty>
      )}

      {rec.recent.length > 0 && (
        <>
          <SectionTitle>Last 10</SectionTitle>
          <ResultDots results={rec.recent} />
        </>
      )}

      <SectionTitle>Bets</SectionTitle>
      <div className="space-y-2.5">
        {bets.length ? (
          bets.map((b) => <BetCard key={b.id} bet={b} template={b.template} myNet={netByBet.has(b.id) ? netByBet.get(b.id)! : null} />)
        ) : (
          <Empty>No bets yet.</Empty>
        )}
      </div>

      {isMe && (
        <form action={signOutAction} className="mt-8">
          <button className="w-full rounded-xl border border-line py-3 text-sm font-semibold text-mute">Sign out</button>
        </form>
      )}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <p className="text-[11px] text-mute">{label}</p>
      <p className="num mt-0.5 text-2xl font-black">{children}</p>
    </Card>
  );
}
