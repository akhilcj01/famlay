import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { DebtList, SettleUpAll } from "@/components/DebtList";
import { StakeNumber } from "@/components/StakeNumber";
import { Avatar, Card, Empty, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { canUnmarkPaid } from "@/lib/bets";
import { prisma } from "@/lib/db";
import { STAKES, formatStake, type StakeType } from "@/lib/stakes";
import { rivalry, streakLabel } from "@/lib/stats";
import { cn, timeAgo } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function Rivalry({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const me = await getCurrentUser();
  if (!me) redirect(`/welcome?next=/rivals/${id}`);
  const them = await prisma.user.findUnique({ where: { id } });
  if (!them || them.id === me.id) notFound();
  const r = await rivalry(prisma, me.id, them.id);
  const total = r.wins + r.losses;
  const share = total ? r.wins / total : 0.5;
  // Open debts, plus ones I marked paid in the last 24h so "Not settled?" stays reachable here.
  const now = new Date();
  const debts = r.transfers.filter((t) => !t.paidAt || canUnmarkPaid(t, me.id, now));

  return (
    <div>
      <Link href="/rivals" className="text-xs font-semibold text-mute">
        ← Rivals
      </Link>
      <Card className="mt-3 overflow-hidden p-5">
        <div className="flex items-center justify-between">
          <div className="text-center">
            <Avatar emoji={me.emoji} size="xl" />
            <p className="mt-2 text-sm font-bold">You</p>
          </div>
          <div className="text-center">
            <p className="num text-5xl font-black">
              <AnimatedNumber value={r.wins} className="text-yes" />
              <span className="text-mute">-</span>
              <AnimatedNumber value={r.losses} className="text-no" />
            </p>
            <p className="mt-1 text-[11px] uppercase tracking-widest text-mute">All-time</p>
            {r.streak && (
              <p className={cn("num mt-1.5 text-xs font-bold", r.streak.kind === "W" ? "text-yes" : "text-no")}>{streakLabel(r.streak)}</p>
            )}
          </div>
          <div className="text-center">
            <Avatar emoji={them.emoji} size="xl" />
            <p className="mt-2 text-sm font-bold">{them.username}</p>
          </div>
        </div>
        <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-no">
          <div className="bg-yes transition-all duration-1000" style={{ width: `${share * 100}%` }} />
        </div>
      </Card>

      <SectionTitle>Balance</SectionTitle>
      {Object.keys(r.net).length ? (
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(r.net).map(([t, v]) => {
            const out = r.outstanding[t] ?? 0;
            return (
              <Card key={t} className="p-4">
                <p className="text-[11px] text-mute">
                  {STAKES[t as StakeType]?.emoji} {STAKES[t as StakeType]?.label} · all-time
                </p>
                <StakeNumber amount={v ?? 0} type={t} className="text-2xl font-black" />
                <p className="mt-0.5 text-[11px] text-mute">
                  {Math.abs(out) < 0.005 ? "All settled up ✓" : out > 0 ? `${them.username} owes you ${formatStake(out, t)}` : `You owe ${them.username} ${formatStake(-out, t)}`}
                </p>
              </Card>
            );
          })}
        </div>
      ) : (
        <Empty>No stakes have changed hands yet.</Empty>
      )}

      {debts.length > 0 && (
        <>
          <SectionTitle>{r.unpaid.length ? "Open debts" : "Recently settled"}</SectionTitle>
          <DebtList
            meId={me.id}
            debts={debts.map((t) => ({
              id: t.id,
              amount: t.amount,
              stakeType: t.stakeType,
              paidAt: t.paidAt?.toISOString() ?? null,
              canUnmark: canUnmarkPaid(t, me.id, now),
              from: t.from,
              to: t.to,
            }))}
          />
          <div className="mt-3">
            <SettleUpAll ids={r.unpaid.filter((t) => t.stakeType !== "POINTS").map((t) => t.id)} label={`🤝 Settled up with ${them.username}`} />
          </div>
        </>
      )}

      <SectionTitle>Last 10</SectionTitle>
      {r.last10.length ? (
        <div className="space-y-1.5">
          {r.last10.map((g, i) => (
            <Link key={`${g.betId}${i}`} href={`/b/${g.slug}`} className="flex items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-3">
              <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-md text-xs font-black", g.result === "W" ? "bg-yes/15 text-yes" : g.result === "L" ? "bg-no/15 text-no" : "bg-line text-mute")}>
                {g.result}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{g.title}</span>
                <span className="block truncate text-[11px] text-mute">
                  {g.market}: you {g.myPick} · {them.username} {g.theirPick}
                </span>
              </span>
              <span className="shrink-0 text-[11px] text-mute">{timeAgo(g.at)}</span>
            </Link>
          ))}
        </div>
      ) : (
        <Empty>You haven&apos;t taken opposite sides yet.</Empty>
      )}
      {r.open > 0 && <p className="mt-3 text-center text-xs text-mute">{r.open} head-to-head pick{r.open > 1 ? "s" : ""} still open</p>}
    </div>
  );
}
