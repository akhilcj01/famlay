import Link from "next/link";
import { redirect } from "next/navigation";
import { createGroupAction } from "@/app/actions";
import { EmojiPicker } from "@/components/EmojiPicker";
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
      <h1 className="text-2xl font-black tracking-tight">Groups</h1>
      <p className="mt-1 text-sm text-mute">Crews with their own leaderboard and bet board.</p>
      {error === "invite" && <p className="mt-3 rounded-lg bg-no-dim px-3 py-2 text-sm text-no">That invite link isn&apos;t valid.</p>}
      {error === "rate" && <p className="mt-3 rounded-lg bg-no-dim px-3 py-2 text-sm text-no">Slow down a sec and try again.</p>}

      <div className="mt-4 space-y-2.5">
        {groups.length ? (
          groups.map((g) => (
            <Link key={g.id} href={`/groups/${g.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-panel p-4 hover:border-mute/40">
              <span className="grid h-12 w-12 place-items-center rounded-xl bg-panel-2 text-2xl">{g.emoji}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold">{g.name}</span>
                <span className="block text-xs text-mute">
                  {g._count.members} members · {g._count.bets} bets
                </span>
              </span>
              {g.bets.length > 0 && <span className="rounded-full bg-yes-dim px-2 py-0.5 text-[11px] font-bold text-yes">{g.bets.length} open</span>}
            </Link>
          ))
        ) : (
          <Empty>No groups yet. Start one and drop the invite link in the group chat.</Empty>
        )}
      </div>

      <SectionTitle>Start a group</SectionTitle>
      <form action={createGroupAction} className="space-y-3 rounded-2xl border border-line bg-panel p-4">
        <input
          name="name"
          required
          minLength={2}
          maxLength={40}
          placeholder="Sunday Run Club"
          className="w-full rounded-xl border border-line bg-black/40 px-4 py-3 font-semibold outline-none focus:border-yes"
        />
        {error === "name" && <p className="text-xs text-no">Name needs at least 2 characters.</p>}
        <EmojiPicker name="emoji" initial="🏆" options={["🏆", "🏀", "⚽", "🎮", "🏓", "♟️", "🃏", "🍻", "🔥", "🦈", "👑", "💸", "🎯", "🏈", "⛳", "🎳"]} />
        <button className="w-full rounded-xl bg-yes py-3 text-sm font-black uppercase tracking-wider text-black">Create group</button>
      </form>
    </div>
  );
}
