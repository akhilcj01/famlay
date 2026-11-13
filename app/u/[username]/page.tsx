import { ChartBarIcon, SwordIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { notFound } from "next/navigation";
import { signOutAction } from "@/app/actions";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { BetCard, BetList } from "@/components/BetCard";
import { StakeNumber } from "@/components/StakeNumber";
import { BadgeGrid } from "@/components/BadgeGrid";
import { Streak } from "@/components/Streak";
import { Avatar, ButtonLink, Card, Empty, ResultDots, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import { shareMetadata } from "@/lib/og";
import { STAKES, type StakeType } from "@/lib/stakes";
import { profileView } from "@/lib/profile-data";
import { streakLabel } from "@/lib/stats";
import { appUrl } from "@/lib/url";
import { cn } from "@/lib/util";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const name = decodeURIComponent(username);
  return shareMetadata({ base: await appUrl(), path: `/u/${encodeURIComponent(name)}`, title: name, description: `${name} on ${APP.name}` });
}

export default async function Profile({ params }: { params: Promise<{ username: string }> }) {
  const { username } = await params;
  const name = decodeURIComponent(username);
  const me = await getCurrentUser();
  // Settled amounts (net by stake, per-bet net) are computed server-side for the owner only.
  const view = await profileView(prisma, name, me?.id ?? null);
  if (!view) notFound();
  const { user: u, isOwner: isMe, record: rec, created, bets, badges, streaks, pendingPicks, netByStake, netByBet } = view;
  // Only streaks worth bragging about (2+), longest first; names for the top three.
  const topStreaks = streaks.filter((x) => x.count >= 2).slice(0, 3);
  const opponents = topStreaks.length
    ? await prisma.user.findMany({ where: { id: { in: topStreaks.map((x) => x.opponentId) } }, select: { id: true, username: true } })
    : [];
  const nameOf = new Map(opponents.map((o) => [o.id, o.username]));
  const unlocked = badges.filter((b) => b.unlockedAt);

  return (
    <div>
      <div className="flex items-center gap-4">
        <Avatar id={u.id} name={u.username} size={64} />
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-medium tracking-tight">{u.username}</h1>
          <p className="text-xs text-mute">Since {u.createdAt.toLocaleDateString(undefined, { month: "short", year: "numeric" })}</p>
          {rec.streak.type && rec.streak.count >= 2 && (
            <div className="mt-1">
              <Streak count={rec.streak.count} type={rec.streak.type} />
            </div>
          )}
        </div>
      </div>

      {!isMe && me && (
        <ButtonLink href={`/rivals/${u.id}`} variant="ghost" className="mt-4 w-full">
          <SwordIcon size={18} aria-hidden />
          You vs {u.username}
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

      {topStreaks.length > 0 && (
        <>
          <SectionTitle>Head-to-head streaks</SectionTitle>
          <div className="divide-y divide-line rounded-[14px] border border-line bg-panel">
            {topStreaks.map((x) => {
              const name = nameOf.get(x.opponentId);
              if (!name) return null;
              const href = me && me.id === u.id ? `/rivals/${x.opponentId}` : `/u/${encodeURIComponent(name)}`;
              return (
                <Link key={x.opponentId} href={href} className="flex items-center gap-3 px-3.5 py-2.5">
                  <span className={cn("num w-9 shrink-0 text-lg font-medium", x.kind === "W" ? "text-yes" : "text-no")}>
                    {x.kind}
                    {x.count}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm text-ink/90">{streakLabel(x, name)}</span>
                </Link>
              );
            })}
          </div>
        </>
      )}

      {isMe && (
        <ButtonLink href="/wrapped" variant="ghost" className="mt-2 w-full">
          <ChartBarIcon size={18} aria-hidden />
          My Callit Wrapped
        </ButtonLink>
      )}

      <div id="badges" />
      <SectionTitle action={isMe ? <Link href="/badges" className="text-xs font-medium text-yes">All →</Link> : undefined}>
        Badges · {unlocked.length}
      </SectionTitle>
      {unlocked.length ? <BadgeGrid badges={unlocked.slice(0, 6)} /> : <Empty>No badges yet.</Empty>}

      {netByStake && (
        <>
          <SectionTitle>Net by stake</SectionTitle>
          {Object.keys(netByStake).length ? (
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(netByStake).map(([t, v]) => (
                <Card key={t} className="p-4">
                  <p className="text-[11px] text-mute">
                    {STAKES[t as StakeType]?.label}
                  </p>
                  <StakeNumber amount={v ?? 0} type={t} className="text-2xl font-medium" />
                </Card>
              ))}
            </div>
          ) : (
            <Empty>Nothing settled yet.</Empty>
          )}
        </>
      )}

      {rec.recent.length > 0 && (
        <>
          <SectionTitle>Last 10</SectionTitle>
          <ResultDots results={rec.recent} />
        </>
      )}

      <SectionTitle>Bets</SectionTitle>
      {bets.length ? (
        <BetList>
          {bets.map((b) => (
            <BetCard key={b.id} bet={b} template={b.template} myNet={netByBet?.has(b.id) ? netByBet.get(b.id)! : null} />
          ))}
        </BetList>
      ) : (
        <Empty>No bets yet.</Empty>
      )}

      {isMe && (
        <form action={signOutAction} className="mt-8">
          <button className="w-full rounded-xl border border-line py-3 text-sm font-medium text-mute">Sign out</button>
        </form>
      )}
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <p className="text-[11px] text-mute">{label}</p>
      <p className="num mt-0.5 text-2xl font-medium">{children}</p>
    </Card>
  );
}
