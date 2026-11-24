/**
 * Notification outbox sender (E13; team/research/notification-catalog.md).
 *
 * Every Notification row is the user's in-app inbox entry from the moment it's written. This module
 * decides whether, when and how a row also goes out as a web push:
 *
 *  - Type allowlist: v1 pushes only `invited_to_bet`, `friend_joined`, `other_side_taken`. Any other
 *    type is marked SUPPRESSED (reason `type_not_enabled`) and never sent.
 *  - 120 s grouping: rows of the same type for the same recipient (and the same bet for
 *    `other_side_taken`) are held until 120 s after the first one, then go out as one push
 *    ("Maya and 2 others joined"). Followers are marked GROUPED under the leader.
 *  - Quiet hours 22:00–08:00 in the recipient's timezone (User.tz, else America/New_York): the push
 *    is DEFERRED to 08:00 local. The inbox row is visible the whole time.
 *  - Backoff: reminder types (catalog: invited_to_bet, settle/streak/recap/closing) back off push for
 *    7 days once the user has ignored that type's pushes on 7 different days without opening the
 *    app (an inbox visit or a push/inbox click). Transactional types never back off.
 *  - Per-type toggles (settings, lib/notify-prefs.ts): a type the user turned off never pushes; the
 *    row stays in the inbox as IN_APP (reason `type_off`).
 *  - Daily cap: at most DAILY_PUSH_CAP pushes per recipient-local day (same timezone rule as quiet
 *    hours). A coalesced push counts once. Over-cap rows stay in the inbox as IN_APP (reason
 *    `daily_cap`) and are never sent later as a burst.
 *  - iOS: a subscription from a Safari tab (not standalone) is never pushed to.
 *  - Freshness: bet pushes are dropped to in-app if the bet is no longer OPEN, and invites if the
 *    user has already picked.
 *
 * Cron-safe and idempotent: rows are claimed with a conditional update (status + claimId) before any
 * push, so overlapping runs never double-send; a crashed claim is retaken after 5 minutes.
 */
import { randomUUID } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { ACTIVATION_NOTICE_TYPES, clip } from "./notify";
import { BETTING_TYPES, isBettingType, pushOffTypes } from "./notify-prefs";
import { pushAllowedOn, type PushTransport, webPushTransport } from "./push";

export const PUSH_TYPES: readonly string[] = [...ACTIVATION_NOTICE_TYPES, ...BETTING_TYPES];
/**
 * Betting alerts are about a game that is about to start or is being played, so they are never
 * grouped or held: each goes out on the next pass. They have their own daily budget, so a busy night
 * cannot use up the friends' pushes (or the other way round). The time-sensitive ones are dropped to
 * the inbox in the small hours instead of arriving at 08:00 about a game long over, and when they
 * have waited too long to still be worth acting on.
 */
export const BETTING_DAILY_CAP = 6;
export const SENSITIVE_TYPES: ReadonlySet<string> = new Set(["live_spot", "pick_out", "price_alert", "slip_update"]);
/** Small hours for time-sensitive alerts: late games run past 22:00, so they may still go out until 01:00. */
export const SENSITIVE_QUIET_START_HOUR = 1;
/** How long an alert stays worth sending: a live read is stale in minutes. */
export const ALERT_TTL_MS: Readonly<Record<string, number>> = { live_spot: 20 * 60_000, pick_out: 3 * 3_600_000 };
/** Catalog "reminder" types: the only ones the ignored-push backoff applies to. */
export const REMINDER_TYPES: ReadonlySet<string> = new Set(["invited_to_bet", "streak_at_risk", "settle_reminder", "weekly_recap_ready", "bet_closing_soon"]);
export const DEFAULT_TZ = "America/New_York";
export const GROUP_WINDOW_MS = 120_000;
export const QUIET_START_HOUR = 22;
export const QUIET_END_HOUR = 8;
export const BACKOFF_IGNORED_DAYS = 7;
export const BACKOFF_MS = 7 * 24 * 60 * 60 * 1000;
/** Catalog "daily budget": at most two pushes per recipient-local day. */
export const DAILY_PUSH_CAP = 2;
const STALE_CLAIM_MS = 5 * 60 * 1000;

export type NoticeStatus = "QUEUED" | "SENDING" | "DEFERRED" | "SENT" | "GROUPED" | "IN_APP" | "SUPPRESSED";

// ---------------- Time zones / quiet hours (pure) ----------------

export function resolveTz(tz: string | null | undefined): string {
  if (!tz) return DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TZ;
  }
}

type Parts = { y: number; m: number; d: number; h: number; min: number; s: number };

