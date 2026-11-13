import { ImageResponse } from "next/og";
import { withSafeRoute } from "@/lib/api";
import { APP } from "@/lib/config";
import { groupStory, parsePeriod, parseSlide, userStory } from "@/lib/wrapped-data";
import type { Slide } from "@/lib/wrapped-slides";

export const runtime = "nodejs";

const color: Record<Slide["tone"], string> = { yes: "#00f08a", no: "#ff3d63", gold: "#ffc940", ink: "#f3f5f8" };

/**
 * GET /api/og/wrapped?u=<username>|g=<groupId>&period=&slide= -> 1200x630 share card for one slide.
 * Public (crawlers, no session): cards never carry stake or settled amounts (stripped in lib/wrapped-data.ts).
 */
export const GET = withSafeRoute("GET /api/og/wrapped", async function get(req: Request) {
  const q = new URL(req.url).searchParams;
  const period = parsePeriod(q.get("period"));
  const u = q.get("u");
  const g = q.get("g");
  const story = u ? await userStory(u.slice(0, 40), period) : g && /^[a-zA-Z0-9_-]{1,40}$/.test(g) ? await groupStory(g, period) : null;
  const slides = story?.slides ?? [];
  const s: Slide = slides[Math.min(parseSlide(q.get("slide")), Math.max(0, slides.length - 1))] ?? {
    id: "x",
    kicker: "Callit Wrapped",
    big: "?",
    headline: "Not found",
    sub: "",
    tone: "ink",
    emoji: "",
  };
  const owner = story ? ("user" in story ? `${story.user.emoji} ${story.user.username}` : `${story.group.emoji} ${story.group.name}`) : "";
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
