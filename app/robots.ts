import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/url";

/**
 * Share pages (/b/, /join/, /u/, /wrapped/, /vs/) and OG image routes stay crawlable so link-preview bots
 * (Twitterbot etc.) can unfurl them; they are kept out of search with noindex meta + X-Robots-Tag,
 * not with Disallow (team/research/link-preview-spec.md 1.3).
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const base = await appUrl();
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/welcome", "/terms", "/privacy", "/b/", "/join/", "/u/", "/wrapped/", "/vs/", "/api/og/"],
        disallow: ["/api/", "/groups/", "/rivals/", "/me", "/new"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
