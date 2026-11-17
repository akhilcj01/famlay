import { describe, expect, it } from "vitest";
import { EVENTS, cleanProps, routeShape, safeUrl } from "@/lib/analytics-shared";

/** What may leave the app for analytics: route shapes and allow-listed counts and enums. Nothing personal. */
describe("analytics privacy rules", () => {
  it("reduces every identifying path to its shape and drops queries", () => {
    expect(routeShape("/b/abc123x?s=SECRETTOKEN1234567890")).toBe("/b/:slug");
    expect(routeShape("/u/Akhil")).toBe("/u/:user");
    expect(routeShape("/join/sundayrun")).toBe("/join/:code");
    expect(routeShape("/groups/cmwfb9snl000crsj37rllu5s6/wrapped")).toBe("/groups/:id/wrapped");
    expect(routeShape("/rivals/cmwfb9snh0003rsj3zd2uho1b")).toBe("/rivals/:id");
    expect(routeShape("/r/tok_en-123")).toBe("/r/:token");
    expect(routeShape("/wrapped/u/Akhil")).toBe("/wrapped/u/:id");
    expect(routeShape("/new?q=AJ%20vs%20TJ")).toBe("/new");
    expect(routeShape("/")).toBe("/");
  });

  it("never lets a share token or a typed bet through in a URL", () => {
    const url = safeUrl("https://callit-three.vercel.app/b/abc123x?s=SECRETTOKEN1234567890&q=AJ+vs+TJ#x");
    expect(url).toBe("https://callit-three.vercel.app/b/:slug");
    expect(safeUrl("not a url")).toBe("");
  });

  it("keeps only allow-listed properties, and only short primitives", () => {
    const out = cleanProps("bet_created", { source: "voice", stake_type: "MEALS", markets: 2, has_group: true, title: "AJ vs TJ", stakeAmount: 50, stakeLabel: "wash my car", username: "Akhil", email: "a@b.c" } as never);
    expect(out).toEqual({ app: "callit", source: "voice", stake_type: "MEALS", markets: 2, has_group: true });
    expect(cleanProps("voice_parsed", { behavior: "x".repeat(200), ms: Number.NaN }).behavior).toHaveLength(40);
    expect(cleanProps("voice_parsed", { ms: Number.NaN })).toEqual({ app: "callit" });
  });

  it("no event is allowed a property that could carry text, names, money or links", () => {
    const banned = /text|title|label|name|user|email|amount|stake_amount|token|code|slug|url|answer|reason|side$/i;
    for (const [event, props] of Object.entries(EVENTS)) for (const p of props) expect(banned.test(p), `${event}.${p}`).toBe(false);
  });
});
