/**
 * Lead-change moments (DIRECTION §3.12 item 1, §4.15). Pure: no React, no Prisma.
 *
 * Input is one viewer's head-to-head results against one friend: exactly the games lib/stats.ts
 * counts (pairResult(): different sides, one of the two won; shared losses and games a third person
 * won are not games; first pick per person; one game per market). The loaders in
 * lib/rivalry-load.ts read them from rivalryGames() / headToHeadGames(), never a second rule.
 * Output is the event caused by the MOST RECENT settlement, if any.
 *
 * Rules
 * - Pushes (and voids, which settle as pushes) count as T: they never change who leads and never
 *   extend or break a streak (same as headToHeadStreak).
 * - "The most recent settlement" is every decided game sharing the latest settledAt. One settle
 *   stamps every pick on the bet with the same instant, so a multi-market bet, or several bets
 *   settled in one go, is one batch: we compare the record before the batch with the record after.
 * - Lead is wins − losses. Kinds, from the viewer's side:
 *     took_lead        tied or behind -> ahead. 0–0 -> 1–0 counts: the first result of a series
 *                      puts you up, and the copy says so plainly ("You're up on Dev, 1–0").
 *     tied             behind -> level ("You're level with Dev, 6–6").
 *     lost_lead        tied or ahead -> behind (the friend took the lead; quiet line only).
 *     caught           ahead -> level (the friend drew level; quiet line only).
 *     streak_milestone the viewer's W streak reached 3, 5 or 10 in this batch and the lead didn't
 *                      change hands.
 * - Precedence: a change of leader (took_lead / lost_lead) beats a level (tied / caught), which
 *   beats a milestone. The flip is the bigger news; the streak still rides along on the event
 *   (`streak`, shown in mono as W-3). A batch that leaves the lead where it was and crosses no
 *   milestone returns null.
 */
import { headToHeadStreak, type H2HStreak } from "./stats";

export type H2HResult = { betId: string; result: "W" | "L" | "P"; settledAt: Date; title?: string };
export type WLT = { w: number; l: number; t: number };
export type LeadChangeKind = "took_lead" | "tied" | "lost_lead" | "caught" | "streak_milestone";

export type LeadChangeEvent = {
  kind: LeadChangeKind;
  /** Stable across renders and devices: `${friendId}:${betId}:${kind}` (the batch's latest bet). */
  id: string;
  friendId: string;
  friendName: string;
  betId: string;
  /** every bet in the batch (one settle can close several): the bet page plays the moment when it's one of these */
  betIds: string[];
  /** title of that bet, for "Settled on …" (only when the caller passes one) */
  betTitle: string | null;
  recordBefore: WLT;
  recordAfter: WLT;
  /** viewer's current H2H streak after the batch (pushes skipped) */
  streak: H2HStreak | null;
  /** 3, 5 or 10 when the batch crossed it on a W streak, regardless of kind */
  milestone: number | null;
  settledAt: Date;
};

export const STREAK_MILESTONES = [3, 5, 10] as const;
/** Events older than this never surface (Home and the rivalry page). */
export const LEAD_FRESH_DAYS = 7;

const tally = (games: H2HResult[]): WLT => ({
  w: games.filter((g) => g.result === "W").length,
  l: games.filter((g) => g.result === "L").length,
  t: games.filter((g) => g.result === "P").length,
});
const sign = (r: WLT) => Math.sign(r.w - r.l);

export function leadChange({ friendId, friendName, games }: { friendId: string; friendName: string; games: H2HResult[] }): LeadChangeEvent | null {
  if (!games.length) return null;
  // Chronological, stable on ties (input order), so the batch and the streak are deterministic.
  const sorted = games.map((g, i) => ({ g, i })).sort((a, b) => a.g.settledAt.getTime() - b.g.settledAt.getTime() || a.i - b.i);
  const lastAt = sorted[sorted.length - 1].g.settledAt.getTime();
  const before = sorted.filter((x) => x.g.settledAt.getTime() < lastAt).map((x) => x.g);
  const batch = sorted.filter((x) => x.g.settledAt.getTime() === lastAt).map((x) => x.g);
  const all = [...before, ...batch];

  const recordBefore = tally(before);
  const recordAfter = tally(all);
  const s0 = sign(recordBefore);
  const s1 = sign(recordAfter);

  const streakOf = (xs: H2HResult[]) => headToHeadStreak(xs.map((g) => ({ result: g.result, at: g.settledAt })));
  const streak = streakOf(all);
  const prev = streakOf(before);
  const prevW = prev?.kind === "W" ? prev.count : 0;
  const nowW = streak?.kind === "W" ? streak.count : 0;
  const milestone = [...STREAK_MILESTONES].reverse().find((m) => prevW < m && nowW >= m) ?? null;

  let kind: LeadChangeKind | null = null;
  if (s1 > 0 && s0 <= 0) kind = "took_lead";
  else if (s1 < 0 && s0 >= 0) kind = "lost_lead";
  else if (s1 === 0 && s0 < 0) kind = "tied";
  else if (s1 === 0 && s0 > 0) kind = "caught";
  else if (milestone) kind = "streak_milestone";
  if (!kind) return null;

  // Anchor the id on one bet of the batch, chosen independent of input order (largest betId).
  const anchor = [...batch].sort((a, b) => (a.betId < b.betId ? -1 : a.betId > b.betId ? 1 : 0)).pop()!;
  return {
    kind,
    id: `${friendId}:${anchor.betId}:${kind}`,
    friendId,
    friendName,
    betId: anchor.betId,
    betIds: [...new Set(batch.map((g) => g.betId))].sort(),
    betTitle: anchor.title ?? null,
    recordBefore,
    recordAfter,
    streak,
    milestone,
    settledAt: new Date(lastAt),
  };
}

