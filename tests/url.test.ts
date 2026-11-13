import { describe, expect, it } from "vitest";
import { resolveAppUrl } from "@/lib/url";

const h = (o: Record<string, string>) => new Headers(o);

describe("resolveAppUrl", () => {
  it("prefers NEXT_PUBLIC_APP_URL and strips trailing slashes", () => {
    expect(resolveAppUrl(h({ host: "evil.test" }), "https://callit.app/")).toBe("https://callit.app");
    expect(resolveAppUrl(null, "https://callit.app/base/")).toBe("https://callit.app/base");
  });

  it("falls back to forwarded host + proto, then host", () => {
    expect(resolveAppUrl(h({ "x-forwarded-host": "callit.app, proxy.internal", "x-forwarded-proto": "https", host: "10.0.0.1:3000" }), undefined)).toBe("https://callit.app");
    expect(resolveAppUrl(h({ host: "review.callit.app" }), undefined)).toBe("https://review.callit.app");
    expect(resolveAppUrl(h({ host: "127.0.0.1:3100" }), undefined)).toBe("http://127.0.0.1:3100");
    expect(resolveAppUrl(h({ host: "localhost:3100", "x-forwarded-proto": "https" }), undefined)).toBe("https://localhost:3100");
  });

  it("ignores an invalid env URL or host header", () => {
    expect(resolveAppUrl(h({ host: "callit.app" }), "not a url")).toBe("https://callit.app");
    expect(resolveAppUrl(h({ host: "bad host/<x>" }), "")).toBe("http://localhost:3000");
  });
});
