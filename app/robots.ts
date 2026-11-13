import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return {
    rules: [{ userAgent: "*", allow: ["/", "/welcome", "/terms", "/privacy"], disallow: ["/api/", "/b/", "/groups/", "/join/", "/rivals/", "/u/", "/wrapped/"] }],
    sitemap: `${base}/sitemap.xml`,
  };
}
