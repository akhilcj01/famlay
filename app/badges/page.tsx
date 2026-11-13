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
  const pct = badges.length ? Math.round((got / badges.length) * 100) : 0;
  return (
    <div>
      <h1 className="title-lg">Badges</h1>
      <p className="mt-1 text-[15px] text-ink-2">Earn them by calling it, creating, settling up and owning your rivals.</p>
      <div className="mt-7 flex items-end justify-between gap-4">
        <p className="num-hero flex items-baseline gap-1.5">
          <span className="text-ink">{got}</span>
          <span className="num-lg text-ink-3">/{badges.length}</span>
        </p>
        <p className="pb-1 text-[13px] text-ink-3">unlocked</p>
      </div>
      <span className="mt-4 flex h-2 gap-[3px]" aria-hidden>
        {got > 0 && <span className="bar-in h-full rounded-full bg-ink" style={{ width: `${Math.min(97, Math.max(3, pct))}%` }} />}
        <span className="h-full flex-1 rounded-full bg-surface-3" />
      </span>
      <div className="mt-8 border-t border-line pt-7">
        <BadgeGrid badges={badges} />
      </div>
    </div>
  );
}
