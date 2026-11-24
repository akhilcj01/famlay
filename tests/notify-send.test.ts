import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createBet } from "@/lib/bets";
import {
  BACKOFF_MS,
  GROUP_WINDOW_MS,
  backoffUntil,
  composeBatch,
  inQuietHours,
  markOpened,
  planBatches,
  pushesOnLocalDay,
  quietHoursEnd,
  resolveTz,
  runNotificationSender,
} from "@/lib/notify-send";
import { pushPrefSchema, pushPrefs, setPushPref } from "@/lib/notify-prefs";
import { isIosUserAgent, pushAllowedOn, type PushTransport } from "@/lib/push";
import { buildMarket } from "@/lib/odds/models";
import type { AnyInput } from "@/lib/odds/types";

// web-push is never called for real: the module is mocked, and the sender gets an injected transport.
const sendNotification = vi.fn(async () => ({ statusCode: 201, body: "", headers: {} }));
vi.mock("web-push", () => ({ default: { sendNotification: (...a: unknown[]) => (sendNotification as (...x: unknown[]) => unknown)(...a) } }));

/** Outbox sender (E13) against the throwaway SQLite DB (tests/global-setup.ts). */
const db = new PrismaClient({ datasources: { db: { url: "file:./test.db" } } });
const input: AnyInput = { template: "ANY", prompt: "notify-send test", participants: ["TJ", "Akhil"], category: "sports" };

// 10:00 in New York (EST, UTC-5) on a Friday.
const DAY = new Date("2026-11-13T15:00:00Z");
// 23:00 in New York.
const NIGHT = new Date("2026-11-14T04:00:00Z");
const S = 1000;

let n = 0;
const uniq = () => `${Date.now().toString(36)}${n++}`;

async function user(opts: { tz?: string | null; sub?: { ios?: boolean; standalone?: boolean } | false } = {}) {
  const name = `ns${uniq()}`;
  const u = await db.user.create({ data: { username: name, usernameKey: name, emoji: "x", email: `${name}@ns.test`, tz: opts.tz ?? null } });
  if (opts.sub !== false)
    await db.pushSubscription.create({
      data: { userId: u.id, endpoint: `https://push.invalid/${name}`, p256dh: "p".repeat(20), auth: "a".repeat(10), ios: opts.sub?.ios ?? false, standalone: opts.sub?.standalone ?? false },
    });
  return u.id;
}

async function openBet(creatorId: string) {
  return createBet(db, {
    creatorId,
    title: "TJ vs Akhil · 15 free throws each",
    input,
    markets: [buildMarket("ml", "moneyline", "Winner", [{ key: "tj", label: "TJ", prob: 0.5 }, { key: "akhil", label: "Akhil", prob: 0.5 }], 0)],
    why: [],
    stakeType: "POINTS",
    stakeAmount: 100,
  });
}

async function notice(userId: string, type: string, createdAt: Date, extra: Record<string, unknown> = {}) {
  const data = { title: `${type} title`, body: `${type} body`, link: "/rivals", ...extra };
  return db.notification.create({ data: { userId, type, dedupeKey: `${type}:${uniq()}`, data: JSON.stringify(data), createdAt } });
}

const rows = (userId: string) => db.notification.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });

let transport: ReturnType<typeof vi.fn<PushTransport>>;
beforeEach(() => {
  transport = vi.fn<PushTransport>(async () => "ok");
  sendNotification.mockClear();
});
afterAll(() => db.$disconnect());

let creator: string;
beforeAll(async () => {
  creator = await user({ sub: false });
});

