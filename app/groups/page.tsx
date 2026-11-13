import Link from "next/link";
import { redirect } from "next/navigation";
import { createGroupAction } from "@/app/actions";
import { GroupIconPicker } from "@/components/GroupIconPicker";
import { GroupMark } from "@/components/GroupMark";
import { Empty, SectionTitle } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";
export const metadata = { title: "Groups" };

export default async function Groups({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/groups");
  const { error } = await searchParams;
  const groups = await prisma.group.findMany({
    where: { members: { some: { userId: user.id } } },
    include: { _count: { select: { members: true, bets: true } }, bets: { where: { status: "OPEN" }, select: { id: true } } },
    orderBy: { createdAt: "asc" },
  });
  return (
    <div>
      <h1 className="text-2xl font-medium tracking-tight">Groups</h1>
      <p className="mt-1 text-sm text-mute">Crews with their own leaderboard and bet board.</p>
      {error === "invite" && <p className="mt-3 rounded-lg bg-no-dim px-3 py-2 text-sm text-no">That invite link isn&apos;t valid.</p>}
      {error === "rate" && <p className="mt-3 rounded-lg bg-no-dim px-3 py-2 text-sm text-no">Slow down a sec and try again.</p>}

      <div className="mt-4 space-y-2.5">
        {groups.length ? (
          groups.map((g) => (
            <Link key={g.id} href={`/groups/${g.id}`} className="flex items-center gap-3 rounded-[14px] border border-line bg-panel p-4 hover:border-mute/40">
              <GroupMark id={g.id} iconKey={g.iconKey} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{g.name}</span>
                <span className="block text-xs text-mute">
                  {g._count.members} members · {g._count.bets} bets
                </span>
              </span>
              {g.bets.length > 0 && <span className="rounded-full bg-yes-dim px-2 py-0.5 text-[11px] font-medium text-yes">{g.bets.length} open</span>}
            </Link>
          ))
        ) : (
          <Empty>No groups yet. Start one and drop the invite link in the group chat.</Empty>
        )}
      </div>

      <SectionTitle>Start a group</SectionTitle>
      <form action={createGroupAction} className="raised space-y-4 rounded-[14px] border border-line bg-surface-1 p-4">
        <label className="block">
          <span className="text-label text-ink-2">Name</span>
          <input
            name="name"
            required
            minLength={2}
            maxLength={40}
            placeholder="Sunday Run Club"
            className="mt-2 h-11 w-full rounded-[6px] border border-line bg-surface-2 px-3 text-body font-medium text-ink outline-none placeholder:text-ink-3 focus:border-line-strong focus-visible:ring-2 focus-visible:ring-focus"
          />
        </label>
        {error === "name" && <p className="text-label text-no">Name needs at least 2 characters.</p>}
        <GroupIconPicker />
        <button className="press h-11 w-full rounded-[10px] bg-ink text-[15px] font-medium text-bg">Create group</button>
      </form>
    </div>
  );
}
