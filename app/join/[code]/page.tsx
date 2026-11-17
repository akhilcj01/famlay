import { ArrowRightIcon } from "@phosphor-icons/react/ssr";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { joinGroupAction } from "@/app/actions";
import { GroupMark } from "@/components/GroupMark";
import { getCurrentUser } from "@/lib/auth";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import { shareMetadata, SHARE_ROBOTS } from "@/lib/og";
import { appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

/** Invite preview: group name and member count only, never the roster (link-preview-spec 1.5). */
export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const group = await prisma.group.findUnique({ where: { inviteCode: code }, select: { name: true, _count: { select: { members: true } } } });
  if (!group) return { title: "Invite not found", robots: SHARE_ROBOTS };
  const n = group._count.members;
  return shareMetadata({
    base: await appUrl(),
    path: `/join/${encodeURIComponent(code)}`,
    title: `Join ${group.name} on ${APP.name}`,
    description: n > 1 ? `${n} friends already in. You're invited.` : "You're invited.",
    // Setting openGraph here drops the inherited root card, and a preview with no image is a bare
    // link in Messages: name the static site card (no group data on it) explicitly.
    image: { path: "/opengraph-image", alt: `Join ${group.name} on ${APP.name}` },
  });
}

export default async function Join({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [group, user] = await Promise.all([
    prisma.group.findUnique({ where: { inviteCode: code }, include: { members: { include: { user: { select: { id: true, username: true } } } } } }),
    getCurrentUser(),
  ]);
  if (!group) notFound();
  const already = user && group.members.some((m) => m.userId === user.id);
  const n = group.members.length;
  return (
    <div className="pt-6 lg:pt-10" data-invite-landing={user ? undefined : ""}>
      <p className="text-[13px] text-ink-3">You&apos;re invited to</p>
      <div className="mt-4 flex items-center gap-4">
        <GroupMark id={group.id} iconKey={group.iconKey} size={64} />
        <div className="min-w-0">
          <h1 className="text-[28px] font-medium leading-[1.15] tracking-[-0.02em] text-balance">{group.name}</h1>
          <p className="mt-1 text-[13px] text-ink-2">A group on {APP.name}</p>
        </div>
      </div>

      {/* Count only, never the roster (link-preview-spec 1.5). */}
      <div className="mt-8 flex items-end justify-between gap-4 border-y border-line py-5">
        <p className="num-hero text-ink">{n}</p>
        <p className="pb-1 text-right text-[13px] leading-[1.45] text-ink-2">
          {n === 1 ? "friend" : "friends"} already in.
          <span className="block text-ink-3">One leaderboard, one bet board.</span>
        </p>
      </div>

      <div className="mt-6">
        {!user ? (
          <Link href={`/welcome?next=/join/${code}`} className="press flex h-12 w-full items-center justify-center rounded-full bg-ink text-[15px] font-medium text-bg">
            Pick a username to join
          </Link>
        ) : already ? (
          <Link href={`/groups/${group.id}`} className="press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-bg">
            Open group
            <ArrowRightIcon size={16} aria-hidden />
          </Link>
        ) : (
          <form action={joinGroupAction}>
            <input type="hidden" name="code" value={code} />
            <button className="press h-12 w-full rounded-full bg-ink text-[15px] font-medium text-bg">Join as {user.username}</button>
          </form>
        )}
        <p className="mt-3 text-[13px] text-ink-3">No real money. Bets are IOUs between friends.</p>
      </div>
    </div>
  );
}
