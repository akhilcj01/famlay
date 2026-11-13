import { CaretLeftIcon, CaretRightIcon, PencilSimpleIcon } from "@phosphor-icons/react/ssr";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { updateGroupAction } from "@/app/actions";
import { ActivityList, activityInclude } from "@/components/ActivityList";
import { BetCard, BetList, betCardInclude } from "@/components/BetCard";
import { GroupIconPicker } from "@/components/GroupIconPicker";
import { GroupMark } from "@/components/GroupMark";
import { Leaderboard } from "@/components/Leaderboard";
import { Live } from "@/components/Live";
import { ShareBar } from "@/components/ShareBar";
import { ButtonLink, Empty, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { redactActivity } from "@/lib/feed";
import { groupLeaderboard } from "@/lib/stats";
import { absoluteUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

export default async function GroupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string; error?: string }> }) {
  const { id } = await params;
  const { new: isNew, error } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/groups/${id}`);
  const group = await prisma.group.findUnique({ where: { id }, include: { members: { select: { userId: true } } } });
  if (!group) notFound();
  const isMember = group.members.some((m) => m.userId === user.id);
  if (!isMember) redirect(`/join/${group.inviteCode}`);

  const [board, open, settled, activity] = await Promise.all([
    groupLeaderboard(prisma, id),
    prisma.bet.findMany({ where: { groupId: id, status: "OPEN" }, include: betCardInclude, orderBy: { createdAt: "desc" } }),
    prisma.bet.findMany({ where: { groupId: id, status: { not: "OPEN" } }, include: betCardInclude, orderBy: { settledAt: "desc" }, take: 10 }),
    // Amounts only on bets the viewer is in: being in the group isn't enough (§4.6).
    prisma.activity.findMany({ where: { groupId: id }, include: activityInclude, orderBy: { createdAt: "desc" }, take: 8 }).then((rows) => redactActivity(prisma, user.id, rows)),
  ]);

  return (
    <div>
      <Live topic={`group:${id}`} />
      <Link href="/groups" className="-ml-1 inline-flex min-h-11 items-center gap-1 pr-2 text-label text-ink-2 hover:text-ink">
        <CaretLeftIcon size={16} aria-hidden />
        Groups
      </Link>
      <div className="mt-1 flex items-center gap-3">
        <GroupMark id={group.id} iconKey={group.iconKey} size={64} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-medium tracking-tight">{group.name}</h1>
          <p className="text-label text-ink-3">
            <span className="num-sm">{group.members.length}</span> {group.members.length === 1 ? "member" : "members"}
          </p>
        </div>
      </div>

      {/* Edit the group mark (D8). A native disclosure: no JS, any member can change it. */}
      <details className="group/edit mt-3">
        <summary className="press inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-[10px] border border-line-strong px-3 text-label font-medium text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
          <PencilSimpleIcon size={16} aria-hidden />
          <span className="group-open/edit:hidden">Edit icon</span>
          <span className="hidden group-open/edit:inline">Close</span>
        </summary>
        <form action={updateGroupAction} className="raised mt-2 space-y-4 rounded-[14px] border border-line bg-surface-1 p-4">
          <input type="hidden" name="groupId" value={group.id} />
          <GroupIconPicker initial={group.iconKey} legend="Group icon" />
          <button className="press h-11 w-full rounded-[10px] bg-ink text-[15px] font-medium text-bg">Save icon</button>
        </form>
      </details>
      {error === "rate" && <p className="mt-3 rounded-[10px] bg-no-tint px-3 py-2 text-label text-no">Slow down a sec and try again.</p>}

      <SectionTitle>Invite link</SectionTitle>
      <ShareBar url={await absoluteUrl(`/join/${group.inviteCode}`)} title={`Join ${group.name}`} highlight={isNew === "1"} />

      <SectionTitle action={<Link href={`/groups/${id}/wrapped`} className="inline-flex items-center gap-0.5 text-xs font-medium text-ink-2 hover:text-ink">Wrapped <CaretRightIcon size={12} aria-hidden /></Link>}>Leaderboard</SectionTitle>
      <Leaderboard rows={board} meId={user.id} />

      <SectionTitle action={<ButtonLink href="/new" className="!px-3 !py-1.5 text-xs">+ New</ButtonLink>}>Open bets</SectionTitle>
      {open.length ? <BetList>{open.map((b) => <BetCard key={b.id} bet={b} template={b.template} />)}</BetList> : <Empty>No open bets in this group.</Empty>}

      <SectionTitle>Group activity</SectionTitle>
      <ActivityList items={activity} viewerId={user?.id ?? null} />

      {settled.length > 0 && (
        <>
          <SectionTitle>History</SectionTitle>
          <BetList>
            {settled.map((b) => (
              <BetCard key={b.id} bet={b} template={b.template} />
            ))}
          </BetList>
        </>
      )}
    </div>
  );
}
