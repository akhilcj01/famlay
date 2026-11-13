import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicRivalry, type PublicViewer } from "@/components/rivalry/PublicRivalry";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { shareMetadata } from "@/lib/og";
import { loadRivalryShare } from "@/lib/rivalry-load";
import { appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ a: string; b: string }> };

/** Link-preview tags (link-preview-spec §1.1): versioned 1200x630 card, noindex, summary_large_image. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { a, b } = await params;
  const base = await appUrl();
  const data = await loadRivalryShare(prisma, a, b, base);
  if (!data) return { title: "Rivalry not found", robots: { index: false, follow: false } };
  const v = data.view;
  return shareMetadata({
    base,
    path: v.path,
    title: v.ogTitle,
    description: v.ogDescription,
    image: { path: `${v.path}/card?size=og&v=${v.wins}-${v.losses}-${v.pushes}`, alt: v.alt },
  });
}

/**
 * Public rivalry (/vs/{a}/{b}): the record between two players for anyone with the link, signed
 * in or not. The first name in the URL reads first (the sharer). Participants get a link to their
 * full /rivals page; nobody here sees a stake or a net.
 */
export default async function PublicRivalryPage({ params }: Params) {
  const { a, b } = await params;
  const [base, me] = await Promise.all([appUrl(), getCurrentUser()]);
  const data = await loadRivalryShare(prisma, a, b, base);
  if (!data) notFound();
  const other = me?.id === data.a.id ? data.b : me?.id === data.b.id ? data.a : null;
  const viewer: PublicViewer = other ? { kind: "participant", rivalryHref: `/rivals/${other.id}`, shareUrl: `${base}${data.view.path}` } : me ? { kind: "member" } : { kind: "guest" };
  return <PublicRivalry v={data.view} viewer={viewer} />;
}
