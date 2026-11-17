import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { betCardPath, betCardVersion, shareMetadata } from "@/lib/og";

describe("betCardVersion", () => {
  const t = new Date("2026-11-13T12:00:00Z");
  it("encodes status and updatedAt epoch seconds", () => {
    expect(betCardVersion({ status: "OPEN", updatedAt: t })).toBe(`open-${t.getTime() / 1000}`);
  });
  it("changes when the status changes", () => {
    expect(betCardVersion({ status: "SETTLED", updatedAt: t })).not.toBe(betCardVersion({ status: "OPEN", updatedAt: t }));
  });
  it("changes when updatedAt changes", () => {
    expect(betCardVersion({ status: "OPEN", updatedAt: new Date(t.getTime() + 5000) })).not.toBe(betCardVersion({ status: "OPEN", updatedAt: t }));
  });
  it("builds a versioned card path", () => {
    expect(betCardPath("abc123", { status: "VOID", updatedAt: t })).toBe(`/b/abc123/og?v=void-${t.getTime() / 1000}`);
  });
});

describe("shareMetadata", () => {
  it("emits absolute og:url / og:image / twitter:image, 1200x630 png, noindex", () => {
    const m = shareMetadata({ base: "https://callit.app", path: "/b/x", title: "T", description: "D", image: { path: "/b/x/og?v=open-1", alt: "Bet card" } });
    const og = m.openGraph as { url: string; siteName: string; images: { url: string; secureUrl: string; width: number; height: number; type: string; alt: string }[] };
    expect(og.url).toBe("https://callit.app/b/x");
    expect(og.siteName).toBe("Famlay");
    expect(og.images[0]).toMatchObject({ url: "https://callit.app/b/x/og?v=open-1", secureUrl: "https://callit.app/b/x/og?v=open-1", width: 1200, height: 630, type: "image/png", alt: "Bet card" });
    expect((m.twitter as { images: { url: string }[] }).images[0].url).toBe("https://callit.app/b/x/og?v=open-1");
    expect(m.robots).toEqual({ index: false, follow: false });
    expect(m.alternates?.canonical).toBe("https://callit.app/b/x");
  });
});

describe("bet card privacy", () => {
  it("the OG route never formats stakes or amounts", () => {
    const src = readFileSync("app/b/[slug]/og/route.tsx", "utf8");
    expect(src).not.toMatch(/formatStake|stakeAmount|stakeType|transfers|\$\{?\s*amount/);
  });
});