describe("type allowlist", () => {
  it("only invited_to_bet, friend_joined and other_side_taken are ever pushed; other types are SUPPRESSED", async () => {
    // One recipient per pushed type so the daily cap (2) doesn't interfere with this check.
    const [u, u2, u3] = [await user(), await user(), await user()];
    const bet = await openBet(creator);
    const t0 = new Date(+DAY - 10 * 60 * S);
    await notice(u, "friend_joined", t0, { actor: "Maya" });
    await notice(u2, "invited_to_bet", new Date(+t0 + 1), { link: `/b/${bet.slug}`, actor: "TJ" });
    await notice(u3, "other_side_taken", new Date(+t0 + 2), { link: `/b/${bet.slug}`, actor: "AJ" });
    for (const t of ["settled_result", "line_proposed", "badge_unlocked", "streak_at_risk", "weekly_recap_ready"]) await notice(u, t, t0);

    await runNotificationSender(db, { now: DAY, transport });
    const out = [...(await rows(u)), ...(await rows(u2)), ...(await rows(u3))];
    const byType = Object.fromEntries(out.map((r) => [r.type, r]));
    for (const t of ["friend_joined", "invited_to_bet", "other_side_taken"]) expect(byType[t].status).toBe("SENT");
    for (const t of ["settled_result", "line_proposed", "badge_unlocked", "streak_at_risk", "weekly_recap_ready"]) {
      expect(byType[t]).toMatchObject({ status: "SUPPRESSED", reason: "type_not_enabled", sentAt: null });
    }
    expect(transport).toHaveBeenCalledTimes(3);
    const sentTitles = transport.mock.calls.map((c) => c[1].title);
    expect(sentTitles.some((t) => /settled|line_proposed|badge|streak|recap/.test(t))).toBe(false);

    // A second run is idempotent: nothing is sent twice.
    await runNotificationSender(db, { now: new Date(+DAY + 60 * S), transport });
    expect(transport).toHaveBeenCalledTimes(3);
  });
});

describe("quiet hours (22:00–08:00 recipient-local)", () => {
  it("pure: 08:00 local end, DST-correct, America/New_York fallback for missing or bad tz", () => {
    expect(resolveTz(null)).toBe("America/New_York");
    expect(resolveTz("Mars/Olympus_Mons")).toBe("America/New_York");
    expect(resolveTz("America/Los_Angeles")).toBe("America/Los_Angeles");
    expect(inQuietHours(NIGHT, null)).toBe(true); // 23:00 ET
    expect(inQuietHours(NIGHT, "America/Los_Angeles")).toBe(false); // 20:00 PT
    expect(inQuietHours(DAY, null)).toBe(false);
    expect(quietHoursEnd(NIGHT, null).toISOString()).toBe("2026-11-14T13:00:00.000Z"); // 08:00 EST next day
    expect(quietHoursEnd(new Date("2026-11-14T07:00:00Z"), "Bad/Zone").toISOString()).toBe("2026-11-14T13:00:00.000Z"); // 02:00 ET → same day
    expect(quietHoursEnd(new Date("2026-07-01T03:00:00Z"), null).toISOString()).toBe("2026-07-01T12:00:00.000Z"); // EDT
    expect(quietHoursEnd(new Date("2026-11-14T00:00:00Z"), "Asia/Kolkata").toISOString()).toBe("2026-11-14T02:30:00.000Z"); // 05:30 IST → 08:00 IST
  });

  it("defers a push due at night to 08:00 local (tz fallback), keeps the inbox row, then sends in the morning", async () => {
    const noTz = await user({ tz: null });
    const badTz = await user({ tz: "Not/AZone" });
    const west = await user({ tz: "America/Los_Angeles" });
    const t = new Date(+NIGHT - 5 * 60 * S);
    for (const u of [noTz, badTz, west]) await notice(u, "friend_joined", t, { actor: "Maya" });

    await runNotificationSender(db, { now: NIGHT, transport });
    for (const u of [noTz, badTz]) {
      const [r] = await rows(u);
      expect(r).toMatchObject({ status: "DEFERRED", reason: "quiet_hours", sentAt: null });
      expect(r.sendAfter?.toISOString()).toBe("2026-11-14T13:00:00.000Z");
    }
    expect((await rows(west))[0].status).toBe("SENT"); // 20:00 in LA: not quiet
    expect(transport).toHaveBeenCalledTimes(1);

    // Still deferred at 07:59 ET; sent at 08:00.
    await runNotificationSender(db, { now: new Date("2026-11-14T12:59:00Z"), transport });
    expect((await rows(noTz))[0].status).toBe("DEFERRED");
    await runNotificationSender(db, { now: new Date("2026-11-14T13:00:30Z"), transport });
    for (const u of [noTz, badTz]) expect((await rows(u))[0]).toMatchObject({ status: "SENT", reason: null });
    expect(transport).toHaveBeenCalledTimes(3);
  });
});

