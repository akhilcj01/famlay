import { ImageResponse } from "next/og";
import { APP } from "@/lib/config";
import { LogoMark } from "@/components/Logo";

export const alt = `${APP.name}: ${APP.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OG() {
  const tiles = [
    ["AJ", "+140", "#19d3c5"],
    ["Rishi", "-160", "#ff3d63"],
  ] as const;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#07080a", color: "#f3f5f8", padding: 72, fontFamily: "sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <LogoMark size={72} tile />
          <div style={{ fontSize: 44, fontWeight: 900, display: "flex" }}>{APP.name}</div>
        </div>
        <div style={{ display: "flex", fontSize: 76, fontWeight: 900, marginTop: 56, lineHeight: 1.05 }}>Bet your friends on anything.</div>
        <div style={{ display: "flex", fontSize: 32, color: "#7c8595", marginTop: 18 }}>AI sets the line. Live odds. A ledger that keeps score.</div>
        <div style={{ display: "flex", gap: 20, marginTop: "auto" }}>
          {tiles.map(([l, o, c]) => (
            <div key={l} style={{ flex: 1, display: "flex", flexDirection: "column", border: "2px solid #1d2129", borderRadius: 20, padding: 26, background: "#0e1014" }}>
              <div style={{ display: "flex", fontSize: 26, color: "#cfd5de" }}>{l}</div>
              <div style={{ display: "flex", fontSize: 60, fontWeight: 900, color: c }}>{o}</div>
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
