import { ImageResponse } from "next/og";
import { withSafeRoute } from "@/lib/api";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import { formatAmericanDisplay } from "@/lib/odds/american";
import { OG_SIZE } from "@/lib/og";

export const runtime = "nodejs";

/**
 * GET /b/{slug}/og?v=<status>-<updatedAt> -> 1200x630 PNG bet card for link previews.
 *
 * Privacy (link-preview-spec 1.5): title, sides, prices / implied %, and status only. Never the
 * stake, amounts, IOUs, the creator's avatar or who picked what. The `v` query only busts
 * caches; the card always renders the bet's current state, so old URLs keep returning 200.
 */
const C = { bg: "#07080a", panel: "#0e1014", line: "#1d2129", ink: "#f3f5f8", mute: "#7c8595", soft: "#cfd5de", yes: "#00f08a", no: "#ff3d63", draw: "#b9c1cf", gold: "#ffc940" };

const tone = (i: number, n: number, key: string) => (key === "draw" ? C.draw : i === 0 ? C.yes : i === n - 1 ? C.no : C.draw);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export const GET = withSafeRoute("GET /b/[slug]/og", async function get(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const bet = /^[a-zA-Z0-9_-]{1,40}$/.test(slug)
    ? await prisma.bet.findUnique({
        where: { slug },
        select: {
          title: true,
          status: true,
          markets: {
            where: { status: "ACTIVE" },
            orderBy: { sort: "asc" },
            take: 1,
            select: { label: true, result: true, outcomes: { orderBy: { sort: "asc" }, take: 3, select: { key: true, label: true, odds: true, prob: true } } },
          },
        },
      })
    : null;

  const m = bet?.markets[0];
  const settled = bet?.status === "SETTLED";
  const voided = bet?.status === "VOID";
  const status = !bet ? null : settled ? { text: "Settled", color: C.gold } : voided ? { text: "Void", color: C.mute } : { text: "Open", color: C.yes };
  const title = clip(bet?.title ?? "This bet is not available", 90);
  const titleSize = title.length > 60 ? 54 : title.length > 36 ? 64 : 76;
  const footer = !bet ? APP.name : settled || voided ? `See how it landed on ${APP.name}` : `Pick a side on ${APP.name}`;

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: C.bg, color: C.ink, padding: 64, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 56, height: 56, borderRadius: 14, background: C.yes, color: "#000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34, fontWeight: 900 }}>
            {APP.name[0]}
          </div>
          <div style={{ fontSize: 36, fontWeight: 900, display: "flex" }}>{APP.name}</div>
          {status && (
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, border: `2px solid ${status.color}`, color: status.color, borderRadius: 999, padding: "8px 22px", fontSize: 24, fontWeight: 800, letterSpacing: 3, textTransform: "uppercase" }}>
              {status.text}
            </div>
          )}
        </div>
        <div style={{ fontSize: titleSize, fontWeight: 900, marginTop: 44, lineHeight: 1.08, display: "flex" }}>{title}</div>
        {m && m.label !== bet?.title && <div style={{ fontSize: 28, color: C.mute, marginTop: 14, display: "flex" }}>{clip(m.label, 70)}</div>}
        <div style={{ display: "flex", gap: 20, marginTop: "auto" }}>
          {m?.outcomes.map((o, i) => {
            const won = settled && m.result === o.key;
            const lost = settled && !!m.result && m.result !== "PUSH" && m.result !== o.key;
            return (
              <div
                key={o.key}
                style={{ flex: 1, display: "flex", flexDirection: "column", border: `2px solid ${won ? C.yes : C.line}`, borderRadius: 20, padding: "22px 28px", background: C.panel, opacity: lost ? 0.45 : 1 }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 28, color: C.soft }}>
                  <span style={{ display: "flex" }}>{clip(o.label, 22)}</span>
                  {won && <span style={{ display: "flex", fontSize: 20, fontWeight: 900, color: "#000", background: C.yes, borderRadius: 6, padding: "2px 10px" }}>WON</span>}
                </div>
                <div style={{ fontSize: 60, fontWeight: 900, color: tone(i, m.outcomes.length, o.key), display: "flex" }}>{formatAmericanDisplay(o.odds)}</div>
                <div style={{ fontSize: 24, color: C.mute, display: "flex" }}>{Math.round(o.prob * 100)}% implied</div>
              </div>
            );
          })}
        </div>
        <div style={{ display: "flex", marginTop: 28, fontSize: 26, color: C.mute }}>{footer}</div>
      </div>
    ),
    {
      ...OG_SIZE,
      status: bet ? 200 : 404,
      headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300", "X-Robots-Tag": "noindex, nofollow" },
    },
  );
});
