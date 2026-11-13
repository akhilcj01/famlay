import { ImageResponse } from "next/og";
import { withSafeRoute } from "@/lib/api";
import { APP } from "@/lib/config";
import { betCardData } from "@/lib/bet-share-data";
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
const C = { bg: "#0a0b0d", track: "#1f2328", line: "#24282e", ink: "#f2f4f7", ink2: "#a9b0ba", ink3: "#6b727d", yes: "#1fd69a" };

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export const GET = withSafeRoute("GET /b/[slug]/og", async function get(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const bet = await betCardData(prisma, slug);

  const m = bet?.markets[0];
  const settled = bet?.status === "SETTLED";
  const voided = bet?.status === "VOID";
  const status = !bet ? null : settled ? "Settled" : voided ? "Void" : "Open";
  const title = clip(bet?.title ?? "This bet is not available", 80);
  const titleSize = title.length > 56 ? 44 : title.length > 34 ? 52 : 60;
  const footer = !bet ? APP.name : settled || voided ? `See how it landed on ${APP.name}` : `Pick a side on ${APP.name}`;
  const outs = m?.outcomes ?? [];
  const twoWay = outs.length === 2;
  const state = (key: string) => ({ won: settled && m?.result === key, lost: settled && !!m?.result && m.result !== "PUSH" && m.result !== key });
  const pct = (p: number) => Math.round(p * 100);

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: C.bg, color: C.ink, padding: "56px 64px", fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", fontSize: 30, fontWeight: 500, letterSpacing: -0.6 }}>
          <div style={{ display: "flex" }}>{APP.name}</div>
          {status && (
            <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 12, fontSize: 26, color: C.ink2 }}>
              <div style={{ width: 12, height: 12, borderRadius: 999, background: status === "Open" ? C.yes : C.ink3, display: "flex" }} />
              {status}
            </div>
          )}
        </div>
        <div style={{ fontSize: titleSize, fontWeight: 500, marginTop: 36, lineHeight: 1.1, letterSpacing: -1.5, display: "flex" }}>{title}</div>
        {m && m.label !== bet?.title && <div style={{ fontSize: 26, color: C.ink3, marginTop: 12, display: "flex" }}>{clip(m.label, 70)}</div>}

        {twoWay ? (
          <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
              {outs.map((o, i) => {
                const st = state(o.key);
                return (
                  <div key={o.key} style={{ display: "flex", flexDirection: "column", alignItems: i === 0 ? "flex-start" : "flex-end", opacity: st.lost ? 0.4 : 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 30, color: C.ink2 }}>
                      {clip(o.label, 20)}
                      {st.won && <div style={{ display: "flex", fontSize: 20, color: C.yes, border: `2px solid ${C.yes}`, borderRadius: 999, padding: "2px 14px", letterSpacing: 2 }}>WON</div>}
                    </div>
                    <div style={{ display: "flex", alignItems: "flex-start", fontSize: 168, fontWeight: 500, lineHeight: 1, letterSpacing: -6, marginTop: 4 }}>
                      {pct(o.prob)}
                      <div style={{ display: "flex", fontSize: 56, color: C.ink3, marginTop: 18, marginLeft: 6, letterSpacing: 0 }}>%</div>
                    </div>
                    <div style={{ display: "flex", fontSize: 26, color: C.ink3 }}>{formatAmericanDisplay(o.odds)}</div>
                  </div>
                );
              })}
            </div>
            <div style={{ display: "flex", gap: 8, height: 16, marginTop: 22 }}>
              <div style={{ display: "flex", width: `${Math.min(97, Math.max(3, pct(outs[0].prob)))}%`, background: C.ink, borderRadius: 999 }} />
              <div style={{ display: "flex", flex: 1, background: C.track, borderRadius: 999 }} />
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", marginTop: "auto" }}>
            {outs.slice(0, 4).map((o) => {
              const st = state(o.key);
              return (
                <div key={o.key} style={{ display: "flex", alignItems: "center", borderTop: `2px solid ${C.line}`, padding: "14px 0", opacity: st.lost ? 0.4 : 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 32, color: C.ink }}>
                    {clip(o.label, 30)}
                    {st.won && <div style={{ display: "flex", fontSize: 20, color: C.yes, border: `2px solid ${C.yes}`, borderRadius: 999, padding: "2px 14px", letterSpacing: 2 }}>WON</div>}
                  </div>
                  <div style={{ display: "flex", marginLeft: "auto", fontSize: 26, color: C.ink3 }}>{formatAmericanDisplay(o.odds)}</div>
                  <div style={{ display: "flex", width: 130, justifyContent: "flex-end", fontSize: 44, fontWeight: 500 }}>{pct(o.prob)}%</div>
                </div>
              );
            })}
          </div>
        )}
        <div style={{ display: "flex", marginTop: 26, fontSize: 24, color: C.ink3 }}>{footer}. Free to play, no real money.</div>
      </div>
    ),
    {
      ...OG_SIZE,
      status: bet ? 200 : 404,
      headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300", "X-Robots-Tag": "noindex, nofollow" },
    },
  );
});
