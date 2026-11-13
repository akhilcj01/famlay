import { ImageResponse } from "next/og";
import { withSafeRoute } from "@/lib/api";
import { prisma } from "@/lib/db";
import { ogFonts } from "@/lib/og-fonts";
import { CARD_SIZES, rivalryCard, type CardSize } from "@/lib/rivalry-card";
import { loadRivalryShare } from "@/lib/rivalry-load";
import { appUrl } from "@/lib/url";

export const runtime = "nodejs";

const SIZES = new Set<CardSize>(["og", "square", "story"]);

/**
 * GET /r/{token}/card?size=og|square|story&v={w}-{l}-{t} -> rivalry card PNG.
 * og (1200x630) is the public page's og:image; square (1080) and story (1080x1920) are the Web
 * Share files. `v` only busts caches when the record changes. Record, names, streak only: the
 * view-model has no amount field (lib/rivalry-share.ts). Unknown or revoked token -> 404. Short
 * cache (60s) so a revoke takes effect on shared caches quickly.
 */
export const GET = withSafeRoute("GET /r/[token]/card", async function get(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const q = new URL(req.url).searchParams.get("size") as CardSize | null;
  const size: CardSize = q && SIZES.has(q) ? q : "og";
  const data = await loadRivalryShare(prisma, token, await appUrl());
  if (!data) return new Response("Not found", { status: 404, headers: { "X-Robots-Tag": "noindex, nofollow", "Cache-Control": "no-store" } });
  return new ImageResponse(rivalryCard(data.view, size), {
    ...CARD_SIZES[size],
    fonts: await ogFonts(),
    headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=60", "X-Robots-Tag": "noindex, nofollow" },
  });
});
