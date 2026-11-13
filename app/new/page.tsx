import { redirect } from "next/navigation";
import { Wizard } from "@/components/Wizard";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { loadSuggestions } from "@/lib/personalize";

export const dynamic = "force-dynamic";
export const metadata = { title: "Call a bet" };

export default async function NewBet({ searchParams }: { searchParams: Promise<{ q?: string; go?: string }> }) {
  const user = await getCurrentUser();
  const { q, go } = await searchParams;
  if (!user) redirect(`/welcome?next=${encodeURIComponent(q ? `/new?q=${encodeURIComponent(q)}${go === "1" ? "&go=1" : ""}` : "/new")}`);
  const [groups, mates, { suggestions }] = await Promise.all([
    prisma.group.findMany({ where: { members: { some: { userId: user.id } } }, orderBy: { createdAt: "asc" } }),
    prisma.groupMember.findMany({
      where: { group: { members: { some: { userId: user.id } } } },
      select: { user: { select: { username: true } } },
      take: 60,
    }),
    loadSuggestions(prisma, user, 3),
  ]);
  const friends = [...new Set([user.username, ...mates.map((m) => m.user.username)])];
  return (
    <Wizard
      me={user.username}
      friends={friends}
      groups={groups.map((g) => ({ id: g.id, name: g.name, emoji: g.emoji }))}
      aiEnabled={aiEnabled()}
      suggestions={suggestions}
      initialPrompt={typeof q === "string" ? q.slice(0, 280) : undefined}
      autoParse={go === "1"}
    />
  );
}