describe("120-second grouping", () => {
  it("pure: a group is held until 120 s after its first row; later rows start the next window", () => {
    const r = (id: string, s: number, userId = "u", type = "friend_joined") => ({ id, userId, type, data: "{}", status: "QUEUED", createdAt: new Date(+DAY + s * S), sendAfter: null });
    const all = [r("a", 0), r("b", 30), r("c", 119), r("d", 200), r("x", 0, "v")];
    expect(planBatches(all, new Date(+DAY + 60 * S))).toEqual([]);
    const due = planBatches(all, new Date(+DAY + GROUP_WINDOW_MS));
    expect(due.map((b) => b.map((x) => x.id))).toEqual([["a", "b", "c"], ["x"]]);
    const later = planBatches(all, new Date(+DAY + 320 * S));
    expect(later.map((b) => b.map((x) => x.id))).toEqual([["a", "b", "c"], ["d"], ["x"]]);
  });

  it("coalesces a burst of the same type into one push: 'Maya and 2 others joined'", async () => {
    const u = await user();
    const t0 = new Date(+DAY - 5 * 60 * S);
    const a = await notice(u, "friend_joined", t0, { actor: "Maya" });
    await notice(u, "friend_joined", new Date(+t0 + 40 * S), { actor: "Rishi" });
    await notice(u, "friend_joined", new Date(+t0 + 110 * S), { actor: "Sam" });

    // Inside the window: nothing yet.
    await runNotificationSender(db, { now: new Date(+t0 + 90 * S), transport });
    expect(transport).not.toHaveBeenCalled();

    await runNotificationSender(db, { now: new Date(+t0 + 121 * S), transport });
    expect(transport).toHaveBeenCalledTimes(1);
    const payload = transport.mock.calls[0][1];
    expect(payload.title).toBe("Maya and 2 others joined");
    expect(payload.ids).toHaveLength(3);
    const out = await rows(u);
    expect(out.map((r) => r.status)).toEqual(["SENT", "GROUPED", "GROUPED"]);
    expect(out.slice(1).every((r) => r.groupLeadId === a.id)).toBe(true);
  });

  it("other_side_taken groups per bet; separate bets get separate pushes", async () => {
    const u = await user();
    const [b1, b2] = [await openBet(creator), await openBet(creator)];
    const t0 = new Date(+DAY - 5 * 60 * S);
    await notice(u, "other_side_taken", t0, { link: `/b/${b1.slug}`, actor: "AJ", question: "TJ vs Akhil" });
    await notice(u, "other_side_taken", new Date(+t0 + 10 * S), { link: `/b/${b1.slug}`, actor: "Maya", question: "TJ vs Akhil" });
    await notice(u, "other_side_taken", new Date(+t0 + 20 * S), { link: `/b/${b2.slug}`, actor: "Sam" });
    await runNotificationSender(db, { now: DAY, transport });
    expect(transport).toHaveBeenCalledTimes(2);
    const grouped = transport.mock.calls.map((c) => c[1]).find((p) => p.ids.length === 2)!;
    expect(grouped).toMatchObject({ title: "The other side is filling", body: "AJ and 1 other locked against you on TJ vs Akhil.", link: `/b/${b1.slug}` });
  });

  it("coalesced copy stays inside catalog limits", () => {
    const long = (actor: string) => ({ type: "invited_to_bet", data: JSON.stringify({ title: "t", body: "b", link: `/b/${actor}`, actor: "A very long username" }) });
    const m = composeBatch([long("x"), long("y"), long("z")]);
    expect(m.title.length).toBeLessThanOrEqual(30);
    expect(m.body.length).toBeLessThanOrEqual(90);
    expect(m.link).toBe("/inbox"); // spans bets
  });
});

