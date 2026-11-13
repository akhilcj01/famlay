import { redirect } from "next/navigation";
import { Wizard } from "@/components/Wizard";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { researchEnabled } from "@/lib/odds/research";

export const dynamic = "force-dynamic";
export const metadata = { title: "Call a bet" };

export default async function NewBet() {
  const user = await getCurrentUser();
  if (!user) redirect("/welcome?next=/new");
  const [groups, users] = await Promise.all([
    prisma.group.findMany({ where: { members: { some: { userId: user.id } } }, orderBy: { createdAt: "asc" } }),
    prisma.user.findMany({ select: { username: true }, orderBy: { username: "asc" } }),
  ]);
  return (
    <Wizard
      me={user.username}
      friends={users.map((u) => u.username)}
      groups={groups.map((g) => ({ id: g.id, name: g.name, emoji: g.emoji }))}
      aiEnabled={researchEnabled()}
    />
  );
}
