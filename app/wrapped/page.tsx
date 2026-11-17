import { CaretRightIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { redirect } from "next/navigation";
import { GroupMark } from "@/components/GroupMark";
import { WrappedStory } from "@/components/WrappedStory";
import { SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { PERIOD_OPTIONS, parsePeriod, userStory } from "@/lib/wrapped-data";
import { absoluteUrl } from "@/lib/url";

export const dynamic = "force-dynamic";
export const metadata = { title: "Wrapped" };

export default async function MyWrapped({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/wrapped");
  const period = parsePeriod((await searchParams).period);
  const [story, groups] = await Promise.all([
    userStory(user.username, period),
    prisma.group.findMany({ where: { members: { some: { userId: user.id } } }, select: { id: true, name: true, iconKey: true } }),
  ]);
  if (!story) redirect("/");
  return (
    <div>
      <h1 className="mb-2 flex min-h-11 items-center text-[13px] text-ink-3">Famlay Wrapped</h1>
      <WrappedStory slides={story.slides} shareUrl={await absoluteUrl(`/wrapped/u/${encodeURIComponent(user.username)}`)} periods={PERIOD_OPTIONS} period={period} basePath="/wrapped" />
      {groups.length > 0 && (
        <>
          <SectionTitle>Group Wrapped</SectionTitle>
          <div className="divide-y divide-line">
            {groups.map((g) => (
              <Link key={g.id} href={`/groups/${g.id}/wrapped?period=${period}`} className="press flex min-h-14 items-center gap-3 py-2.5 text-[15px] text-ink">
                <GroupMark id={g.id} iconKey={g.iconKey} size={32} />
                <span className="min-w-0 flex-1 truncate">{g.name}</span>
                <span className="flex shrink-0 items-center gap-1 text-[13px] text-ink-3">
                  Play
                  <CaretRightIcon size={14} aria-hidden />
                </span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
