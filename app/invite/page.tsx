import { redirect } from "next/navigation";
import { createGroupAction } from "@/app/actions";
import { InvitePanel } from "@/components/InvitePanel";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { DEFAULT_GROUP_ICON } from "@/lib/group-icons";
import { inviteGroupName } from "@/lib/invite-link";
import { appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invite friends" };

/**
 * The one place to get a friend in: the QR for the viewer's group invite, native share, copy and a
 * prefilled text. Signed-in only, and it shows the viewer nothing but their own groups' names and
 * invite links: no roster, no emails, no amounts. Not a public or share surface, so it is not in
 * lib/public-surfaces.ts (what a friend opens is /join/[code], which is).
 *
 * No group yet: one button makes "<username>'s friends" through createGroupAction (same validation
 * and write rate limit as /groups) and comes straight back here with the code up.
 */
export default async function Invite({ searchParams }: { searchParams: Promise<{ g?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/invite");
  const { g, error } = await searchParams;
  const [groups, base] = await Promise.all([
    prisma.group.findMany({ where: { members: { some: { userId: user.id } } }, select: { id: true, name: true, iconKey: true, inviteCode: true }, orderBy: { createdAt: "asc" } }),
    appUrl(),
  ]);

  return (
    <div>
      <h1 className="title-lg">Invite friends</h1>
      {groups.length ? (
        <InvitePanel groups={groups.map((x) => ({ id: x.id, name: x.name, iconKey: x.iconKey, url: `${base}/join/${x.inviteCode}` }))} initialId={g} />
      ) : (
        <>
          <p className="mt-1 max-w-[36ch] text-[15px] leading-[1.45] text-ink-2">A bet needs someone on the other side. Get a link and a QR code to hand a friend.</p>
          <form action={createGroupAction} className="mt-6 border-t border-line pt-6 lg:max-w-[360px]">
            <input type="hidden" name="next" value="/invite" />
            <input type="hidden" name="name" value={inviteGroupName(user.username)} />
            <input type="hidden" name="iconKey" value={DEFAULT_GROUP_ICON} />
            <button className="press h-12 w-full rounded-full bg-ink text-[15px] font-medium text-bg">Get my invite link</button>
            <p className="mt-3 text-[13px] leading-[1.5] text-ink-3">They pick a username and land in your group.</p>
            {error === "rate" && <p className="mt-2 text-[13px] text-no">Slow down a sec and try again.</p>}
            {error === "name" && <p className="mt-2 text-[13px] text-no">Couldn&apos;t make the link. Start a group from Groups instead.</p>}
          </form>
        </>
      )}
    </div>
  );
}