function localParts(at: Date, tz: string): Parts {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
  const p = Object.fromEntries(f.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, min: +p.minute, s: +p.second };
}

/** Local wall-clock time in `tz` → the UTC instant (DST-correct for the 08:00 we care about). */
function zonedToUtc(y: number, m: number, d: number, h: number, min: number, tz: string): Date {
  const wall = Date.UTC(y, m - 1, d, h, min);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), tz);
    const offset = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s) - guess;
    guess = wall - offset;
  }
  return new Date(guess);
}

/** Local calendar day key in `tz`, e.g. "2026-11-13". */
export function localDay(at: Date, tz: string): string {
  const p = localParts(at, resolveTz(tz));
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

export function inQuietHours(at: Date, tz: string | null | undefined, type?: string): boolean {
  const h = localParts(at, resolveTz(tz)).h;
  if (type && SENSITIVE_TYPES.has(type)) return h >= SENSITIVE_QUIET_START_HOUR && h < QUIET_END_HOUR;
  return h >= QUIET_START_HOUR || h < QUIET_END_HOUR;
}

/** The next 08:00 in the recipient's timezone (today's if before 08:00, else tomorrow's). */
export function quietHoursEnd(at: Date, tz: string | null | undefined): Date {
  const zone = resolveTz(tz);
  const p = localParts(at, zone);
  if (p.h < QUIET_END_HOUR) return zonedToUtc(p.y, p.m, p.d, QUIET_END_HOUR, 0, zone);
  const next = new Date(Date.UTC(p.y, p.m - 1, p.d + 1));
  return zonedToUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), QUIET_END_HOUR, 0, zone);
}

// ---------------- Backoff (pure) ----------------

/**
 * Reminder-type backoff: pushes of this type sent after the user's last open, unopened, on
 * `BACKOFF_IGNORED_DAYS` different local days → no push until 7 days after the latest of them.
 * Returns that instant, or null when push is allowed.
 */
export function backoffUntil(a: { type: string; sentAts: Date[]; lastOpenAt: Date | null; tz: string | null | undefined; now: Date }): Date | null {
  if (!REMINDER_TYPES.has(a.type)) return null;
  const ignored = a.sentAts.filter((t) => !a.lastOpenAt || t > a.lastOpenAt);
  const days = new Set(ignored.map((t) => localDay(t, resolveTz(a.tz))));
  if (days.size < BACKOFF_IGNORED_DAYS) return null;
  const latest = Math.max(...ignored.map((t) => t.getTime()));
  const until = new Date(latest + BACKOFF_MS);
  return until > a.now ? until : null;
}

// ---------------- Grouping + copy (pure) ----------------

export type OutboxRow = {
  id: string;
  userId: string;
  type: string;
  data: string;
  status: string;
  createdAt: Date;
  sendAfter: Date | null;
};

export type NoticeData = { title: string; body: string; link: string; actor?: string; question?: string };

export function parseData(raw: string): NoticeData {
  try {
    const d = JSON.parse(raw) as Partial<NoticeData>;
    return { title: String(d.title ?? "Famlay"), body: String(d.body ?? ""), link: safeLink(d.link), actor: d.actor ? String(d.actor) : undefined, question: d.question ? String(d.question) : undefined };
  } catch {
    return { title: "Famlay", body: "", link: "/inbox" };
  }
}

/** Deep links must stay inside the app scope: a same-origin path, never `//host` or a URL. */
export function safeLink(link: unknown): string {
  return typeof link === "string" && link.startsWith("/") && !link.startsWith("//") && !link.includes("\\") ? link : "/inbox";
}

/** Same type + same recipient; `other_side_taken` also splits by bet (its deep link). A betting alert is its own group. */
export function groupKey(r: Pick<OutboxRow, "userId" | "type" | "data"> & { id?: string }): string {
  if (isBettingType(r.type)) return `${r.userId}|${r.type}|${r.id ?? parseData(r.data).link}`;
  return r.type === "other_side_taken" ? `${r.userId}|${r.type}|${parseData(r.data).link}` : `${r.userId}|${r.type}`;
}

/**
 * Which rows are due, as batches (one push each).
 * - QUEUED rows: a group is due 120 s after its first row; the batch is every row of the group
 *   created inside that 120 s window. Later rows start the next window.
 * - DEFERRED rows whose sendAfter has passed: one batch per group (the overnight backlog → one push).
 */
