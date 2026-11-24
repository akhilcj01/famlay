import { CaretRightIcon, ChartBarIcon, SwordIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { notFound } from "next/navigation";
import { signOutAction } from "@/app/actions";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { BetCard, BetList } from "@/components/BetCard";
import { StakeNumber } from "@/components/StakeNumber";
import { BadgeGrid } from "@/components/BadgeGrid";
import { Streak } from "@/components/Streak";
import { Avatar, ResultDots } from "@/components/ui";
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

  const decided = rec.wins + rec.losses;
  const winPct = decided ? Math.round(rec.winPct * 100) : null;
  const label = "text-[13px] text-ink-3";
  const pill = "press inline-flex h-11 items-center gap-2 rounded-full border border-line bg-surface-2 px-4 text-[14px] font-medium text-ink hover:bg-surface-3";

  return (
    <div>
      <div className="flex items-center gap-3">
        <Avatar id={u.id} name={u.username} size={40} />
        <div className="min-w-0 flex-1">
          <h1 className="title-lg truncate">{u.username}</h1>
          <p className="text-[13px] text-ink-3">Since {u.createdAt.toLocaleDateString(undefined, { month: "short", year: "numeric" })}</p>
        </div>
        {rec.streak.type && rec.streak.count >= 2 && <Streak count={rec.streak.count} type={rec.streak.type} className="!font-sans" />}
      </div>

      {/* The record is the hero; the line under it is the win rate. */}
      <div className="mt-7 flex items-end justify-between gap-4">
        <div>
          <p className={label}>Record</p>
          <p className="num-hero mt-2 flex items-baseline gap-1.5">
            <AnimatedNumber value={rec.wins} className="text-ink" />
            <span className="text-ink-3">–</span>
            <AnimatedNumber value={rec.losses} className="text-ink" />
            {rec.pushes > 0 && <span className="num ml-1 font-sans text-[13px] font-normal text-ink-3">({rec.pushes}P)</span>}
          </p>
        </div>
        <div className="pb-1 text-right">
          <p className="num-lg text-ink-2">
            <AnimatedNumber value={rec.winPct * 100} preset="pct" />
          </p>
          <p className={cn(label, "mt-1")}>Win rate</p>
        </div>
      </div>
      <span className="mt-4 flex h-2 gap-[3px]" aria-hidden>
        {winPct != null && <span className="bar-in h-full rounded-full bg-ink" style={{ width: `${Math.min(97, Math.max(3, winPct))}%` }} />}
        <span className="h-full flex-1 rounded-full bg-surface-3" />
      </span>

      <dl className="mt-6 grid grid-cols-2 border-y border-line py-4">
        <div>
          <dt className={label}>Best streak</dt>
          <dd className="num-md mt-1 text-gold">
            <AnimatedNumber value={rec.bestStreak} preset="streak" />
          </dd>
        </div>
        <div>
          <dt className={label}>Bets called</dt>
          <dd className="num-md mt-1">
            <AnimatedNumber value={created} />
            {pendingPicks > 0 && <span className="ml-1.5 text-[13px] font-normal text-ink-3">· {pendingPicks} live</span>}
          </dd>
        </div>
      </dl>

      {rec.recent.length > 0 && (
        <div className="flex min-h-[52px] items-center justify-between gap-4 border-b border-line py-3">
          <p className={label}>Last 10</p>
          <ResultDots results={rec.recent} />
        </div>
      )}

      {((!isMe && me) || isMe) && (
        <div className="mt-5 flex flex-wrap gap-2">
          {!isMe && me && (
            <Link href={`/rivals/${u.id}`} className={pill}>
              <SwordIcon size={16} aria-hidden />
              You vs {u.username}
            </Link>
          )}
          {isMe && (
            <Link href="/wrapped" className={pill}>
              <ChartBarIcon size={16} aria-hidden />
              My Famlay Wrapped
            </Link>
          )}
        </div>
      )}

      {topStreaks.length > 0 && (
        <>
          <h2 className={cn(label, "mt-10")}>Head-to-head streaks</h2>
          <div className="mt-3 border-t border-line">
            {topStreaks.map((x) => {
              const name = nameOf.get(x.opponentId);
              if (!name) return null;
              const href = me && me.id === u.id ? `/rivals/${x.opponentId}` : `/u/${encodeURIComponent(name)}`;
              return (
                <Link key={x.opponentId} href={href} className="press flex min-h-[52px] items-center gap-3 border-b border-line py-2.5 transition-colors duration-[var(--dur-1)] hover:bg-surface-1">
                  <Avatar id={x.opponentId} name={name} size={24} />
                  <span className="min-w-0 flex-1 truncate text-[15px] text-ink-2">{streakLabel(x, name)}</span>
                  <span className={cn("num-md shrink-0", x.kind === "W" ? "text-gold" : "text-no")}>
                    {x.kind}-{x.count}
                  </span>
                </Link>
              );
            })}
          </div>
        </>
      )}

      {netByStake && (
        <>
          <h2 className={cn(label, "mt-10")}>Net by stake</h2>
          {Object.keys(netByStake).length ? (
            <dl className="mt-3 border-t border-line">
              {Object.entries(netByStake).map(([t, v]) => (
                <div key={t} className="flex min-h-[52px] items-center justify-between gap-4 border-b border-line py-2.5">
                  <dt className="text-[15px] text-ink-2">{STAKES[t as StakeType]?.label}</dt>
                  <dd>
                    <StakeNumber amount={v ?? 0} type={t} className="num-md" />
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="mt-3 border-y border-line py-5 text-[15px] text-ink-2">Nothing settled yet.</p>
          )}
        </>
      )}

      <div id="badges" />
      <div className="mt-10 flex min-h-9 items-center justify-between gap-3">
        <h2 className={label}>
          Badges <span className="num ml-1 text-ink-2">{unlocked.length}</span>
        </h2>
        {isMe && (
          <Link href="/badges" className="chip press">
            All <CaretRightIcon size={12} aria-hidden />
          </Link>
        )}
      </div>
      <div className="mt-3">{unlocked.length ? <BadgeGrid badges={unlocked.slice(0, 6)} /> : <p className="border-y border-line py-5 text-[15px] text-ink-2">No badges yet.</p>}</div>

      <h2 className={cn(label, "mb-3 mt-10")}>Bets</h2>
      {bets.length ? (
        <BetList>
          {bets.map((b) => (
            <BetCard key={b.id} bet={b} template={b.template} myNet={netByBet?.has(b.id) ? netByBet.get(b.id)! : null} />
          ))}
        </BetList>
      ) : (
        <p className="border-y border-line py-5 text-[15px] text-ink-2">No bets yet.</p>
      )}

      {isMe && (
        <div className="mt-10 flex flex-wrap items-center gap-3">
          <Link href="/settings" className="press flex h-11 items-center rounded-full border border-line-strong px-5 text-[14px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
            Settings
          </Link>
          <form action={signOutAction}>
            <button className="press h-11 rounded-full border border-line-strong px-5 text-[14px] font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">Sign out</button>
          </form>
        </div>
      )}
    </div>
  );
}
