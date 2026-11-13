/**
 * Rivalry share card element tree for next/og (satori). Pure JSX, no I/O: the image routes pass
 * it to ImageResponse with lib/og-fonts.ts, and tests render it to markup to prove no amount can
 * appear (tests/rivalry-share.test.ts). Satori is flexbox-only, so every box with children is
 * display:flex, and colors are literal (no CSS vars, no color-mix).
 *
 * Anatomy (DIRECTION §3.10, §4.15): scoreboard first. Two identity-color monograms, the record
 * in Archivo wdth 75 (leader --ink, trailer --ink-3), the one-line headline in Geist 700, the
 * streak in Geist Mono --gold, then a hairline footer with "Run it back on Callit" and the short
 * link (omitted on localhost). Flat --bg, no gradients, no glow, no amounts.
 */
import { APP } from "./config";
import type { RivalryShareView, ShareSide } from "./rivalry-share";

export type CardSize = "og" | "square" | "story";
export const CARD_SIZES: Record<CardSize, { width: number; height: number }> = {
  og: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
};

const C = { bg: "#0A0B0D", line: "#24282E", ink: "#F2F4F7", ink2: "#A9B0BA", ink3: "#6B727D", gold: "#F2B544" } as const;

/** Per-size type and spacing, all on the 4px grid, tuned so a 300px-wide thumbnail still reads. */
const S = {
  og: { pad: 56, mono: 136, monoR: 28, monoT: 64, name: 32, rec: 248, head: 56, sub: 30, foot: 28, word: 36 },
  square: { pad: 80, mono: 128, monoR: 28, monoT: 60, name: 36, rec: 288, head: 72, sub: 40, foot: 32, word: 44 },
  story: { pad: 96, mono: 208, monoR: 44, monoT: 100, name: 48, rec: 480, head: 88, sub: 48, foot: 40, word: 52 },
} as const;

function Mono({ s, px, r, t }: { s: ShareSide; px: number; r: number; t: number }) {
  return (
    <div
      style={{
        width: px,
        height: px,
        borderRadius: r,
        background: s.tint,
        border: `3px solid ${s.edge}`,
        color: C.ink,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "Geist",
        fontWeight: 600,
        fontSize: t,
      }}
    >
      {s.initial}
    </div>
  );
}

function Player({ s, k }: { s: ShareSide; k: (typeof S)[CardSize] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", width: k.mono + 96 }}>
      <Mono s={s} px={k.mono} r={k.monoR} t={k.monoT} />
      <div style={{ display: "flex", marginTop: 16, fontSize: k.name, fontWeight: 600, color: C.ink, maxWidth: k.mono + 96, overflow: "hidden" }}>{s.name}</div>
    </div>
  );
}

function Record({ v, size }: { v: RivalryShareView; size: number }) {
  const left = v.leader === "b" ? C.ink3 : C.ink;
  const right = v.leader === "a" ? C.ink3 : C.ink;
  return (
    <div style={{ display: "flex", alignItems: "center", fontFamily: "Archivo", fontWeight: 800, fontSize: size, lineHeight: 0.86, letterSpacing: -size * 0.01 }}>
      <span style={{ color: left }}>{String(v.wins)}</span>
      <span style={{ color: C.ink3, margin: `0 ${Math.round(size * 0.08)}px` }}>–</span>
      <span style={{ color: right }}>{String(v.losses)}</span>
    </div>
  );
}

function Meta({ v, size }: { v: RivalryShareView; size: number }) {
  const bits: string[] = [];
  if (v.settled) bits.push(`${v.settled} bet${v.settled === 1 ? "" : "s"} settled`);
  if (v.pushes) bits.push(`${v.pushes} push${v.pushes === 1 ? "" : "es"}`);
  return (
    <div style={{ display: "flex", alignItems: "center", fontSize: size, color: C.ink2, fontWeight: 500 }}>
      {v.streak && (
        <span style={{ display: "flex", fontFamily: "Geist Mono", color: C.gold, marginRight: 20 }}>
          {v.streak.name} {v.streak.text}
        </span>
      )}
      {v.streak && bits.length > 0 && <span style={{ color: C.ink3, marginRight: 20 }}>·</span>}
      {bits.length > 0 && <span style={{ display: "flex" }}>{bits.join(" · ")}</span>}
      {!v.settled && <span style={{ display: "flex" }}>No results yet</span>}
    </div>
  );
}

function Footer({ v, k }: { v: RivalryShareView; k: (typeof S)[CardSize] }) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: `2px solid ${C.line}`, paddingTop: Math.round(k.pad * 0.5), fontSize: k.foot, color: C.ink2, fontWeight: 500 }}>
      <span style={{ display: "flex" }}>{v.cta}</span>
      {v.link && <span style={{ display: "flex", fontFamily: "Geist Mono", color: C.ink2 }}>{v.link}</span>}
    </div>
  );
}

function Wordmark({ size }: { size: number }) {
  return <div style={{ display: "flex", fontSize: size, fontWeight: 700, letterSpacing: -size * 0.02, color: C.ink }}>{APP.name}</div>;
}

/** The card for one size. Root is the full canvas. */
export function rivalryCard(v: RivalryShareView, size: CardSize) {
  const k = S[size];
  const { width, height } = CARD_SIZES[size];
  const root = { width, height, display: "flex", flexDirection: "column" as const, background: C.bg, color: C.ink, fontFamily: "Geist", padding: k.pad };

  if (size === "og") {
    return (
      <div style={root}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <Wordmark size={k.word} />
          <div style={{ display: "flex", fontSize: k.foot, color: C.ink2, fontWeight: 500 }}>Head to head</div>
        </div>
        <div style={{ display: "flex", flex: 1, alignItems: "center", justifyContent: "space-between" }}>
          <Player s={v.a} k={k} />
          <Record v={v} size={k.rec} />
          <Player s={v.b} k={k} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", marginBottom: 32 }}>
          <div style={{ display: "flex", fontSize: k.head, fontWeight: 700, letterSpacing: -k.head * 0.015, lineHeight: 1.1 }}>{v.headline}</div>
          <div style={{ display: "flex", marginTop: 12 }}>
            <Meta v={v} size={k.sub} />
          </div>
        </div>
        <Footer v={v} k={k} />
      </div>
    );
  }

  const story = size === "story";
  return (
    <div style={root}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Wordmark size={k.word} />
        <div style={{ display: "flex", fontSize: k.foot, color: C.ink2, fontWeight: 500 }}>Head to head</div>
      </div>
      <div style={{ display: "flex", flex: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", paddingBottom: story ? 0 : 24 }}>
        <div style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "flex-start", padding: story ? "0 16px" : "0" }}>
          <Player s={v.a} k={k} />
          <Player s={v.b} k={k} />
        </div>
        <div style={{ display: "flex", marginTop: story ? 72 : 16 }}>
          <Record v={v} size={k.rec} />
        </div>
        <div style={{ display: "flex", marginTop: story ? 72 : 32, fontSize: k.head, fontWeight: 700, letterSpacing: -k.head * 0.015, lineHeight: 1.1, textAlign: "center", maxWidth: width - k.pad * 2 }}>
          {v.headline}
        </div>
        <div style={{ display: "flex", marginTop: story ? 28 : 20 }}>
          <Meta v={v} size={k.sub} />
        </div>
      </div>
      <Footer v={v} k={k} />
    </div>
  );
}
