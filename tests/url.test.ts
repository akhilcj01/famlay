import { describe, expect, it } from "vitest";
import { appUrlStrict, checkPublicAppUrl, deployIntended, resolveAppUrl } from "@/lib/app-url";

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

describe("resolveAppUrl production rules", () => {
  it("development allows http://localhost and loopback", () => {
    expect(resolveAppUrl(null, "http://localhost:3100", false)).toBe("http://localhost:3100");
    expect(resolveAppUrl(h({ host: "127.0.0.1:3100" }), undefined, false)).toBe("http://127.0.0.1:3100");
  });

  it("production rejects http origins", () => {
    expect(() => resolveAppUrl(null, "http://callit.app", true)).toThrow(/https/);
  });

  it("production rejects loopback hosts even over https", () => {
    for (const u of ["https://localhost", "https://localhost:3100", "https://127.0.0.1:3100", "https://[::1]:3000", "https://0.0.0.0", "https://app.localhost"])
      expect(() => resolveAppUrl(null, u, true), u).toThrow(/loopback/);
  });

  it("production rejects a missing or invalid env URL and never falls back to request headers", () => {
    expect(() => resolveAppUrl(h({ host: "callit.app" }), undefined, true)).toThrow(/not set/);
    expect(() => resolveAppUrl(h({ host: "callit.app" }), "nope", true)).toThrow(/valid/);
  });

  it("production accepts a public https origin, normalized", () => {
    expect(resolveAppUrl(h({ host: "127.0.0.1:3100" }), "https://callit.app/", true)).toBe("https://callit.app");
    expect(checkPublicAppUrl("https://callit.example.com")).toEqual({ ok: true, url: "https://callit.example.com" });
  });
});

describe("appUrlStrict", () => {
  it("is off outside production", () => {
    expect(appUrlStrict({ NODE_ENV: "development" })).toBe(false);
    expect(appUrlStrict({ NODE_ENV: "test" })).toBe(false);
  });
  it("is on for a production server, off for a plain local build or CALLIT_LOCAL_PROD", () => {
    expect(appUrlStrict({ NODE_ENV: "production" })).toBe(true);
    expect(appUrlStrict({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build" })).toBe(false);
    expect(appUrlStrict({ NODE_ENV: "production", CALLIT_LOCAL_PROD: "1" })).toBe(false);
  });
  it("is always on when a deploy is intended", () => {
    for (const flag of [{ CALLIT_DEPLOY: "1" }, { VERCEL: "1" }, { CI: "true" }]) {
      expect(appUrlStrict({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build", CALLIT_LOCAL_PROD: "1", ...flag })).toBe(true);
      expect(deployIntended(flag)).toBe(true);
    }
    expect(deployIntended({ CI: "false" })).toBe(false);
  });
});
