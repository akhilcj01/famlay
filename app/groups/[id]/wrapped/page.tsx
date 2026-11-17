import { CaretLeftIcon } from "@phosphor-icons/react/ssr";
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
      <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
        <Link href={`/groups/${id}`} className="press -ml-1 flex min-h-11 min-w-0 items-center gap-1 text-[13px] text-ink-2 hover:text-ink">
          <CaretLeftIcon size={14} aria-hidden className="shrink-0" />
          <span className="truncate">{story.group.name}</span>
        </Link>
        <h1 className="shrink-0 text-[13px] text-ink-3">Group Wrapped</h1>
      </div>
      <WrappedStory slides={story.slides} shareUrl={await absoluteUrl(`/wrapped/g/${id}`)} periods={PERIOD_OPTIONS} period={period} basePath={`/groups/${id}/wrapped`} />
    </div>
  );
}
