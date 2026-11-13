import type { MetadataRoute } from "next";

/** Only public marketing/legal pages; bets, groups and profiles are shared by link, not indexed. */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return ["/welcome", "/terms", "/privacy"].map((p) => ({ url: `${base}${p}`, changeFrequency: "monthly", priority: p === "/welcome" ? 1 : 0.3 }));
}
