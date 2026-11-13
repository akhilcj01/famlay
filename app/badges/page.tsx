import { redirect } from "next/navigation";
import { BadgeGrid } from "@/components/BadgeGrid";
import { getCurrentUser } from "@/lib/auth";
import { badgeViews } from "@/lib/badges-view";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Badges" };

export default async function BadgesPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/badges");
  const badges = await badgeViews(prisma, user.id);
  const got = badges.filter((b) => b.unlockedAt).length;
  return (
    <div>
      <div className="flex items-end justify-between">
        <div>
          <h1 className="text-2xl font-medium tracking-tight">Badges</h1>
          <p className="mt-1 text-sm text-mute">Earn them by calling it, creating, settling up and owning your rivals.</p>
        </div>
        <p className="num text-3xl font-medium">
          <span className="text-gold">{got}</span>
          <span className="text-mute">/{badges.length}</span>
        </p>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5">
        <div className="h-full rounded-full bg-gold transition-all duration-1000" style={{ width: `${(got / badges.length) * 100}%` }} />
      </div>
      <div className="mt-5">
        <BadgeGrid badges={badges} />
      </div>
    </div>
  );
}
