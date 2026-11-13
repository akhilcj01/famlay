/**
 * Rivalry share view-model (DIRECTION §3.10, §3.12, §4.15; link-preview-spec §1.5 rule 6).
 * Pure: no React, no Prisma. Feeds the public page /vs/[a]/[b], its og:image and the
 * 1:1 / 9:16 share cards, so all four surfaces print exactly the same, amount-free facts:
 * two names, the head-to-head record, a streak, the number of settled bets and a few results.
 *
 * Privacy: the input type carries no stake, net, transfer or IOU field at all, so nothing here
 * can print one. Titles of group bets are never shown (the group may be private), and a title
 * that itself names an amount ("$20 on the Knicks") is replaced, because these surfaces are
 * public and DIRECTION §0.8 bans a dollar sign on them.
 */
import { APP } from "./config";
import { isLoopbackHost } from "./app-url";
import { identityColor, monogram } from "./market-view";
import { headToHeadStreak } from "./stats";

export type ShareUser = { id: string; username: string };
/** One decided game, from A's side. */
export type ShareGame = { betId: string; result: "W" | "L" | "P"; settledAt: Date; title: string; groupId: string | null };

export type ShareSide = { id: string; name: string; initial: string; color: string; tint: string; edge: string };
export type RivalryShareView = {
  a: ShareSide;
  b: ShareSide;
  wins: number;
  losses: number;
  pushes: number;
  /** decided + pushes */
  settled: number;
  leader: "a" | "b" | null;
  headline: string;
  /** "Akhil W-3" (whoever is on a winning run of 2+), else null */
  streak: { owner: "a" | "b"; name: string; text: string } | null;
  recent: { key: string; title: string; winner: "a" | "b" | null; date: string }[];
  /** "callit.app/vs/akhil/tj", or null when the host is loopback (never print localhost) */
  link: string | null;
  path: string;
  cta: string;
  ogTitle: string;
  ogDescription: string;
  alt: string;
};

const EN = "–";
const clipName = (s: string, n = 12) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const BG2 = [0x17, 0x1a, 0x1e]; // --surface-2
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
/** color-mix(in srgb, c p%, surface-2) as a hex, for satori (no color-mix there). */
export const mixOnSurface = (c: string, p: number) =>
  `#${hex(c)
    .map((v, i) => Math.round(v * p + BG2[i] * (1 - p)))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;

/** Money-ish text in a user title: currency symbols or a number with a unit. */
const AMOUNT_RE = /[$¢£€]|\b\d+(?:\.\d+)?\s*(?:pts?|points?|meals?|cents?|bucks?|dollars?|usd|iou)\b|\biou\b/i;

/** Public host for printed links: null for localhost / 127.x (link-preview-spec: never print loopback). */
export function publicHost(base: string | null | undefined): string | null {
  if (!base) return null;
  try {
    const u = new URL(base);
    return isLoopbackHost(u.hostname) ? null : u.host.replace(/^www\./, "");
  } catch {
    return null;
  }
}

export const rivalryPath = (a: string, b: string) => `/vs/${encodeURIComponent(a)}/${encodeURIComponent(b)}`;

const side = (u: ShareUser): ShareSide => {
  const color = identityColor(u.id);
  return { id: u.id, name: u.username, initial: monogram(u.username, 1), color, tint: mixOnSurface(color, 0.16), edge: mixOnSurface(color, 0.36) };
};

const fmtDate = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

export function rivalryShareView({ a, b, games, base }: { a: ShareUser; b: ShareUser; games: ShareGame[]; base?: string | null }): RivalryShareView {
  const wins = games.filter((g) => g.result === "W").length;
  const losses = games.filter((g) => g.result === "L").length;
  const pushes = games.filter((g) => g.result === "P").length;
  const settled = games.length;
  const lead = wins - losses;
  const leader = lead > 0 ? "a" : lead < 0 ? "b" : null;
  const A = clipName(a.username);
  const B = clipName(b.username);
  const headline = !settled
    ? `${A} vs ${B}`
    : wins + losses === 0
      ? `${A} and ${B} are level`
      : lead > 0
        ? `${A} leads ${B} ${wins}${EN}${losses}`
        : lead < 0
          ? `${B} leads ${A} ${losses}${EN}${wins}`
          : `${A} and ${B} are level, ${wins}${EN}${losses}`;

  const s = headToHeadStreak(games.map((g) => ({ result: g.result, at: g.settledAt })));
  const streak =
    s && s.count >= 2
      ? s.kind === "W"
        ? { owner: "a" as const, name: A, text: `W-${s.count}` }
        : { owner: "b" as const, name: B, text: `W-${s.count}` }
      : null;

  const recent = [...games]
    .sort((x, y) => y.settledAt.getTime() - x.settledAt.getTime())
    .slice(0, 5)
    .map((g) => ({
      key: g.betId,
      title: g.groupId ? "A group bet" : AMOUNT_RE.test(g.title) ? "A side bet" : g.title.length > 80 ? `${g.title.slice(0, 79).trimEnd()}…` : g.title,
      winner: g.result === "W" ? ("a" as const) : g.result === "L" ? ("b" as const) : null,
      date: fmtDate(g.settledAt),
    }));

  const path = rivalryPath(a.username, b.username);
  const host = publicHost(base);
  const record = `${wins}${EN}${losses}`;
  const ogDescription = !settled
    ? `${A} and ${B} haven't settled a bet yet. Start your own rivalry on ${APP.name}.`
    : `${settled} settled bet${settled === 1 ? "" : "s"}, head to head. The series is ${record}${pushes ? ` with ${pushes} push${pushes === 1 ? "" : "es"}` : ""}. Run it back on ${APP.name}.`;
  return {
    a: side(a),
    b: side(b),
    wins,
    losses,
    pushes,
    settled,
    leader,
    headline,
    streak,
    recent,
    link: host ? `${host}${path}` : null,
    path,
    cta: `Run it back on ${APP.name}`,
    ogTitle: headline.slice(0, 60),
    ogDescription: ogDescription.slice(0, 110),
    alt: `${A} ${wins}, ${B} ${losses}, head to head on ${APP.name}`,
  };
}