describe("7-day backoff for ignored reminder pushes", () => {
  it("pure: 7 different days of unopened pushes → no push for 7 days; an open resets; transactional types never back off", () => {
    const days = Array.from({ length: 7 }, (_, i) => new Date(+DAY - (6 - i) * 86_400_000));
    const now = new Date(+DAY + 3600_000);
    expect(backoffUntil({ type: "invited_to_bet", sentAts: days, lastOpenAt: null, tz: null, now })?.getTime()).toBe(+days[6] + BACKOFF_MS);
    expect(backoffUntil({ type: "invited_to_bet", sentAts: days.slice(1), lastOpenAt: null, tz: null, now })).toBeNull(); // 6 days
    expect(backoffUntil({ type: "invited_to_bet", sentAts: days, lastOpenAt: days[3], tz: null, now })).toBeNull(); // opened mid-run
    expect(backoffUntil({ type: "friend_joined", sentAts: days, lastOpenAt: null, tz: null, now })).toBeNull();
    expect(backoffUntil({ type: "invited_to_bet", sentAts: days, lastOpenAt: null, tz: null, now: new Date(+days[6] + BACKOFF_MS + 1) })).toBeNull(); // window over
  });

  it("an ignoring recipient gets inbox-only invites; transactional pushes and the inbox continue; opening resumes push", async () => {
    const u = await user();
    for (let i = 7; i >= 1; i--) {
      const at = new Date(+DAY - i * 86_400_000);
      await db.notification.create({
        data: { userId: u, type: "invited_to_bet", dedupeKey: `old:${uniq()}`, data: JSON.stringify({ title: "x", body: "y", link: "/b/old" }), createdAt: at, status: "SENT", sentAt: at },
      });
    }
    const bet = await openBet(creator);
    const t0 = new Date(+DAY - 5 * 60 * S);
    const inv = await notice(u, "invited_to_bet", t0, { link: `/b/${bet.slug}`, actor: "TJ" });
    await notice(u, "friend_joined", t0, { actor: "Maya" });
    await runNotificationSender(db, { now: DAY, transport });
    expect((await db.notification.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe("IN_APP");
    expect((await db.notification.findUniqueOrThrow({ where: { id: inv.id } })).reason).toBe("backoff");
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][1].title).toContain("friend_joined");

    // The user opens the inbox row: backoff lifts for the next invite.
    await markOpened(db, u, [inv.id], new Date(+DAY + 60 * S));
    const bet2 = await openBet(creator);
    await notice(u, "invited_to_bet", new Date(+DAY + 2 * 60 * S), { link: `/b/${bet2.slug}`, actor: "TJ" });
    await runNotificationSender(db, { now: new Date(+DAY + 10 * 60 * S), transport });
    expect(transport).toHaveBeenCalledTimes(2);
  });
});

describe("iOS 16.4 rule: web push only from the Home Screen app", () => {
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
  const IPAD_DESKTOP_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";

  it("pure: detection and eligibility", () => {
    expect(isIosUserAgent(IPHONE)).toBe(true);
    expect(isIosUserAgent(IPAD_DESKTOP_UA, 5)).toBe(true);
    expect(isIosUserAgent(IPAD_DESKTOP_UA, 0)).toBe(false);
    expect(pushAllowedOn({ ios: true, standalone: false })).toBe(false);
    expect(pushAllowedOn({ ios: true, standalone: true })).toBe(true);
    expect(pushAllowedOn({ ios: false, standalone: false })).toBe(true);
  });

  it("an iOS Safari-tab subscription gets in-app only; the installed app gets the push", async () => {
    const tab = await user({ sub: { ios: true, standalone: false } });
    const app = await user({ sub: { ios: true, standalone: true } });
    const t0 = new Date(+DAY - 5 * 60 * S);
    await notice(tab, "friend_joined", t0, { actor: "Maya" });
    await notice(app, "friend_joined", t0, { actor: "Maya" });
    await runNotificationSender(db, { now: DAY, transport });
    expect((await rows(tab))[0]).toMatchObject({ status: "IN_APP", reason: "ios_not_installed", sentAt: null });
    expect((await rows(app))[0].status).toBe("SENT");
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0][0].endpoint).toContain("push.invalid");
  });
});

