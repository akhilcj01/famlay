import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Monogram } from "@/components/market/Monogram";
import { WrappedStory } from "@/components/WrappedStory";
import { ButtonLink } from "@/components/ui";
import { PERIODS } from "@/lib/wrapped";
import { PERIOD_OPTIONS, parsePeriod, parseSlide, userStory } from "@/lib/wrapped-data";
import { shareMetadata } from "@/lib/og";
import { absoluteUrl, appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

type P = { params: Promise<{ username: string }>; searchParams: Promise<{ period?: string; slide?: string }> };

export async function generateMetadata({ params, searchParams }: P): Promise<Metadata> {
  const name = decodeURIComponent((await params).username);
  const sp = await searchParams;
  const period = parsePeriod(sp.period);
  const slide = parseSlide(sp.slide);
  const title = `${name}'s Callit Wrapped · ${PERIODS[period].label}`;
  const image = `/api/og/wrapped?u=${encodeURIComponent(name)}&period=${period}&slide=${slide}`;
  return shareMetadata({
    base: await appUrl(),
    path: `/wrapped/u/${encodeURIComponent(name)}`,
    title,
    description: "Win rate, biggest hit, nemesis and more. Make your own on Callit.",
    image: { path: image, alt: title },
  });
}

export default async function SharedWrapped({ params, searchParams }: P) {
  const name = decodeURIComponent((await params).username);
  const sp = await searchParams;
  const period = parsePeriod(sp.period);
  // Share view = public surface: the same amount-free story for everyone, the owner included.
  const story = await userStory(name, period);
  if (!story) notFound();
  return (
    <div>
      <h1 className="mb-3 flex min-w-0 items-center gap-3 text-2xl font-medium tracking-tight">
        <Monogram id={story.user.id} name={story.user.username} size={40} />
        <span className="truncate">{story.user.username}&apos;s Wrapped</span>
      </h1>
      <WrappedStory
        slides={story.slides}
        shareUrl={await absoluteUrl(`/wrapped/u/${encodeURIComponent(story.user.username)}`)}
        periods={PERIOD_OPTIONS}
        period={period}
        basePath={`/wrapped/u/${encodeURIComponent(story.user.username)}`}
        startAt={parseSlide(sp.slide)}
      />
      <ButtonLink href="/wrapped" variant="ghost" className="mt-4 w-full">
        See your own Wrapped
      </ButtonLink>
    </div>
  );
}
