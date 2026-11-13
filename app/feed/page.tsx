import { redirect } from "next/navigation";
import { ActivityList, activityInclude } from "@/components/ActivityList";
import { LiveRefresh } from "@/components/LiveRefresh";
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
      <LiveRefresh interval={4000} />
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-black tracking-tight">Activity</h1>
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-yes">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-yes" /> Live
        </span>
      </div>
      <div className="mt-4">
        <ActivityList items={items} />
      </div>
    </div>
  );
}
