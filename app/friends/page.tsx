import { CaretRightIcon, QrCodeIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { createGroupAction } from "@/app/actions";
import { GroupIconPicker } from "@/components/GroupIconPicker";
import { GroupMark } from "@/components/GroupMark";
import { homeRows } from "@/components/home/data";
import { LedgerRowView, LedgerStackSkeleton } from "@/components/home/LedgerStack";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Friends" };

/** Every friend ledger (§3.2 row anatomy, friend rows only): open IOUs first, then latest activity. */
async function RivalRows({ userId }: { userId: string }) {
  const rows = (await homeRows(userId)).filter((r) => r.kind === "friend");
  if (!rows.length)
    return (
      <div className="border-y border-line py-5">
        <p className="text-[15px] font-medium">No rivalries yet</p>
        <p className="mt-1 text-[13px] text-ink-2">Take the other side of a friend&apos;s line and your head-to-head starts here.</p>
        <Link href="/invite" className="chip mt-4 text-ink">
          <QrCodeIcon size={16} aria-hidden />
          Invite a friend
        </Link>
      </div>
    );
  return (
    <ul className="-mx-4 divide-y divide-line border-y border-line" aria-label="Rivalries">
      {rows.map((r, i) => (
        <LedgerRowView key={r.id} row={r} index={i} />
      ))}
    </ul>
  );
}

/** Everyone you bet with: each friend head to head, then your groups. */
export default async function Friends({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/friends");
  const { error } = await searchParams;
  const groups = await prisma.group.findMany({
    where: { members: { some: { userId: user.id } } },
    include: { _count: { select: { members: true, bets: true } }, bets: { where: { status: "OPEN" }, select: { id: true } } },
    orderBy: { createdAt: "asc" },
  });
  return (
    <div>
      <h1 className="title-lg">Friends</h1>
      <p className="mt-1 text-[15px] text-ink-2">You against each friend, and the groups you bet in.</p>
      <h2 className="mt-6 text-[13px] text-ink-3">Head to head</h2>
      <div className="mt-2">
        <Suspense fallback={<LedgerStackSkeleton />}>
          <RivalRows userId={user.id} />
        </Suspense>
      </div>
      <h2 className="mt-8 text-[13px] text-ink-3">Groups</h2>
      {error === "invite" && <p className="mt-3 text-[13px] text-no">That invite link isn&apos;t valid.</p>}
      {error === "rate" && <p className="mt-3 text-[13px] text-no">Slow down a sec and try again.</p>}

      {groups.length ? (
        <ul className="mt-2 border-t border-line">
          {groups.map((g) => (
            <li key={g.id} className="border-b border-line">
              <Link href={`/groups/${g.id}`} className="press flex min-h-[68px] items-center gap-3 py-3 transition-colors duration-[var(--dur-1)] hover:bg-surface-1">
                <GroupMark id={g.id} iconKey={g.iconKey} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[16px] font-medium tracking-[-0.01em] text-ink">{g.name}</span>
                  <span className="num mt-0.5 block text-[13px] text-ink-3">
                    {g._count.members} members · {g._count.bets} bets
                  </span>
                </span>
                {g.bets.length > 0 && (
                  <span className="num flex shrink-0 items-center gap-1.5 text-[13px] text-ink-2">
                    <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-yes" />
                    {g.bets.length} open
                  </span>
                )}
                <CaretRightIcon size={14} className="shrink-0 text-ink-3" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-2 border-y border-line py-5">
          <p className="text-[15px] text-ink-2">No groups yet. Get an invite link and a friend who opens it lands in your group.</p>
          <Link href="/invite" className="chip mt-4 text-ink">
            <QrCodeIcon size={16} aria-hidden />
            Invite a friend
          </Link>
        </div>
      )}

      <form action={createGroupAction} className="mt-10">
        <label htmlFor="group-name" className="text-[13px] text-ink-3">
          Start a group
        </label>
        <div className="mt-2 flex items-center gap-2">
          <input
            id="group-name"
            name="name"
            required
            minLength={2}
            maxLength={40}
            placeholder="Sunday Run Club"
            className="h-11 min-w-0 flex-1 rounded-full border border-line bg-surface-2 px-4 text-[15px] text-ink outline-none placeholder:text-ink-3 focus:border-line-strong focus-visible:ring-2 focus-visible:ring-focus"
          />
          <button className="press h-11 shrink-0 rounded-full bg-ink px-5 text-[14px] font-medium text-bg">Create group</button>
        </div>
        {error === "name" && <p className="mt-2 text-[13px] text-no">Name needs at least 2 characters.</p>}
        <GroupIconPicker className="mt-5" />
      </form>
    </div>
  );
}
