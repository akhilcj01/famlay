// Pure helpers for share-card (OG) URLs and metadata. No Prisma / Next imports: unit-tested.
import type { Metadata } from "next";
import { APP } from "./config";

export const OG_SIZE = { width: 1200, height: 630 } as const;

/**
 * Cache-busting version for a bet card: changes whenever the bet's status or updatedAt changes
 * (settle, void, reopen, line added/accepted all bump updatedAt). Crawlers key their cache on the
 * image URL, so a new `?v=` is what makes WhatsApp / Discord / iMessage show the new card.
 */
export function betCardVersion(bet: { status: string; updatedAt: Date | string | number }): string {
  const t = new Date(bet.updatedAt).getTime();
  return `${bet.status.toLowerCase()}-${Number.isFinite(t) ? Math.floor(t / 1000) : 0}`;
}

/** Path (relative to the app origin) of a bet's versioned 1200x630 PNG card. */
export function betCardPath(slug: string, bet: { status: string; updatedAt: Date | string | number }): string {
  return `/b/${encodeURIComponent(slug)}/og?v=${encodeURIComponent(betCardVersion(bet))}`;
}

/** Robots meta for share pages: crawlable for link previews, never indexed. */
export const SHARE_ROBOTS: Metadata["robots"] = { index: false, follow: false };

/**
 * Canonical link-preview tag set (team/research/link-preview-spec.md 1.1). `base` is the public
 * origin from lib/url.ts, so og:url / og:image / twitter:image are absolute. Pass `image` to use
 * a specific card; omit it to inherit the colocated / root opengraph-image file.
 */
export function shareMetadata({
  base,
  path,
  title,
  description,
  image,
}: {
  base: string;
  path: string;
  title: string;
  description: string;
  image?: { path: string; alt: string; width?: number; height?: number };
}): Metadata {
  const url = `${base}${path}`;
  const img = image
    ? {
        url: `${base}${image.path}`,
        secureUrl: `${base}${image.path}`,
        width: image.width ?? OG_SIZE.width,
        height: image.height ?? OG_SIZE.height,
        type: "image/png",
        alt: image.alt,
      }
    : undefined;
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: SHARE_ROBOTS,
    openGraph: { type: "website", siteName: APP.name, url, title, description, ...(img ? { images: [img] } : {}) },
    twitter: { card: "summary_large_image", title, description, ...(img ? { images: [{ url: img.url, alt: img.alt }] } : {}) },
  };
}
