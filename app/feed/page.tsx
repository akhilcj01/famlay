import { redirect } from "next/navigation";
import { ActivityList, activityInclude } from "@/components/ActivityList";
import { Live } from "@/components/Live";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Feed" };

export default async function Feed() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/feed");
  const groups = await prisma.groupMember.findMany({ where: { userId: user.id }, select: { groupId: true } });
  const groupIds = groups.map((g) => g.groupId);
  const items = await prisma.activity.findMany({
    where: {
      OR: [
        { groupId: { in: groupIds } },
        { userId: user.id },
        { bet: { picks: { some: { userId: user.id } } } },
        { bet: { creatorId: user.id } },
        { type: "JOINED" },
      ],
    },
    include: activityInclude,
    orderBy: { createdAt: "desc" },
    take: 60,
  });
  return (
    <div>
      <Live topic="feed" />
      <div className="flex items-baseline justify-between">
        <h1 className="title-lg">Activity</h1>
        <span className="flex items-center gap-1.5 text-micro text-ink-2">
          <span aria-hidden className="live-dot h-1.5 w-1.5 rounded-full bg-yes" /> Live
        </span>
      </div>
      <p className="mt-1 text-body text-ink-2">Picks, results and who joined, across your bets and groups.</p>
      <div className="mt-4">
        <ActivityList items={items} viewerId={user.id} />
      </div>
    </div>
  );
}
