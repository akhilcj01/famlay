import { ImageResponse } from "next/og";
import { APP } from "@/lib/config";
import { prisma } from "@/lib/db";
import { formatAmerican } from "@/lib/odds/american";
import { formatStake } from "@/lib/stakes";

export const runtime = "nodejs";
export const alt = "Bet card";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function OG({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const bet = await prisma.bet.findUnique({
    where: { slug },
    include: { creator: true, markets: { orderBy: { sort: "asc" }, take: 1, include: { outcomes: { orderBy: { sort: "asc" } } } } },
  });
  const m = bet?.markets[0];
  const colors = (i: number, n: number, key: string) => (key === "draw" ? "#b9c1cf" : i === 0 ? "#00f08a" : i === n - 1 ? "#ff3d63" : "#b9c1cf");
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#07080a", color: "#f3f5f8", padding: 64, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div style={{ width: 56, height: 56, borderRadius: 14, background: "#00f08a", color: "#000", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 34, fontWeight: 900 }}>
            {APP.name[0]}
          </div>
          <div style={{ fontSize: 36, fontWeight: 900 }}>{APP.name}</div>
          <div style={{ marginLeft: "auto", fontSize: 26, color: "#7c8595", display: "flex" }}>
            {bet ? `${bet.creator.emoji} ${bet.creator.username} · ${formatStake(bet.stakeAmount, bet.stakeType)} a pick` : ""}
          </div>
        </div>
        <div style={{ fontSize: 64, fontWeight: 900, marginTop: 56, lineHeight: 1.05, display: "flex" }}>{bet?.title ?? "Bet not found"}</div>
        <div style={{ fontSize: 28, color: "#7c8595", marginTop: 16, display: "flex" }}>{m?.label ?? ""}</div>
        <div style={{ display: "flex", gap: 20, marginTop: "auto" }}>
          {m?.outcomes.map((o, i) => (
            <div key={o.id} style={{ flex: 1, display: "flex", flexDirection: "column", border: "2px solid #1d2129", borderRadius: 20, padding: 28, background: "#0e1014" }}>
              <div style={{ fontSize: 28, color: "#cfd5de", display: "flex" }}>{o.label}</div>
              <div style={{ fontSize: 64, fontWeight: 900, color: colors(i, m.outcomes.length, o.key), display: "flex" }}>{formatAmerican(o.odds)}</div>
              <div style={{ fontSize: 24, color: "#7c8595", display: "flex" }}>{Math.round(o.prob * 100)}% implied</div>
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
