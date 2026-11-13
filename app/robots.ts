import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/url";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const base = await appUrl();
  return {
    rules: [{ userAgent: "*", allow: ["/", "/welcome", "/terms", "/privacy"], disallow: ["/api/", "/b/", "/groups/", "/join/", "/rivals/", "/u/", "/wrapped/"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
