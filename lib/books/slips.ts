import "server-only";
import type { PrismaClient } from "@prisma/client";
import { americanToDecimal } from "../odds/american";
import { boxResult } from "../sports/box-grade";
import { slate } from "../sports/feed";
import { eventsAtNoCost, kalshiResultFor } from "./feed";
import { SPORT_KEYS, boardOf, matchEvent, type MarketKey } from "./odds";

/**
 * Slips: a bet the user says they placed at a sportsbook, logged so the app can tell them what it is
 * worth while the games are played. The app never sees or touches the real bet.
 *
 * Worth = stake x what the slip pays x the chance the legs still to come all hit. That is what a
 * fair cash-out would be; a book's cash-out offer is nearly always lower. When it is not, or when
 * the slip has grown to a multiple of the stake, the user gets a note. Nothing here buys odds: it
 * reads prices already in hand, the free exchange, and final scores.
 */
export const MAX_SLIPS = 20;
export type SlipLeg = {
  sport: string;
  eventId: string;
  pickId: string;
  /** "prop" for a player line, graded from the box score (`prop` says which). */
  market: MarketKey | "prop";
  side: "home" | "away" | "draw" | "over" | "under";
  point: number | null;
  label: string;
  home: string;
  away: string;
  start: string;
  price: number;
  prop?: { league: string; day: string; name: string; stat: string; line: number; under: boolean; game: string };
  /** The Fam pick this leg came from (lib/advisor/fam-bet.ts famKey), when it came from Fam. */
  fam?: string;
};
export type LegState = { state: "open"; chance: number | null } | { state: "won" | "lost" | "push" };

/** What the slip is worth now, what it pays if everything left hits, and whether it is over. Pure. */
export function slipWorth(stake: number, legs: { price: number }[], states: LegState[]): { status: "OPEN" | "WON" | "LOST" | "VOID"; pays: number; value: number | null; left: number } {
  const live = legs.map((l, k) => ({ l, s: states[k] })).filter((x) => x.s.state !== "push");
  if (!live.length) return { status: "VOID", pays: stake, value: stake, left: 0 };
  const pays = stake * live.reduce((a, x) => a * americanToDecimal(x.l.price), 1);
  if (live.some((x) => x.s.state === "lost")) return { status: "LOST", pays, value: 0, left: 0 };
  const open = live.filter((x) => x.s.state === "open");
  if (!open.length) return { status: "WON", pays, value: pays, left: 0 };
  // One leg with no current price: the slip cannot be valued, only followed.
  if (open.some((x) => x.s.state === "open" && x.s.chance == null)) return { status: "OPEN", pays, value: null, left: open.length };
  const chance = open.reduce((a, x) => a * ((x.s as { chance: number }).chance), 1);
  return { status: "OPEN", pays, value: pays * chance, left: open.length };
}

/** How a finished game decided a leg. `home` and `away` are the final scores. Pure. */
export function legFromScore(leg: Pick<SlipLeg, "market" | "side" | "point">, home: number, away: number): "won" | "lost" | "push" {
  if (leg.market === "h2h") {
    const result = home > away ? "home" : away > home ? "away" : "draw";
    // A two-way line on a game that ended level is a push, not a loss.
    return leg.side === result ? "won" : result === "draw" && leg.side !== "draw" ? "push" : "lost";
  }
  if (leg.point == null) return "push";
  if (leg.market === "totals") {
    const sum = home + away;
    return sum === leg.point ? "push" : sum > leg.point === (leg.side === "over") ? "won" : "lost";
  }
  const margin = (leg.side === "home" ? home - away : away - home) + leg.point;
  return margin === 0 ? "push" : margin > 0 ? "won" : "lost";
}

/** The multiples of the stake worth a note, smallest first. */
const MILESTONES = [1.5, 3, 6, 12];
/** The biggest milestone a slip worth `value` on `stake` has reached, or 0. Pure. */
export const milestone = (stake: number, value: number): number => MILESTONES.filter((m) => value >= stake * m).pop() ?? 0;

const money = (n: number) => `$${n >= 100 ? Math.round(n).toLocaleString("en-US") : n.toFixed(2)}`;
export const slipMoney = money;

const LEAGUE_OF = Object.fromEntries(Object.entries(SPORT_KEYS).map(([league, key]) => [key, league]));
const parseLegs = (raw: string): SlipLeg[] => {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as SlipLeg[]) : [];
  } catch {
    return [];
  }
};
export const slipLegs = parseLegs;

export type NewSlip = { sport: string; pickIds: string[]; book: string; stake: number };

