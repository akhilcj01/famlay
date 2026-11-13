import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicRivalry, type PublicViewer } from "@/components/rivalry/PublicRivalry";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { shareMetadata } from "@/lib/og";
import { rivalryCardPath } from "@/lib/rivalry-link";
import { loadRivalryShare } from "@/lib/rivalry-load";
import { appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ token: string }> };

/** Link-preview tags (link-preview-spec §1.1): versioned 1200x630 card, noindex, summary_large_image. */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { token } = await params;
  const base = await appUrl();
  const data = await loadRivalryShare(prisma, token, base);
  if (!data) return { title: "Rivalry not found", robots: { index: false, follow: false } };
  const v = data.view;
  return shareMetadata({
    base,
    path: v.path,
    title: v.ogTitle,
    description: v.ogDescription,
    image: { path: rivalryCardPath(data.token, "og", v), alt: v.alt },
  });
}

/**
 * Public rivalry (/r/{token}): the record between two players for anyone with the link, signed in
 * or not. The token was minted when one of them tapped Share (lib/rivalry-link.ts); either can
 * revoke it from their rivalry page, and then this 404s. The sharer reads first. Participants get a
 * link to their full /rivals page; nobody here sees a stake or a net.
 */
export default async function PublicRivalryPage({ params }: Params) {
  const { token } = await params;
  const [base, me] = await Promise.all([appUrl(), getCurrentUser()]);
  const data = await loadRivalryShare(prisma, token, base);
  if (!data) notFound();
  const other = me?.id === data.a.id ? data.b : me?.id === data.b.id ? data.a : null;
  const viewer: PublicViewer = other
    ? { kind: "participant", rivalryHref: `/rivals/${other.id}`, link: { url: `${base}${data.view.path}`, imageUrl: rivalryCardPath(data.token, "square", data.view) } }
    : me
      ? { kind: "member" }
      : { kind: "guest" };
  return <PublicRivalry v={data.view} viewer={viewer} />;
}
