import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { joinGroupAction } from "@/app/actions";
import { GroupMark } from "@/components/GroupMark";
import { Avatar, ButtonLink } from "@/components/ui";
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
  return (
    <div className="pt-8 text-center">
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-mute">You&apos;re invited to</p>
      <GroupMark id={group.id} iconKey={group.iconKey} size={96} className="mx-auto mt-4 !grid" />
      <h1 className="mt-4 text-3xl font-black tracking-tight">{group.name}</h1>
      <div className="mt-4 flex justify-center -space-x-1.5">
        {group.members.slice(0, 8).map((m) => (
          <Avatar key={m.id} id={m.user.id} name={m.user.username} size={32} className="ring-2 ring-bg" />
        ))}
      </div>
      <p className="mt-2 text-sm text-mute">
        {group.members.map((m) => m.user.username).slice(0, 4).join(", ")}
        {group.members.length > 4 ? ` +${group.members.length - 4}` : ""} {group.members.length === 1 ? "is" : "are"} on {APP.name}
      </p>
      <div className="mt-8">
        {!user ? (
          <ButtonLink href={`/welcome?next=/join/${code}`} className="w-full py-4">
            Pick a username to join
          </ButtonLink>
        ) : already ? (
          <ButtonLink href={`/groups/${group.id}`} className="w-full py-4">
            Open group →
          </ButtonLink>
        ) : (
          <form action={joinGroupAction}>
            <input type="hidden" name="code" value={code} />
            <button className="w-full rounded-xl bg-yes py-4 text-sm font-black uppercase tracking-wider text-black">Join as {user.username}</button>
          </form>
        )}
      </div>
    </div>
  );
}