describe("delivery edge cases", () => {
  it("no subscription or no VAPID keys → inbox only; dead subscriptions are removed", async () => {
    const none = await user({ sub: false });
    await notice(none, "friend_joined", new Date(+DAY - 300 * S));
    await runNotificationSender(db, { now: DAY, transport });
    expect((await rows(none))[0]).toMatchObject({ status: "IN_APP", reason: "no_subscription" });

    const keyless = await user();
    await notice(keyless, "friend_joined", new Date(+DAY - 300 * S));
    await runNotificationSender(db, { now: DAY, transport: null });
    expect((await rows(keyless))[0]).toMatchObject({ status: "IN_APP", reason: "push_disabled" });

    const gone = await user();
    await notice(gone, "friend_joined", new Date(+DAY - 300 * S));
    await runNotificationSender(db, { now: DAY, transport: async () => "gone" });
    expect((await rows(gone))[0]).toMatchObject({ status: "IN_APP", reason: "push_failed" });
    expect(await db.pushSubscription.count({ where: { userId: gone } })).toBe(0);
  });

  it("a bet that is no longer OPEN drops its push (row stays in the inbox)", async () => {
    const u = await user();
    const bet = await openBet(creator);
    await db.bet.update({ where: { id: bet.id }, data: { status: "SETTLED" } });
    await notice(u, "other_side_taken", new Date(+DAY - 300 * S), { link: `/b/${bet.slug}` });
    await runNotificationSender(db, { now: DAY, transport });
    expect((await rows(u))[0]).toMatchObject({ status: "IN_APP", reason: "stale" });
    expect(transport).not.toHaveBeenCalled();
  });

  it("overlapping runs never double-send", async () => {
    const u = await user();
    await notice(u, "friend_joined", new Date(+DAY - 300 * S));
    await Promise.all([runNotificationSender(db, { now: DAY, transport }), runNotificationSender(db, { now: DAY, transport })]);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("the default transport goes through the mocked web-push with VAPID details, never a real endpoint", async () => {
    const { webPushTransport } = await import("@/lib/push");
    const t = webPushTransport({ publicKey: "pub", privateKey: "priv", subject: "mailto:x@callit.invalid" })!;
    expect(await t({ endpoint: "https://push.invalid/e", p256dh: "p", auth: "a" }, { title: "T", body: "B", link: "/", ids: ["1"], tag: "u|friend_joined" })).toBe("ok");
    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(webPushTransport(null)).toBeNull();
  });
});

describe("daily cap: 2 pushes per recipient-local day", () => {
  it("pure: counts pushes on the recipient's local day (America/New_York fallback)", () => {
    // 00:30 ET Nov 13 and 23:30 ET Nov 13 are the same local day; 23:30 ET Nov 12 is not.
    const t = (iso: string) => new Date(iso);
    const times = [t("2026-11-13T05:30:00Z"), t("2026-11-14T04:30:00Z"), t("2026-11-13T04:30:00Z")];
    expect(pushesOnLocalDay(times, t("2026-11-14T04:45:00Z"), null)).toBe(2);
    expect(pushesOnLocalDay(times, t("2026-11-14T04:45:00Z"), "Bad/Zone")).toBe(2);
    // In LA (UTC-8) 04:30Z Nov 14 is 20:30 Nov 13 and 05:30Z Nov 13 is 21:30 Nov 12.
    expect(pushesOnLocalDay(times, t("2026-11-14T04:45:00Z"), "America/Los_Angeles")).toBe(1);
  });

  it("third push of the day stays in the inbox as daily_cap and is not sent later; a coalesced push counts once", async () => {
    const u = await user();
    const [b1, b2] = [await openBet(creator), await openBet(creator)];
    const t0 = new Date(+DAY - 10 * 60 * S);
    // Push 1: a burst of three friend_joined (coalesced → one push).
    await notice(u, "friend_joined", t0, { actor: "Maya" });
    await notice(u, "friend_joined", new Date(+t0 + 10 * S), { actor: "Rishi" });
    await notice(u, "friend_joined", new Date(+t0 + 20 * S), { actor: "Sam" });
    // Push 2 and the over-cap third.
    await notice(u, "other_side_taken", new Date(+t0 + 30 * S), { link: `/b/${b1.slug}`, actor: "AJ" });
    await notice(u, "other_side_taken", new Date(+t0 + 40 * S), { link: `/b/${b2.slug}`, actor: "TJ" });
    await runNotificationSender(db, { now: DAY, transport });
    expect(transport).toHaveBeenCalledTimes(2);
    const out = await rows(u);
    expect(out.map((r) => r.status)).toEqual(["SENT", "GROUPED", "GROUPED", "SENT", "IN_APP"]);
    expect(out[4]).toMatchObject({ reason: "daily_cap", sentAt: null, sendAfter: null });

    // Later the same local day: another event is capped too; the capped row is never retried as a burst.
    await notice(u, "invited_to_bet", new Date(+DAY + 3600 * S), { link: `/b/${b2.slug}`, actor: "TJ" });
    await runNotificationSender(db, { now: new Date(+DAY + 3600 * S + 130 * S), transport });
    expect(transport).toHaveBeenCalledTimes(2);
    expect((await rows(u)).at(-1)).toMatchObject({ status: "IN_APP", reason: "daily_cap" });

    // Next local day: budget resets for new events only.
    const tomorrow = new Date(+DAY + 86_400_000);
    await notice(u, "friend_joined", new Date(+tomorrow - 300 * S), { actor: "Ava" });
    await runNotificationSender(db, { now: tomorrow, transport });
    expect(transport).toHaveBeenCalledTimes(3);
    expect(transport.mock.calls[2][1].ids).toHaveLength(1);
    expect((await rows(u)).filter((r) => r.reason === "daily_cap")).toHaveLength(2);
  });

  it("the overnight backlog uses the new day's budget, not yesterday's", async () => {
    const u = await user();
    // Two pushes in the evening (19:00 and 20:00 ET).
    await notice(u, "friend_joined", new Date("2026-11-13T23:55:00Z"), { actor: "A" });
    await runNotificationSender(db, { now: new Date("2026-11-14T00:00:00Z"), transport });
    await notice(u, "friend_joined", new Date("2026-11-14T00:55:00Z"), { actor: "B" });
    await runNotificationSender(db, { now: new Date("2026-11-14T01:00:00Z"), transport });
    expect(transport).toHaveBeenCalledTimes(2);
    // 23:00 ET: deferred to 08:00, then sent on the new day.
    await notice(u, "friend_joined", new Date("2026-11-14T03:55:00Z"), { actor: "C" });
    await runNotificationSender(db, { now: NIGHT, transport });
    expect((await rows(u)).at(-1)?.status).toBe("DEFERRED");
    await runNotificationSender(db, { now: new Date("2026-11-14T13:00:30Z"), transport });
    expect(transport).toHaveBeenCalledTimes(3);
    expect((await rows(u)).at(-1)?.status).toBe("SENT");
  });
});

describe("per-type toggles", () => {
  it("default ON; a toggled-off type never pushes but keeps its inbox row; other types still push", async () => {
    const u = await user();
    expect(await pushPrefs(db, u)).toEqual({ invited_to_bet: true, friend_joined: true, other_side_taken: true, result_proposed: true, bet_settled: true, picks_ready: true, pick_out: true, live_spot: true, results_ready: true, price_alert: true, slip_update: true });
    await setPushPref(db, u, { type: "friend_joined", push: "off" });
    expect(await pushPrefs(db, u)).toMatchObject({ friend_joined: false, invited_to_bet: true });

    const bet = await openBet(creator);
    await notice(u, "friend_joined", new Date(+DAY - 300 * S), { actor: "Maya" });
    await notice(u, "invited_to_bet", new Date(+DAY - 290 * S), { link: `/b/${bet.slug}`, actor: "TJ" });
    await runNotificationSender(db, { now: DAY, transport });
    expect(transport).toHaveBeenCalledTimes(1);
    const out = Object.fromEntries((await rows(u)).map((r) => [r.type, r]));
    expect(out.friend_joined).toMatchObject({ status: "IN_APP", reason: "type_off", sentAt: null });
    expect(out.invited_to_bet.status).toBe("SENT");

    // Turning it back on affects new rows only; the type_off row is never sent later.
    await setPushPref(db, u, { type: "friend_joined", push: true });
    await runNotificationSender(db, { now: new Date(+DAY + 600 * S), transport });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("rejects unknown types and junk values", async () => {
    const u = await user();
    await expect(setPushPref(db, u, { type: "settled_result" as never, push: false })).rejects.toThrow();
    await expect(setPushPref(db, u, { type: "friend_joined", push: "maybe" as never })).rejects.toThrow();
    expect(pushPrefSchema.safeParse({ type: "other_side_taken", push: "on" })).toMatchObject({ success: true, data: { push: true } });
  });
});

describe("betting alerts", () => {
  // 02:00 in New York.
  const SMALL_HOURS = new Date("2026-11-14T07:00:00Z");

  it("go out on the next pass with no grouping wait, one push each", async () => {
    const u = await user();
    await notice(u, "pick_out", new Date(+DAY - 5 * S), { title: "Brunson is out", body: "Jalen Brunson is listed out." });
    await notice(u, "live_spot", new Date(+DAY - 4 * S), { title: "Live: NYK at BOS" });
    await notice(u, "price_alert", new Date(+DAY - 3 * S));
    await runNotificationSender(db, { now: DAY, transport });
    const out = await rows(u);
    expect(out.map((r) => r.status)).toEqual(["SENT", "SENT", "SENT"]);
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it("have their own daily budget of six, apart from the friends' two", async () => {
    const u = await user();
    const bet = await openBet(creator);
    await notice(u, "friend_joined", new Date(+DAY - 600 * S), { actor: "Maya" });
    await notice(u, "invited_to_bet", new Date(+DAY - 500 * S), { link: `/b/${bet.slug}`, actor: "TJ" });
    for (let i = 0; i < 7; i++) await notice(u, "slip_update", new Date(+DAY - (100 - i) * S));
    await runNotificationSender(db, { now: DAY, transport });
    const out = await rows(u);
    expect(out.filter((r) => r.type !== "slip_update").map((r) => r.status)).toEqual(["SENT", "SENT"]);
    const slips = out.filter((r) => r.type === "slip_update");
    expect(slips.filter((r) => r.status === "SENT")).toHaveLength(6);
    expect(slips.at(-1)).toMatchObject({ status: "IN_APP", reason: "daily_cap" });
  });

  it("time-sensitive ones still go out at 23:00, stay in the inbox in the small hours, and are never held till morning", async () => {
    const late = await user();
    await notice(late, "live_spot", new Date(+NIGHT - 60 * S));
    await notice(late, "picks_ready", new Date(+NIGHT - 50 * S));
    await runNotificationSender(db, { now: NIGHT, transport });
    const [spot, picks] = await rows(late);
    expect(spot.status).toBe("SENT");
    expect(picks).toMatchObject({ status: "DEFERRED", reason: "quiet_hours" });

    const night = await user();
    await notice(night, "live_spot", new Date(+SMALL_HOURS - 60 * S));
    await runNotificationSender(db, { now: SMALL_HOURS, transport });
    expect((await rows(night))[0]).toMatchObject({ status: "IN_APP", reason: "quiet_hours", sendAfter: null });
  });

  it("a live read that waited too long is not sent", async () => {
    const u = await user();
    await notice(u, "live_spot", new Date(+DAY - 25 * 60 * S));
    await notice(u, "picks_ready", new Date(+DAY - 25 * 60 * S));
    await runNotificationSender(db, { now: DAY, transport });
    const [spot, picks] = await rows(u);
    expect(spot).toMatchObject({ status: "IN_APP", reason: "expired" });
    expect(picks.status).toBe("SENT");
  });

  it("a turned-off alert type stays in the inbox", async () => {
    const u = await user();
    await setPushPref(db, u, { type: "live_spot", push: false });
    await notice(u, "live_spot", new Date(+DAY - 30 * S));
    await runNotificationSender(db, { now: DAY, transport });
    expect((await rows(u))[0]).toMatchObject({ status: "IN_APP", reason: "type_off" });
  });

  it("keep room for a player, a number and a price", () => {
    const body = "Fam's chances: Brunson 25+ points 64%, Hart 8+ rebounds 61%, Bridges 3+ threes 55%. Prices move, so check yours.";
    expect(composeBatch([{ type: "picks_ready", data: JSON.stringify({ title: "Tonight's 3 picks are in", body, link: "/props" }) }]).body).toBe(body);
    expect(composeBatch([{ type: "friend_joined", data: JSON.stringify({ title: "x", body, link: "/rivals" }) }]).body.length).toBeLessThanOrEqual(90);
    expect(inQuietHours(NIGHT, null, "live_spot")).toBe(false);
    expect(inQuietHours(NIGHT, null, "picks_ready")).toBe(true);
    expect(inQuietHours(SMALL_HOURS, null, "live_spot")).toBe(true);
  });
});
