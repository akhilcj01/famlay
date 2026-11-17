import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GroupMark } from "@/components/GroupMark";
import { WrappedStory } from "@/components/WrappedStory";
import { ButtonLink } from "@/components/ui";
import { PERIODS } from "@/lib/wrapped";
import { PERIOD_OPTIONS, groupStory, parsePeriod, parseSlide } from "@/lib/wrapped-data";
import { shareMetadata, SHARE_ROBOTS } from "@/lib/og";
import { absoluteUrl, appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ id: string }>; searchParams: Promise<{ period?: string; slide?: string }> };

/** Public share page for a group's Wrapped (the group id is an unguessable capability). */
export async function generateMetadata({ params, searchParams }: P): Promise<Metadata> {
  const { id } = await params;
  const sp = await searchParams;
  const period = parsePeriod(sp.period);
  const story = await groupStory(id, period);
  if (!story) return { title: "Wrapped", robots: SHARE_ROBOTS };
  const title = `${story.group.name} · Callit Wrapped · ${PERIODS[period].label}`;
  const image = `/api/og/wrapped?g=${id}&period=${period}&slide=${parseSlide(sp.slide)}`;
  return shareMetadata({
    base: await appUrl(),
    path: `/wrapped/g/${encodeURIComponent(id)}`,
    title,
    description: "The group's season on Callit. Make your own.",
    image: { path: image, alt: title },
  });
}

export default async function SharedGroupWrapped({ params, searchParams }: P) {
  const { id } = await params;
  const sp = await searchParams;
  const period = parsePeriod(sp.period);
  const story = await groupStory(id, period);
  if (!story) notFound();
  return (
    <div>
      <h1 className="mb-2 flex min-h-11 min-w-0 items-center gap-2.5 text-[15px] text-ink">
        <GroupMark id={story.group.id} iconKey={story.group.iconKey} size={32} />
        <span className="truncate">{story.group.name}</span>
      </h1>
      <WrappedStory slides={story.slides} shareUrl={await absoluteUrl(`/wrapped/g/${id}`)} periods={PERIOD_OPTIONS} period={period} basePath={`/wrapped/g/${id}`} startAt={parseSlide(sp.slide)} />
      <ButtonLink href="/welcome" variant="ghost" className="mt-3 h-12 w-full rounded-full text-[15px] text-ink-2">
        Start your own group on Callit
      </ButtonLink>
    </div>
  );
}
