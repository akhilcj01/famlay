import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cronAuthorized } from "@/lib/cron-auth";

const run = vi.fn(async () => ({ suppressed: 0, sent: 0, grouped: 0, deferred: 0, inApp: 0, pushes: 0 }));
vi.mock("@/lib/notify-send", () => ({ runNotificationSender: () => run() }));
const tick = { picks: false, outs: false, live: false, results: false, hourly: true };
const alerts = vi.fn(async () => ({ tick, ran: true, picks: 0, outs: 0, live: 0, results: 0, swept: true }));
vi.mock("@/lib/advisor/alerts", () => ({ runAlerts: () => alerts() }));

const SECRET = "test-cron-secret-0123456789abcdef";

describe("/api/cron/notifications (Bearer CRON_SECRET)", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", SECRET);
    run.mockClear();
    alerts.mockClear();
  });
  afterEach(() => vi.unstubAllEnvs());

  const call = async (method: "GET" | "POST", auth?: string) => {
    const mod = await import("@/app/api/cron/notifications/route");
    const req = new Request("http://x.test/api/cron/notifications", { method, headers: auth ? { authorization: auth } : {} });
    return mod[method](req);
  };

  it("rejects a missing or wrong secret with 401 and never runs the sender", async () => {
    for (const auth of [undefined, "Bearer nope", `Bearer ${SECRET}x`, SECRET, `Basic ${SECRET}`]) {
      const res = await call("GET", auth);
      expect(res.status).toBe(401);
      expect(JSON.stringify(await res.json())).not.toContain(SECRET);
    }
    expect((await call("POST", "Bearer wrong")).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });

  it("fails closed when CRON_SECRET is unset", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("GET", "Bearer ")).status).toBe(401);
    expect(cronAuthorized("Bearer anything", undefined)).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it("runs the sender with the right secret (GET and POST)", async () => {
    const res = await call("GET", `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, due: { hourly: true }, sent: { pushes: 0 } });
    expect((await call("POST", `bearer ${SECRET}`)).status).toBe(200);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("a pass with nothing due leaves the sleeping database alone: no sender run", async () => {
    alerts.mockResolvedValueOnce({ tick: { ...tick, hourly: false }, ran: false, picks: 0, outs: 0, live: 0, results: 0, swept: false });
    const res = await call("GET", `Bearer ${SECRET}`);
    expect(await res.json()).toMatchObject({ ok: true, ran: false, sent: null });
    expect(run).not.toHaveBeenCalled();
  });
});
