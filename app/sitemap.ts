import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/url";

/** Only public marketing/legal pages; bets, groups and profiles are shared by link, not indexed. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = await appUrl();
  return ["/welcome", "/terms", "/privacy"].map((p) => ({ url: `${base}${p}`, changeFrequency: "monthly", priority: p === "/welcome" ? 1 : 0.3 }));
}
