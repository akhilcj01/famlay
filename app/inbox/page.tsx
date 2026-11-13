import { redirect } from "next/navigation";
import { PushControl } from "@/components/PushControl";
import { Empty } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { parseData } from "@/lib/notify-send";
import { vapidFromEnv } from "@/lib/push";
import { cn, timeAgo } from "@/lib/util";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inbox" };

/**
 * In-app inbox: every outbox row, newest first, whether or not it also went out as a push.
 * Opening the page marks rows read; tapping one marks it opened and follows its deep link.
 */
export default async function Inbox() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/inbox");
  const rows = await prisma.notification.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { id: true, data: true, createdAt: true, readAt: true },
  });
  const unread = rows.filter((r) => !r.readAt).map((r) => r.id);
  if (unread.length) await prisma.notification.updateMany({ where: { userId: user.id, id: { in: unread } }, data: { readAt: new Date() } });
  const vapid = vapidFromEnv();

  return (
    <div>
      <h1 className="text-2xl font-black tracking-tight">Inbox</h1>
      <p className="mt-1 text-sm text-mute">Invites, sides taken and friends who joined.</p>
      <PushControl publicKey={vapid?.publicKey ?? null} />
      <div className="mt-4 overflow-hidden rounded-[14px] border border-line bg-panel">
        {rows.length ? (
          <ul className="divide-y divide-line">
            {rows.map((r) => {
              const d = parseData(r.data);
              const isNew = unread.includes(r.id);
              return (
                <li key={r.id}>
                  {/* plain <a>: the open route has a side effect (marks opened), so no prefetch */}
                  <a href={`/inbox/open/${r.id}`} className="press flex items-start gap-3 px-4 py-3.5 hover:bg-panel-2" data-unread={isNew || undefined}>
                    <span aria-hidden className={cn("mt-[7px] h-2 w-2 shrink-0 rounded-full", isNew ? "bg-yes" : "bg-transparent")} />
                    <span className="min-w-0 flex-1">
                      <span className={cn("block truncate text-[15px] leading-snug", isNew ? "font-semibold text-ink" : "font-medium text-ink-2")}>{d.title}</span>
                      {d.body && <span className="mt-0.5 block text-label text-ink-3">{d.body}</span>}
                    </span>
                    <span className="num shrink-0 pt-0.5 text-micro text-ink-3">
                      {isNew && <span className="sr-only">New. </span>}
                      {timeAgo(r.createdAt)}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        ) : (
          <Empty>Nothing yet. When a friend takes the other side or invites you to a bet, it lands here.</Empty>
        )}
      </div>
    </div>
  );
}
