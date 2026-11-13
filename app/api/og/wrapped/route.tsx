import { ImageResponse } from "next/og";
import { withSafeRoute } from "@/lib/api";
import { APP } from "@/lib/config";
import { wrappedCardData } from "@/lib/wrapped-data";
import type { Slide } from "@/lib/wrapped-slides";

export const runtime = "nodejs";

const color: Record<Slide["tone"], string> = { yes: "#00f08a", no: "#ff3d63", gold: "#ffc940", ink: "#f3f5f8" };

/**
 * GET /api/og/wrapped?u=<username>|g=<groupId>&period=&slide= -> 1200x630 share card for one slide.
 * Public (crawlers, no session): cards never carry stake or settled amounts (stripped in lib/wrapped-data.ts).
 */
export const GET = withSafeRoute("GET /api/og/wrapped", async function get(req: Request) {
  const { slide: s, owner } = await wrappedCardData(new URL(req.url).searchParams);
  const big = s.big.length > 14 ? 96 : s.big.length > 8 ? 130 : 170;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#07080a", color: "#f3f5f8", padding: 64, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 52, height: 52, borderRadius: 14, background: "#00f08a", color: "#000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 900 }}>
            {APP.name[0]}
          </div>
          <div style={{ fontSize: 30, fontWeight: 900, display: "flex" }}>{APP.name} Wrapped</div>
          <div style={{ marginLeft: "auto", fontSize: 26, color: "#7c8595", display: "flex" }}>{owner}</div>
        </div>
        <div style={{ display: "flex", fontSize: 26, letterSpacing: 4, textTransform: "uppercase", color: "#7c8595", marginTop: 48 }}>{s.kicker}</div>
        <div style={{ display: "flex", fontSize: big, fontWeight: 900, color: color[s.tone], lineHeight: 1, marginTop: 12 }}>{s.big}</div>
        <div style={{ display: "flex", fontSize: 48, fontWeight: 900, marginTop: 18 }}>{s.headline.slice(0, 60)}</div>
        <div style={{ display: "flex", fontSize: 28, color: "#b9c1cf", marginTop: 10 }}>{s.sub.slice(0, 90)}</div>
        <div style={{ display: "flex", marginTop: "auto", fontSize: 22, color: "#7c8595" }}>For fun and IOU tracking only · not real-money gambling</div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=600, s-maxage=600" } },
  );
});
