import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { WrappedStory } from "@/components/WrappedStory";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PERIOD_OPTIONS, groupStory, parsePeriod } from "@/lib/wrapped-data";
import { absoluteUrl } from "@/lib/url";

export const dynamic = "force-dynamic";
export const metadata = { title: "Group Wrapped" };

export default async function GroupWrapped({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ period?: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/welcome?next=/groups/${id}/wrapped`);
  const member = await prisma.groupMember.findUnique({ where: { userId_groupId: { userId: user.id, groupId: id } } });
  if (!member) notFound();
  const period = parsePeriod((await searchParams).period);
  const story = await groupStory(id, period);
  if (!story) notFound();
  return (
    <div>
      <Link href={`/groups/${id}`} className="text-xs font-semibold text-mute">
        ← {story.group.name}
      </Link>
      <h1 className="mb-3 mt-2 text-2xl font-black tracking-tight">Group Wrapped</h1>
      <WrappedStory slides={story.slides} shareUrl={await absoluteUrl(`/wrapped/g/${id}`)} periods={PERIOD_OPTIONS} period={period} basePath={`/groups/${id}/wrapped`} />
    </div>
  );
}
