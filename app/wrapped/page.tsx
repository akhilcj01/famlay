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
      <h1 className="mb-3 text-2xl font-black tracking-tight">Callit Wrapped</h1>
      <WrappedStory slides={story.slides} shareUrl={await absoluteUrl(`/wrapped/u/${encodeURIComponent(user.username)}`)} periods={PERIOD_OPTIONS} period={period} basePath="/wrapped" />
      {groups.length > 0 && (
        <>
          <SectionTitle>Group Wrapped</SectionTitle>
          <div className="space-y-2">
            {groups.map((g) => (
              <Link key={g.id} href={`/groups/${g.id}/wrapped?period=${period}`} className="flex items-center gap-3 rounded-xl border border-line bg-panel px-3.5 py-3 text-sm font-semibold hover:border-mute/40">
                <GroupMark id={g.id} iconKey={g.iconKey} size={32} />
                <span className="flex-1 truncate">{g.name}</span>
                <span className="text-xs text-yes">Play →</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