export function planBatches(rows: OutboxRow[], now: Date): OutboxRow[][] {
  const out: OutboxRow[][] = [];
  const deferred = new Map<string, OutboxRow[]>();
  const queued = new Map<string, OutboxRow[]>();
  for (const r of rows) {
    if (r.status === "DEFERRED") {
      if (r.sendAfter && r.sendAfter <= now) (deferred.get(groupKey(r)) ?? deferred.set(groupKey(r), []).get(groupKey(r))!).push(r);
    } else (queued.get(groupKey(r)) ?? queued.set(groupKey(r), []).get(groupKey(r))!).push(r);
  }
  for (const g of deferred.values()) out.push(g.sort((a, b) => +a.createdAt - +b.createdAt));
  for (const g of queued.values()) {
    const sorted = g.sort((a, b) => +a.createdAt - +b.createdAt);
    let i = 0;
    while (i < sorted.length) {
      const start = +sorted[i].createdAt;
      if (+now - start < GROUP_WINDOW_MS && !isBettingType(sorted[i].type)) break; // window still open: wait for the burst to finish
      const batch: OutboxRow[] = [];
      while (i < sorted.length && +sorted[i].createdAt - start <= GROUP_WINDOW_MS) batch.push(sorted[i++]);
      out.push(batch);
    }
  }
  return out;
}

function who(names: string[], n: number): string {
  const first = names.find(Boolean);
  if (!first) return `${n} friends`;
  if (n <= 1) return clip(first, 12);
  return `${clip(first, 12)} and ${n - 1} other${n - 1 > 1 ? "s" : ""}`;
}

/** One push for a batch. A single row keeps its catalog copy; a burst gets the coalesced copy. */
export function composeBatch(batch: Pick<OutboxRow, "type" | "data">[]): { title: string; body: string; link: string } {
  const items = batch.map((b) => parseData(b.data));
  // Betting alerts carry a player, a number and a price: they get the room a lock screen shows.
  if (items.length === 1) return isBettingType(batch[0].type) ? { title: clip(items[0].title, 40), body: clip(items[0].body, 170), link: items[0].link } : { title: clip(items[0].title, 30), body: clip(items[0].body, 90), link: items[0].link };
  const n = items.length;
  const names = items.map((i) => i.actor ?? "");
  const type = batch[0].type;
  if (type === "friend_joined")
    return { title: clip(`${who(names, n)} joined`, 30), body: "They're on Famlay now. You're already on the same ledger.", link: "/rivals" };
  if (type === "other_side_taken") {
    const q = items.find((i) => i.question)?.question;
    return {
      title: "The other side is filling",
      body: clip(q ? `${who(names, n)} locked against you on ${clip(q, 40)}.` : `${who(names, n)} locked against you.`, 90),
      link: items[0].link,
    };
  }
  if (type === "invited_to_bet") {
    const links = new Set(items.map((i) => i.link));
    return { title: clip(`${n} bets are waiting`, 30), body: clip(`${who(names, n)} invited you. Pick a side in two taps.`, 90), link: links.size === 1 ? items[0].link : "/inbox" };
  }
  return { title: clip(`${n} updates on Famlay`, 30), body: clip(items[0].body, 90), link: "/inbox" };
}

// ---------------- The sender ----------------

export type SenderResult = { suppressed: number; sent: number; grouped: number; deferred: number; inApp: number; pushes: number };

type Db = PrismaClient;

const BET_LINK = /^\/b\/([A-Za-z0-9_-]+)/;

/** Bet pushes only while the bet is OPEN; an invite only while the invitee has no pick. */
async function stillRelevant(db: Db, row: OutboxRow): Promise<boolean> {
  if (row.type !== "other_side_taken" && row.type !== "invited_to_bet" && row.type !== "result_proposed") return true;
  const slug = BET_LINK.exec(parseData(row.data).link)?.[1];
  if (!slug) return true;
  const bet = await db.bet.findUnique({ where: { slug }, select: { id: true, status: true } });
  if (!bet || bet.status !== "OPEN") return false;
  if (row.type === "invited_to_bet") {
    const picked = await db.pick.findFirst({ where: { userId: row.userId, outcome: { market: { betId: bet.id } } }, select: { id: true } });
    if (picked) return false;
  }
  return true;
}

/**
 * One sender pass. Safe to run from cron and from the dev interval at the same time.
 * `transport` defaults to web-push with VAPID keys from env (null → in-app only).
 */
