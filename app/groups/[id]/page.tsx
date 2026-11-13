import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ActivityList, activityInclude } from "@/components/ActivityList";
import { BetCard, BetList, betCardInclude } from "@/components/BetCard";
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

export default async function GroupPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const { id } = await params;
  const { new: isNew } = await searchParams;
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
      <Link href="/groups" className="text-xs font-semibold text-mute">
        ← Groups
      </Link>
      <div className="mt-2 flex items-center gap-3">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-panel-2 text-3xl">{group.emoji}</span>
        <div>
          <h1 className="text-2xl font-black tracking-tight">{group.name}</h1>
          <p className="text-xs text-mute">{group.members.length} members</p>
        </div>
      </div>

      <SectionTitle>Invite link</SectionTitle>
      <ShareBar url={await absoluteUrl(`/join/${group.inviteCode}`)} title={`Join ${group.name}`} highlight={isNew === "1"} />

      <SectionTitle action={<Link href={`/groups/${id}/wrapped`} className="text-xs font-semibold text-yes">Wrapped →</Link>}>Leaderboard</SectionTitle>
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
