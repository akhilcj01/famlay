import { redirect } from "next/navigation";
import { ActivityList } from "@/components/ActivityList";
import { Live } from "@/components/Live";
import { getCurrentUser } from "@/lib/auth";
import { getFeedForViewer } from "@/lib/feed";

export const dynamic = "force-dynamic";
export const metadata = { title: "Feed" };

export default async function Feed() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/feed");
  // Scoped server-side: the viewer's groups plus people they know (lib/feed.ts).
  const items = await getFeedForViewer(user.id, { take: 60 });
  return (
    <div>
      <Live topic="feed" />
      <div className="flex items-baseline justify-between pt-2 lg:pt-0">
        <h1 className="title-lg">Activity</h1>
        <span className="flex items-center gap-1.5 text-[13px] text-ink-3">
          <span aria-hidden className="live-dot h-1.5 w-1.5 rounded-full bg-yes" /> Live
        </span>
      </div>
      <p className="mt-1 max-w-[44ch] text-[13px] leading-[1.5] text-ink-3">Picks, results and who joined, across your bets and groups.</p>
      <div className="mt-8">
        <ActivityList items={items} viewerId={user.id} grouped />
      </div>
    </div>
  );
}
