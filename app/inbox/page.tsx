import { BellIcon, PlusIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Monogram } from "@/components/market/Monogram";
import { PushControl } from "@/components/PushControl";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { inboxActorKey, inboxLines, noticeRefs } from "@/lib/ledger-view";
import { parseData } from "@/lib/notify-send";
import { vapidFromEnv } from "@/lib/push";
import { cn, timeAgo } from "@/lib/util";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inbox" };

/**
 * In-app inbox (§4.13): every outbox row, newest first, whether or not it also went out as a push.
 * One surface with hairlines. Each row: the actor's monogram, who + what as the primary line, the
 * bet in ink-2, time in mono. Unread rows carry a 6px accent dot and ink weight; read rows ink-2.
 * Opening the page marks rows read; tapping one marks it opened and follows its deep link.
 */
export default async function Inbox() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/inbox");
  const rows = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, type: true, dedupeKey: true, data: true, createdAt: true, readAt: true },
  });
  const unread = rows.filter((r) => !r.readAt).map((r) => r.id);
  if (unread.length) await prisma.notification.updateMany({ where: { userId: user.id, id: { in: unread } }, data: { readAt: new Date() } });
  const vapid = vapidFromEnv();

  // Full names and bet questions from the ids in each dedupe key (push titles are clipped to 30 chars).
  const refs = rows.map((r) => ({ id: r.id, ...noticeRefs(r.type, r.dedupeKey) }));
  const ids = (k: "betId" | "marketId" | "actorId") => [...new Set(refs.map((x) => x[k]).filter((v): v is string => !!v))];
  const [people, bets, markets] = await Promise.all([
    ids("actorId").length ? prisma.user.findMany({ where: { id: { in: ids("actorId") } }, select: { id: true, username: true } }) : [],
    ids("betId").length ? prisma.bet.findMany({ where: { id: { in: ids("betId") } }, select: { id: true, title: true, creator: { select: { id: true, username: true } } } }) : [],
    ids("marketId").length ? prisma.market.findMany({ where: { id: { in: ids("marketId") } }, select: { id: true, bet: { select: { title: true } } } }) : [],
  ]);
  const nameOf = new Map(people.map((u) => [u.id, u.username]));
  const betOf = new Map(bets.map((b) => [b.id, b]));
  const questionOf = new Map(markets.map((m) => [m.id, m.bet.title]));
  const resolved = new Map(
    refs.map((x) => {
      const bet = x.betId ? betOf.get(x.betId) : undefined;
      return [x.id, { actorId: x.actorId ?? bet?.creator.id, actor: (x.actorId && nameOf.get(x.actorId)) || bet?.creator.username, question: bet?.title ?? (x.marketId ? questionOf.get(x.marketId) : undefined) }];
    }),
  );

  return (
    <div data-testid="inbox">
      <h1 className="title-lg">Inbox</h1>
      {rows.length > 0 && <p className="mt-1 text-[15px] text-ink-2">Invites, sides taken and friends who joined.</p>}
      <PushControl publicKey={vapid?.publicKey ?? null} />
      <p className="mt-2 text-[13px] text-ink-3">
        <Link href="/settings" className="inline-flex min-h-11 items-center underline decoration-line-strong underline-offset-4 hover:text-ink">Notification settings</Link>
      </p>
      {rows.length ? (
        <ul className="mt-2 border-t border-line">
          {rows.map((r) => {
            const d = parseData(r.data);
            const ref = resolved.get(r.id);
            const line = inboxLines({ type: r.type, dedupeKey: r.dedupeKey, ...d, actor: ref?.actor ?? d.actor, question: ref?.question ?? d.question });
            const isNew = unread.includes(r.id);
            return (
              <li key={r.id} className="border-b border-line">
                {/* plain <a>: the open route has a side effect (marks opened), so no prefetch */}
                <a
                  href={`/inbox/open/${r.id}`}
                  className="press flex min-h-[60px] items-start gap-3 py-3.5 transition-colors duration-[var(--dur-1)] hover:bg-surface-1"
                  data-unread={isNew || undefined}
                >
                  <span className="relative shrink-0">
                    {line.who ? (
                      <Monogram id={ref?.actorId ?? inboxActorKey({ type: r.type, dedupeKey: r.dedupeKey, actor: line.who })} name={line.who} size={32} />
                    ) : (
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-surface-2 text-ink-3" aria-hidden>
                        <BellIcon size={16} />
                      </span>
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block text-[15px] leading-5", isNew ? "font-medium text-ink" : "text-ink-2")}>{line.primary}</span>
                    {line.secondary && <span className="mt-0.5 block truncate text-[13px] text-ink-3">{line.secondary}</span>}
                  </span>
                  <span className="flex shrink-0 items-center gap-2 pt-0.5">
                    {isNew && <span className="sr-only">New. </span>}
                    <time dateTime={r.createdAt.toISOString()} className="num text-[12px] leading-5 text-ink-3">
                      {timeAgo(r.createdAt)}
                    </time>
                    <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", isNew ? "bg-yes" : "bg-transparent")} />
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="mt-4 border-y border-line py-6">
          <p className="text-[15px] font-medium">No notifications yet</p>
          <p className="mt-1 text-[13px] text-ink-2">Invites, sides taken and friends joining show up here.</p>
          <Link href="/new" className="press mt-4 inline-flex h-11 items-center gap-2 rounded-full bg-ink px-5 text-[14px] font-medium text-bg">
            <PlusIcon size={16} aria-hidden />
            Call a bet
          </Link>
        </div>
      )}
    </div>
  );
}
