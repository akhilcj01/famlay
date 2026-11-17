import { booksAccessOf } from "@/lib/auth";
import { booksOn } from "@/lib/books/feed";
import { redirect } from "next/navigation";
import { VoiceCreate } from "@/components/create/VoiceCreate";
import { Wizard } from "@/components/Wizard";
import { getCurrentUser } from "@/lib/auth";
import { catalogTemplate, templateHref } from "@/lib/catalog-bet";
import { prisma } from "@/lib/db";
import { aiEnabled } from "@/lib/env";
import { loadSuggestions } from "@/lib/personalize";
import { VOICE_TEXT_MAX } from "@/lib/voice/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "Call a bet" };

export default async function NewBet({ searchParams }: { searchParams: Promise<{ q?: string; go?: string; t?: string; mode?: string }> }) {
  const user = await getCurrentUser();
  const { q, go, t, mode } = await searchParams;
  // A catalog template id (cold-start tile): the prompt comes from the catalog, never from the URL.
  const template = catalogTemplate(typeof t === "string" ? t : null);
  if (!user) {
    const back = template ? templateHref(template.id) : q ? `/new?q=${encodeURIComponent(q)}${go === "1" ? "&go=1" : ""}` : "/new";
    redirect(`/welcome?next=${encodeURIComponent(back)}`);
  }
  const [groups, { suggestions }] = await Promise.all([
    prisma.group.findMany({
      where: { members: { some: { userId: user.id } } },
      orderBy: { createdAt: "asc" },
      include: { members: { select: { user: { select: { username: true } } }, take: 60 } },
    }),
    loadSuggestions(prisma, user, 3),
  ]);
  const friends = [...new Set([user.username, ...groups.flatMap((g) => g.members.map((m) => m.user.username))])];
  // Per group, everyone but you: the composer's "Other side" default (exactly one -> that person).
  const groupMates = Object.fromEntries(groups.map((g) => [g.id, [...new Set(g.members.map((m) => m.user.username).filter((n) => n !== user.username))]]));
  // Voice to bet is the default. The step-by-step builder stays for catalog tiles and "Build it by hand".
  if (!template && mode !== "form")
    return (
      <VoiceCreate
        me={user.username}
        friends={friends}
        groups={groups.map((g) => ({ id: g.id, name: g.name, iconKey: g.iconKey }))}
        initialText={typeof q === "string" ? q.slice(0, VOICE_TEXT_MAX) : undefined}
        autoParse={go === "1"}
        transcribe={aiEnabled()}
        lines={booksOn() && (await booksAccessOf(user.id)) !== "no"}
      />
    );
  return (
    <Wizard
      me={user.username}
      friends={friends}
      groups={groups.map((g) => ({ id: g.id, name: g.name, iconKey: g.iconKey }))}
      groupMates={groupMates}
      aiEnabled={aiEnabled()}
      suggestions={suggestions}
      initialPrompt={template ? template.prompt : typeof q === "string" ? q.slice(0, 4000) : undefined}
      templateId={template?.id}
      autoParse={go === "1"}
    />
  );
}