/** Celebrated (one-time moment) for the viewer; the others only get a quiet line. */
export const isCelebration = (k: LeadChangeKind) => k === "took_lead" || k === "tied" || k === "streak_milestone";

export const isFresh = (e: Pick<LeadChangeEvent, "settledAt">, now: Date, days = LEAD_FRESH_DAYS) => {
  const age = now.getTime() - e.settledAt.getTime();
  return age >= -60_000 && age <= days * 86_400_000;
};

/**
 * At most one event: the most recent unseen celebration that's still fresh. `seen` is the user's
 * server-side seen keys (LeadMomentSeen, lib/lead-seen.ts), so it holds across devices.
 */
export function pickHomeEvent(events: (LeadChangeEvent | null)[], seen: ReadonlySet<string>, now: Date): LeadChangeEvent | null {
  return (
    events
      .filter((e): e is LeadChangeEvent => !!e && isCelebration(e.kind) && isFresh(e, now) && !seen.has(e.id))
      .sort((a, b) => b.settledAt.getTime() - a.settledAt.getTime() || (a.id < b.id ? -1 : 1))[0] ?? null
  );
}

// ---------- Copy (team/research/share-card-copy.md "Rivalry flipped"; DIRECTION §3.12) ----------

const EN = "–";
/** "7–6" (pushes are reported separately, never in the headline record). */
export const scoreText = (a: number, b: number) => `${a}${EN}${b}`;
const NUM_WORD: Record<number, string> = { 3: "Three", 5: "Five", 10: "Ten" };
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export type LeadChangeCopy = { headline: string; subline: string };

/** One-time moment copy for the viewer. Records read viewer first. */
export function leadMomentCopy(e: LeadChangeEvent): LeadChangeCopy {
  const name = e.friendName;
  const after = scoreText(e.recordAfter.w, e.recordAfter.l);
  const before = scoreText(e.recordBefore.w, e.recordBefore.l);
  const first = e.recordBefore.w + e.recordBefore.l === 0;
  const on = e.betTitle ? clip(e.betTitle, 48) : null;
  switch (e.kind) {
    case "took_lead":
      return first
        ? { headline: `You're up on ${name}, ${after}`, subline: on ? `First result in the series. Settled on ${on}.` : "First result in the series." }
        : { headline: `You took the lead over ${name}`, subline: on ? `Was ${before}. The series flipped on ${on}.` : `Was ${before}. The series flipped.` };
    case "tied":
      return { headline: `You're level with ${name}, ${after}`, subline: on ? `Was ${before}. Settled on ${on}.` : `Was ${before}.` };
    case "streak_milestone":
      return { headline: `${NUM_WORD[e.milestone ?? 3] ?? e.milestone} straight vs ${name}`, subline: `You lead ${after}. That's a series.` };
    case "lost_lead":
      return { headline: quietLine(e)!, subline: "" };
    case "caught":
      return { headline: quietLine(e)!, subline: "" };
  }
}

/** The losing side's quiet line on the rivalry page, leader's score first. null for celebrations. */
export function quietLine(e: LeadChangeEvent): string | null {
  const r = e.recordAfter;
  if (e.kind === "lost_lead") return r.w + r.l === 1 ? `${e.friendName} is up ${scoreText(r.l, r.w)}` : `${e.friendName} took the lead, ${scoreText(r.l, r.w)}`;
  if (e.kind === "caught") return `${e.friendName} drew level, ${scoreText(r.l, r.w)}`;
  return null;
}