export async function runNotificationSender(db: Db, opts: { now?: Date; transport?: PushTransport | null } = {}): Promise<SenderResult> {
  const now = opts.now ?? new Date();
  const transport = opts.transport === undefined ? webPushTransport() : opts.transport;
  const res: SenderResult = { suppressed: 0, sent: 0, grouped: 0, deferred: 0, inApp: 0, pushes: 0 };

  // 1. Types outside the v1 allowlist are never sent.
  res.suppressed = (
    await db.notification.updateMany({ where: { status: "QUEUED", type: { notIn: [...PUSH_TYPES] } }, data: { status: "SUPPRESSED", reason: "type_not_enabled" } })
  ).count;

  // 2. Plan from everything that could be due, then claim exactly those rows.
  const staleBefore = new Date(+now - STALE_CLAIM_MS);
  const claimable = {
    OR: [{ status: "QUEUED" }, { status: "DEFERRED", sendAfter: { lte: now } }, { status: "SENDING", claimedAt: { lt: staleBefore } }],
    type: { in: [...PUSH_TYPES] },
  };
  const candidates = await db.notification.findMany({
    where: claimable,
    select: { id: true, userId: true, type: true, data: true, status: true, createdAt: true, sendAfter: true },
    orderBy: { createdAt: "asc" },
    take: 1000,
  });
  // A stale SENDING row is retried as if it were queued (its window has long passed).
  const planned = planBatches(candidates.map((c) => (c.status === "SENDING" ? { ...c, status: "QUEUED" } : c)), now);
  const ids = planned.flat().map((r) => r.id);
  if (!ids.length) return res;
  const claimId = randomUUID();
  await db.notification.updateMany({ where: { id: { in: ids }, ...claimable }, data: { status: "SENDING", claimId, claimedAt: now } });
  const mine = new Set((await db.notification.findMany({ where: { claimId, status: "SENDING" }, select: { id: true } })).map((r) => r.id));

  const users = new Map<string, Awaited<ReturnType<typeof loadRecipient>>>();
  for (const planBatch of planned) {
    const claimed = planBatch.filter((r) => mine.has(r.id));
    if (!claimed.length) continue;
    const userId = claimed[0].userId;
    if (!users.has(userId)) users.set(userId, await loadRecipient(db, userId, now));
    const rcpt = users.get(userId)!;
    const finish = (rows: OutboxRow[], data: { status: NoticeStatus; reason?: string | null; sendAfter?: Date | null; sentAt?: Date | null; groupLeadId?: string | null }) =>
      rows.length ? db.notification.updateMany({ where: { id: { in: rows.map((r) => r.id) }, claimId }, data: { reason: null, sendAfter: null, ...data, claimId: null } }) : null;

    // Freshness: drop rows whose bet moved on (they stay in the inbox).
    const live: OutboxRow[] = [];
    const stale: OutboxRow[] = [];
    for (const r of claimed) ((await stillRelevant(db, r)) ? live : stale).push(r);
    if (stale.length) {
      await finish(stale, { status: "IN_APP", reason: "stale" });
      res.inApp += stale.length;
    }
    if (!live.length) continue;
    const type = live[0].type;
    const betting = isBettingType(type);

    // A betting alert that waited too long (no run for a while) is no longer worth a buzz.
    const ttl = ALERT_TTL_MS[type];
    if (ttl && +now - +live[0].createdAt > ttl) {
      await finish(live, { status: "IN_APP", reason: "expired" });
      res.inApp += live.length;
      continue;
    }

    const subs = rcpt.subs.filter((s) => pushAllowedOn(s));
    let inAppReason: string | null = null;
    if (rcpt.pushOff.has(live[0].type)) inAppReason = "type_off";
    else if (!transport) inAppReason = "push_disabled";
    else if (!rcpt.subs.length) inAppReason = "no_subscription";
    else if (!subs.length) inAppReason = "ios_not_installed";
    else {
      const until = backoffUntil({ type: live[0].type, sentAts: rcpt.sentByType.get(live[0].type) ?? [], lastOpenAt: rcpt.lastOpenAt, tz: rcpt.tz, now });
      if (until) inAppReason = "backoff";
    }
    if (inAppReason) {
      await finish(live, { status: "IN_APP", reason: inAppReason });
      res.inApp += live.length;
      continue;
    }

    if (inQuietHours(now, rcpt.tz, type)) {
      // A time-sensitive alert would be about a game long over by 08:00: it stays in the inbox.
      if (SENSITIVE_TYPES.has(type)) {
        await finish(live, { status: "IN_APP", reason: "quiet_hours" });
        res.inApp += live.length;
        continue;
      }
      await finish(live, { status: "DEFERRED", reason: "quiet_hours", sendAfter: quietHoursEnd(now, rcpt.tz) });
      res.deferred += live.length;
      continue;
    }

    // Daily cap, checked after quiet hours so an overnight backlog waits for the new day's budget.
    // Betting alerts and the friends' pushes each count against their own budget.
    const spent = rcpt.pushes.filter((p) => isBettingType(p.type) === betting).map((p) => p.at);
    if (pushesOnLocalDay(spent, now, rcpt.tz) >= (betting ? BETTING_DAILY_CAP : DAILY_PUSH_CAP)) {
      await finish(live, { status: "IN_APP", reason: "daily_cap" });
      res.inApp += live.length;
      continue;
    }

    const [lead, ...rest] = live;
    const msg = composeBatch(live);
    let delivered = false;
    for (const s of subs) {
      const r = await transport!({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, { ...msg, ids: live.map((x) => x.id), tag: groupKey(lead) });
      if (r === "ok") {
        delivered = true;
        await db.pushSubscription.update({ where: { id: s.id }, data: { lastOkAt: now, failCount: 0 } }).catch(() => null);
      } else if (r === "gone") await db.pushSubscription.delete({ where: { id: s.id } }).catch(() => null);
      else await db.pushSubscription.update({ where: { id: s.id }, data: { failCount: { increment: 1 } } }).catch(() => null);
    }
    if (!delivered) {
      await finish(live, { status: "IN_APP", reason: "push_failed" });
      res.inApp += live.length;
      continue;
    }
    res.pushes++;
    rcpt.pushes.push({ at: now, type });
    await finish([lead], { status: "SENT", sentAt: now });
    await finish(rest, { status: "GROUPED", sentAt: now, groupLeadId: lead.id });
    res.sent++;
    res.grouped += rest.length;
    const list = rcpt.sentByType.get(lead.type) ?? [];
    list.push(now);
    rcpt.sentByType.set(lead.type, list);
  }
  return res;
}

/**
 * Pushes already sent on `now`'s local calendar day in `tz`. `pushTimes` are the leaders' sentAt
 * (one per push: GROUPED followers rode the same push and aren't counted).
 */
export function pushesOnLocalDay(pushTimes: Date[], now: Date, tz: string | null | undefined): number {
  const today = localDay(now, resolveTz(tz));
  return pushTimes.filter((t) => t <= now && localDay(t, resolveTz(tz)) === today).length;
}

async function loadRecipient(db: Db, userId: string, now: Date) {
  const [user, subs, sent, lastRead, lastOpened, recentPushes, pushOff] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { tz: true } }),
    db.pushSubscription.findMany({ where: { userId }, select: { id: true, endpoint: true, p256dh: true, auth: true, ios: true, standalone: true } }),
    db.notification.findMany({
      where: { userId, status: "SENT", type: { in: [...REMINDER_TYPES] }, sentAt: { gte: new Date(+now - 60 * 24 * 60 * 60 * 1000) } },
      select: { type: true, sentAt: true },
    }),
    db.notification.findFirst({ where: { userId, readAt: { not: null } }, orderBy: { readAt: "desc" }, select: { readAt: true } }),
    db.notification.findFirst({ where: { userId, openedAt: { not: null } }, orderBy: { openedAt: "desc" }, select: { openedAt: true } }),
    // Every push (SENT leader) in the last 48 h covers any local day in any timezone; filtered by local day below.
    db.notification.findMany({ where: { userId, status: "SENT", sentAt: { gte: new Date(+now - 48 * 60 * 60 * 1000) } }, select: { sentAt: true, type: true } }),
    pushOffTypes(db, userId),
  ]);
  const sentByType = new Map<string, Date[]>();
  for (const s of sent) if (s.sentAt) (sentByType.get(s.type) ?? sentByType.set(s.type, []).get(s.type)!).push(s.sentAt);
  const opens = [lastRead?.readAt, lastOpened?.openedAt].filter((d): d is Date => !!d);
  return {
    tz: resolveTz(user?.tz),
    subs,
    sentByType,
    pushes: recentPushes.flatMap((r) => (r.sentAt ? [{ at: r.sentAt, type: r.type }] : [])),
    pushOff,
    lastOpenAt: opens.length ? new Date(Math.max(...opens.map((d) => +d))) : null,
  };
}

/** Inbox / push click: mark the user's own rows opened (and read). Returns how many changed. */
export async function markOpened(db: Db, userId: string, ids: string[], now = new Date()): Promise<number> {
  if (!ids.length) return 0;
  const a = await db.notification.updateMany({ where: { userId, id: { in: ids }, openedAt: null }, data: { openedAt: now } });
  await db.notification.updateMany({ where: { userId, id: { in: ids }, readAt: null }, data: { readAt: now } });
  return a.count;
}