/** Log a slip from picks on the board, at one book's prices as they stand. */
export async function createSlip(db: PrismaClient, userId: string, a: NewSlip): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!(a.stake >= 1 && a.stake <= 100_000) || !/^[a-z0-9_]{3,60}$/.test(a.sport) || a.pickIds.length < 1 || a.pickIds.length > 8) return { ok: false, error: "Enter what you staked, in dollars." };
  if ((await db.slip.count({ where: { userId, status: "OPEN" } })) >= MAX_SLIPS) return { ok: false, error: `You can track ${MAX_SLIPS} open slips. Remove one first.` };
  const board = boardOf(await eventsAtNoCost(a.sport));
  const legs: SlipLeg[] = [];
  for (const id of a.pickIds) {
    const event = board.find((e) => e.picks.some((p) => p.id === id));
    const pick = event?.picks.find((p) => p.id === id);
    const at = pick?.prices.find((x) => x.book === a.book);
    const m = /^[^:]+:(h2h|spreads|totals):(home|away|draw|over|under)$/.exec(id);
    if (!event || !pick || !at || !m) return { ok: false, error: "Those prices have changed. Pick the legs again." };
    legs.push({ sport: a.sport, eventId: event.id, pickId: id, market: m[1] as MarketKey, side: m[2] as SlipLeg["side"], point: pick.point, label: pick.group === "Winner" && pick.label !== "Draw" ? `${pick.label} to win` : pick.label, home: event.home, away: event.away, start: event.start, price: at.price });
  }
  const title = board.flatMap((e) => e.picks.flatMap((p) => p.prices)).find((x) => x.book === a.book)?.title ?? a.book;
  await db.slip.create({ data: { userId, book: title.slice(0, 40), stake: Math.round(a.stake * 100) / 100, legs: JSON.stringify(legs) } });
  return { ok: true };
}

/** Where each leg stands: still to come (with its current fair chance), or decided. A player line is decided by the stored box score. */
export async function legStates(legs: SlipLeg[], madeAt: Date, now = Date.now(), db?: PrismaClient): Promise<LegState[]> {
  const boards = new Map<string, ReturnType<typeof boardOf>>();
  const out: LegState[] = [];
  for (const leg of legs) {
    if (leg.market === "prop" || leg.prop) {
      const r = leg.prop && db ? await boxResult(db, leg.prop, now).catch(() => null) : null;
      out.push(r && r.state !== "open" ? { state: r.state } : { state: "open", chance: null });
      continue;
    }
    if (!boards.has(leg.sport)) boards.set(leg.sport, boardOf(await eventsAtNoCost(leg.sport, now), now));
    const pick = boards.get(leg.sport)!.flatMap((e) => e.picks).find((p) => p.id === leg.pickId);
    if (pick && (leg.point == null || pick.point === leg.point)) {
      out.push({ state: "open", chance: pick.fair });
      continue;
    }
    // Not on the board (or its number moved). If the game has not started, that is all there is to say.
    if (Date.parse(leg.start) > now) {
      out.push({ state: "open", chance: null });
      continue;
    }
    // Played: the final score decides it where there is a scores feed, the exchange's result where not.
    const league = LEAGUE_OF[leg.sport];
    const game = league ? (await slate(league, now)).find((g) => g.final && matchEvent(g, [{ id: leg.eventId, start: leg.start, home: leg.home, away: leg.away, books: [] }])) : null;
    if (game) {
      out.push({ state: legFromScore(leg, game.home.score, game.away.score) });
      continue;
    }
    if (leg.market === "h2h" && leg.side !== "draw") {
      const mine = leg.side === "home" ? leg.home : leg.away;
      const theirs = leg.side === "home" ? leg.away : leg.home;
      const r = await kalshiResultFor(`books/${leg.sport}`, mine, theirs, madeAt, now).catch(() => null);
      if (r) {
        out.push({ state: r === "first" ? "won" : r === "draw" ? "push" : "lost" });
        continue;
      }
    }
    out.push({ state: "open", chance: null });
  }
  return out;
}

/**
 * Bring every open slip up to date and leave notes: the slip won or lost, or it has grown to a
 * multiple of the stake with legs still to come. Returns how many notes were left. Never throws.
 */
export async function checkSlips(db: PrismaClient, at = new Date()): Promise<number> {
  let notes = 0;
  try {
    const open = await db.slip.findMany({ where: { status: "OPEN" }, orderBy: { createdAt: "asc" }, take: 200 });
    for (const s of open) {
      const legs = parseLegs(s.legs);
      if (!legs.length) continue;
      const w = slipWorth(s.stake, legs, await legStates(legs, s.createdAt, at.getTime(), db));
      const reached = w.status === "OPEN" && w.value != null ? milestone(s.stake, w.value) : 0;
      const note =
        w.status === "WON" ? { key: "won", title: "Your slip hit", body: `Your ${legs.length}-leg slip at ${s.book} won. It pays ${money(w.pays)} on ${money(s.stake)}.` }
        : w.status === "LOST" ? { key: "lost", title: "Your slip lost", body: `A leg of your ${legs.length}-leg slip at ${s.book} lost.` }
        : reached > s.notedAt && w.value != null ? { key: `up:${reached}`, title: "Your slip is up", body: `Your ${money(s.stake)} slip at ${s.book} is worth about ${money(w.value)} with ${w.left} ${w.left === 1 ? "leg" : "legs"} to go. If ${s.book} offers more than that to cash out, that beats holding.` }
        : null;
      await db.slip.update({ where: { id: s.id }, data: { value: w.value, ...(w.status !== "OPEN" ? { status: w.status, closedAt: at } : {}), ...(reached > s.notedAt ? { notedAt: reached } : {}) } });
      if (!note) continue;
      const dedupeKey = `slip_update:${s.id}:${note.key}`;
      if (await db.notification.findUnique({ where: { dedupeKey }, select: { id: true } })) continue;
      await db.notification.create({ data: { userId: s.userId, type: "slip_update", dedupeKey, data: JSON.stringify({ title: note.title, body: note.body.slice(0, 160), link: "/lines" }) } }).catch(() => undefined);
      notes++;
    }
  } catch (e) {
    console.warn("[slips] check failed:", e instanceof Error ? e.message : e);
  }
  return notes;
}
