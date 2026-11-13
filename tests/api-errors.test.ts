import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GENERIC_ERROR, errorRef, redactSecrets, safeActionError, withSafeRoute } from "@/lib/api";
import { safeDigest } from "@/lib/error-ref";

describe("withSafeRoute (safe 500 for route handlers)", () => {
  afterEach(() => vi.restoreAllMocks());

  it("passes a normal response through untouched", async () => {
    const GET = withSafeRoute("GET /t", async () => NextResponse.json({ ok: true }, { status: 201 }));
    const res = await GET();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("answers a throw with a generic 500 + ref and logs the details server-side only", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const secret = "sk-proj-THISISASECRETKEY1234567890";
    const GET = withSafeRoute("GET /api/boom", async (_req: Request) => {
      throw new Error(`db exploded at /srv/app/lib/db.ts with key ${secret}`);
    });
    const res = await GET(new Request("http://x.test/api/boom"));
    expect(res.status).toBe(500);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await res.json();
    expect(Object.keys(body).sort()).toEqual(["error", "ref"]);
    expect(body.error).toBe(GENERIC_ERROR);
    expect(body.ref).toMatch(/^[0-9a-f]{12}$/);
    const text = JSON.stringify(body);
    for (const leak of ["exploded", "db.ts", secret, "stack", "at "]) expect(text).not.toContain(leak);

    // Server log has the route, ref, message and stack, with the secret masked.
    expect(log).toHaveBeenCalledTimes(1);
    const logged = log.mock.calls[0].join(" ");
    expect(logged).toContain("GET /api/boom");
    expect(logged).toContain(body.ref);
    expect(logged).toContain("db exploded");
    expect(logged).toContain('"stack"');
    expect(logged).not.toContain(secret);
  });

  it("uses Next's digest as the ref when the error has one, and handles non-Error throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const withDigest = withSafeRoute("GET /d", async () => {
      throw Object.assign(new Error("x"), { digest: "123456789" });
    });
    expect((await (await withDigest()).json()).ref).toBe("123456789");
    const str = withSafeRoute("GET /s", async () => {
      throw "plain string with detail";
    });
    const body = await (await str()).json();
    expect(body.error).toBe(GENERIC_ERROR);
    expect(JSON.stringify(body)).not.toContain("plain string");
  });

  it("lets Next control flow (notFound) through", async () => {
    const GET = withSafeRoute("GET /nf", async () => notFound());
    await expect(GET()).rejects.toThrow();
  });

  it("server actions get the generic message + ref", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = safeActionError(new Error("SQLITE_BUSY: database is locked"), "pickAction");
    expect(r.error).toBe(GENERIC_ERROR);
    expect(r.ref).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe("error refs and redaction", () => {
  it("only trusts digest-shaped values", () => {
    expect(safeDigest({ digest: "abc-123" })).toBe("abc-123");
    expect(safeDigest({ digest: "<script>" })).toBeNull();
    expect(safeDigest(new Error("x"))).toBeNull();
    expect(safeDigest(null)).toBeNull();
    expect(errorRef(new Error("x"))).toMatch(/^[0-9a-f]{12}$/);
  });
  it("masks keys, bearer tokens and URL credentials", () => {
    expect(redactSecrets("key sk-abcdefghijklmnop")).toBe("key sk-[redacted]");
    expect(redactSecrets("Authorization: Bearer abc.def.ghijkl")).toBe("Authorization: Bearer [redacted]");
    expect(redactSecrets("postgres://user:hunter22@db:5432/x")).toBe("postgres://user:[redacted]@db:5432/x");
  });
});
