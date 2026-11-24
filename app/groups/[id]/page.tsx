import { CaretLeftIcon, CaretRightIcon, PencilSimpleIcon, PlusIcon, XIcon } from "@phosphor-icons/react/ssr";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { updateGroupAction } from "@/app/actions";
import { ActivityList, activityInclude } from "@/components/ActivityList";
import { BetCard, BetList, betCardInclude } from "@/components/BetCard";
import { GroupIconPicker } from "@/components/GroupIconPicker";
import { GroupMark } from "@/components/GroupMark";
import { Leaderboard } from "@/components/Leaderboard";
import { Live } from "@/components/Live";
import { GroupInvite } from "@/components/GroupInvite";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { redactActivity } from "@/lib/feed";
import { groupLeaderboard } from "@/lib/stats";
import { absoluteUrl } from "@/lib/url";
import { cn } from "@/lib/util";

export const dynamic = "force-dynamic";

export default async function GroupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string; error?: string }> }) {
  const { id } = await params;
  const { new: isNew, error } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/groups/${id}`);
  const group = await prisma.group.findUnique({ where: { id }, include: { members: { select: { userId: true } } } });
  if (!group) notFound();
  const isMember = group.members.some((m) => m.userId === user.id);
  // A group id shows up on public bet and Wrapped links: holding it is not an invite, so a non-member sees nothing.
  if (!isMember) notFound();

  const [board, open, settled, activity] = await Promise.all([
    groupLeaderboard(prisma, id),
    prisma.bet.findMany({ where: { groupId: id, status: "OPEN" }, include: betCardInclude, orderBy: { createdAt: "desc" } }),
    prisma.bet.findMany({ where: { groupId: id, status: { not: "OPEN" } }, include: betCardInclude, orderBy: { settledAt: "desc" }, take: 10 }),
    // Amounts only on bets the viewer is in: being in the group isn't enough (§4.6).
    prisma.activity.findMany({ where: { groupId: id }, include: activityInclude, orderBy: { createdAt: "desc" }, take: 8 }).then((rows) => redactActivity(prisma, user.id, rows)),
  ]);

  const label = "text-[13px] text-ink-3";
  return (
    <div className="bleed-desktop">
      <Live topic={`group:${id}`} />
      <Link href="/friends" className="press -ml-1 inline-flex min-h-11 items-center gap-1 pr-2 text-[13px] text-ink-2 hover:text-ink">
        <CaretLeftIcon size={16} aria-hidden />
        Groups
      </Link>

      {/* League header: circle mark, name, quiet member count. The icon editor is a native disclosure (no JS, any member). */}
      <div className="relative mt-1">
        <div className="flex min-h-11 items-center gap-3 pr-12">
          <GroupMark id={group.id} iconKey={group.iconKey} size={40} />
          <div className="min-w-0 flex-1">
            <h1 className="title-lg truncate">{group.name}</h1>
            <p className="text-[13px] text-ink-3">
              <span className="num">{group.members.length}</span> {group.members.length === 1 ? "member" : "members"}
            </p>
          </div>
        </div>
        <details className="group/edit">
          <summary className="press absolute right-0 top-0 grid h-11 w-11 cursor-pointer list-none place-items-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink [&::-webkit-details-marker]:hidden">
            <PencilSimpleIcon size={18} className="group-open/edit:hidden" aria-hidden />
            <XIcon size={18} className="hidden group-open/edit:block" aria-hidden />
            <span className="sr-only group-open/edit:hidden">Edit icon</span>
            <span className="sr-only hidden group-open/edit:inline">Close</span>
          </summary>
          <form action={updateGroupAction} className="mt-4 flex flex-col gap-3 border-y border-line py-4 lg:flex-row lg:items-end lg:gap-6">
            <input type="hidden" name="groupId" value={group.id} />
            <GroupIconPicker initial={group.iconKey} legend="Group icon" className="lg:flex-1" />
            <button className="press h-11 self-start rounded-full border border-line-strong px-5 text-[14px] font-medium text-ink hover:bg-surface-2 lg:mb-1 lg:self-auto">Save icon</button>
          </form>
        </details>
      </div>
      {error === "rate" && <p className="mt-3 text-[13px] text-no">Slow down a sec and try again.</p>}

      <GroupInvite className="mt-4 lg:max-w-[480px]" url={await absoluteUrl(`/join/${group.inviteCode}`)} title={`Join ${group.name}`} highlight={isNew === "1"} />

      <div className="mt-9 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_auto_auto_1fr] lg:gap-x-14">
        <section className="min-w-0 lg:col-start-1">
          <div className="mb-4 flex min-h-9 items-center justify-between gap-3">
            <h2 className={label}>Leaderboard</h2>
            <Link href={`/groups/${id}/wrapped`} className="chip press">
              Wrapped <CaretRightIcon size={12} aria-hidden />
            </Link>
          </div>
          <Leaderboard rows={board} meId={user.id} />
        </section>

        <section className="mt-10 min-w-0 lg:col-start-1">
          <div className="mb-3 flex min-h-9 items-center justify-between gap-3">
            <h2 className={label}>
              Open bets{open.length > 0 && <span className="num ml-2 text-ink-2">{open.length}</span>}
            </h2>
            <Link href="/new" className="chip press">
              <PlusIcon size={14} aria-hidden />
              <span>
                <span className="sr-only">+ </span>New
              </span>
            </Link>
          </div>
          {open.length ? <BetList>{open.map((b) => <BetCard key={b.id} bet={b} template={b.template} />)}</BetList> : <p className="border-y border-line py-5 text-[15px] text-ink-2">No open bets in this group.</p>}
        </section>

        <section className="mt-10 min-w-0 lg:col-start-2 lg:row-span-4 lg:row-start-1 lg:mt-0">
          <h2 className={cn(label, "mb-3 lg:mb-4 lg:flex lg:min-h-9 lg:items-center")}>Group activity</h2>
          <ActivityList items={activity} viewerId={user?.id ?? null} />
        </section>

        {settled.length > 0 && (
          <section className="mt-10 min-w-0 lg:col-start-1">
            <h2 className={cn(label, "mb-3")}>History</h2>
            <BetList>
              {settled.map((b) => (
                <BetCard key={b.id} bet={b} template={b.template} />
              ))}
            </BetList>
          </section>
        )}
      </div>
    </div>
  );
}
