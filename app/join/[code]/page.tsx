import { notFound } from "next/navigation";
import { joinGroupAction } from "@/app/actions";
import { Avatar, ButtonLink } from "@/components/ui";
import { getCurrentUser } from "@/lib/auth";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function Join({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const [group, user] = await Promise.all([
    prisma.group.findUnique({ where: { inviteCode: code }, include: { members: { include: { user: true } } } }),
    getCurrentUser(),
  ]);
  if (!group) notFound();
  const already = user && group.members.some((m) => m.userId === user.id);
  return (
    <div className="pt-8 text-center">
      <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-mute">You&apos;re invited to</p>
      <div className="mx-auto mt-4 grid h-20 w-20 place-items-center rounded-3xl bg-panel-2 text-5xl">{group.emoji}</div>
      <h1 className="mt-4 text-3xl font-black tracking-tight">{group.name}</h1>
      <div className="mt-4 flex justify-center -space-x-2">
        {group.members.slice(0, 8).map((m) => (
          <Avatar key={m.id} emoji={m.user.emoji} className="ring-2 ring-bg" />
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
            <button className="w-full rounded-xl bg-yes py-4 text-sm font-black uppercase tracking-wider text-black">Join as {user.username} {user.emoji}</button>
          </form>
        )}
      </div>
    </div>
  );
}
