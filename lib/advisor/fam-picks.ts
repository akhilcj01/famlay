import "server-only";
import type { PrismaClient } from "@prisma/client";
import { MAX_SLIPS, legStates, type SlipLeg } from "@/lib/books/slips";
import { boxResult } from "@/lib/sports/box-grade";
import type { ReasonedLeg } from "./build-parlay";
import { backAt, famKey, propSlipLeg, type FamBet } from "./fam-bet";

/**
 * Each user's own record with Fam. Fam's record (PropCall, Prediction) grades every line it showed
 * anyone; this one follows one user: every Fam pick shown to them, which of those they said they
 * placed and at what price, and how both did. Graded by the same rules: box scores for player lines,
 * the slip's final-score settlement for game lines.
 */
export type FamSource = "parlay" | "chat" | "edge";

const parseBet = (raw: string): FamBet | null => {
  try {
    const b = JSON.parse(raw) as FamBet;
    return b && typeof b === "object" && ("prop" in b || "game" in b) ? b : null;
  } catch {
    return null;
  }
};

/** Write down the Fam picks a user was just shown. The first showing is kept. Never throws. */
export async function recordShown(db: PrismaClient, userId: string, legs: ReasonedLeg[] | undefined, source: FamSource): Promise<number> {
  try {
    const rows = (legs ?? []).flatMap((l) => {
      if (!l.bet) return [];
      const start = l.start && Number.isFinite(Date.parse(l.start)) ? new Date(l.start) : null;
      return [{ userId, key: famKey(l.bet), kind: "prop" in l.bet ? "prop" : "game", source, title: l.title.slice(0, 120), game: l.game.slice(0, 120), bet: JSON.stringify(l.bet), start, chance: Number.isFinite(l.chance) ? l.chance : null, price: l.price != null && Number.isInteger(l.price) ? l.price : null }];
    });
    if (!rows.length) return 0;
    const have = new Set((await db.famPick.findMany({ where: { userId, key: { in: rows.map((r) => r.key) } }, select: { key: true } })).map((r) => r.key));
    const fresh = [...new Map(rows.filter((r) => !have.has(r.key)).map((r) => [r.key, r])).values()];
    let n = 0;
    for (const r of fresh) n += await db.famPick.create({ data: r }).then(() => 1, () => 0);
    return n;
  } catch (e) {
    console.warn("[fam-picks] could not write picks down:", e instanceof Error ? e.message : e);
    return 0;
  }
}

export type Placed = { book: string; stake: number; legs: { key: string; price: number }[] };

/**
 * The user says they placed some of the Fam picks they were shown, as one slip: it is logged like any
 * slip (followed, valued, settled) and each leg is marked as theirs at the price they got.
 */
export async function placeFamPicks(db: PrismaClient, userId: string, a: Placed, now = Date.now()): Promise<{ ok: true; slipId: string } | { ok: false; error: string }> {
  const book = a.book.trim().slice(0, 40);
  if (!(a.stake >= 1 && a.stake <= 100_000)) return { ok: false, error: "Enter what you staked, in dollars." };
  if (!book) return { ok: false, error: "Say which book you placed it at." };
  if (a.legs.length < 1 || a.legs.length > 8) return { ok: false, error: "Pick the legs you placed." };
  if (a.legs.some((l) => !Number.isInteger(l.price) || Math.abs(l.price) < 100)) return { ok: false, error: "Each price should look like -110 or +150." };
  if ((await db.slip.count({ where: { userId, status: "OPEN" } })) >= MAX_SLIPS) return { ok: false, error: `You can track ${MAX_SLIPS} open slips. Remove one first.` };
  const keys = [...new Set(a.legs.map((l) => l.key))];
  const picks = await db.famPick.findMany({ where: { userId, key: { in: keys } } });
  if (picks.length !== keys.length) return { ok: false, error: "Those picks are not ones Fam showed you. Ask again." };
  if (picks.some((p) => p.slipId)) return { ok: false, error: "One of those is already on a slip you logged." };
  const priceOf = new Map(a.legs.map((l) => [l.key, l.price]));
  const legs: SlipLeg[] = [];
  for (const k of keys) {
    const p = picks.find((x) => x.key === k)!;
    const bet = parseBet(p.bet);
    const price = priceOf.get(k)!;
    if (!bet) return { ok: false, error: "Could not read one of those picks. Ask again." };
    legs.push("prop" in bet ? { ...propSlipLeg(bet.prop, { title: p.title, game: p.game, start: p.start?.toISOString() ?? null, price }), fam: k } : { ...bet.game, price, fam: k });
  }
  const at = new Date(now);
  const slip = await db.slip.create({ data: { userId, book, stake: Math.round(a.stake * 100) / 100, legs: JSON.stringify(legs) } });
  await db.famPick.updateMany({ where: { userId, key: { in: keys }, slipId: null }, data: { slipId: slip.id, placedBook: book, placedAt: at } });
  for (const k of keys) await db.famPick.updateMany({ where: { userId, key: k }, data: { placedPrice: priceOf.get(k)! } });
  return { ok: true, slipId: slip.id };
}

/**
 * Grade every user's open Fam picks whose games are over: player lines from the box scores, game
 * lines the way a slip leg is settled. A leg on a settled slip takes the slip's reading. Never throws.
 */
export async function gradeFamPicks(db: PrismaClient, now = Date.now(), budgetMs = 20_000): Promise<{ graded: number; voided: number }> {
  const until = Date.now() + budgetMs;
  const out = { graded: 0, voided: 0 };
  try {
    // A game is decided a few hours after it starts; nothing before that is looked at.
    const open = await db.famPick.findMany({ where: { status: "OPEN", start: { lt: new Date(now - 3 * 3_600_000) } }, orderBy: { start: "asc" }, take: 500 });
    for (const p of open) {
      if (Date.now() > until) break;
      const bet = parseBet(p.bet);
      let state: "won" | "lost" | "push" | "open" = "open";
      let actual: number | null = null;
      if (!bet) state = "push";
      else if ("prop" in bet) ({ state, actual } = await boxResult(db, bet.prop, now).catch(() => ({ state: "open" as const, actual: null })));
      else {
        const [s] = await legStates([bet.game], p.createdAt, now, db).catch(() => [{ state: "open" as const, chance: null }]);
        state = s.state;
        // A game line still not decided a week on is never going to be: void, as a book would.
        if (state === "open" && p.start && now - p.start.getTime() > 7 * 86_400_000) state = "push";
      }
      if (state === "open") continue;
      await db.famPick.update({ where: { id: p.id }, data: { status: state === "won" ? "WON" : state === "lost" ? "LOST" : "VOID", actual, settledAt: new Date(now) } });
      if (state === "push") out.voided++;
      else out.graded++;
    }
  } catch (e) {
    console.warn("[fam-picks] grading failed:", e instanceof Error ? e.message : e);
  }
  return out;
}

export type PickRow = { title: string; game: string; status: string; price: number | null; placedPrice: number | null; slipId: string | null; start: Date | null; actual: number | null; source: string };
export type Tally = { graded: number; won: number; void: number; open: number; /** Back per dollar per pick at the price used, null when none is priced. */ perPick: number | null; /** Units won or lost, one unit a pick. */ units: number | null };

/** Hit rate and return for a set of picks, each at its own price. Pure. */
export function tally(rows: { status: string; price: number | null }[]): Tally {
  const graded = rows.filter((r) => r.status === "WON" || r.status === "LOST");
  const priced = graded.filter((r) => r.price != null && Math.abs(r.price) >= 100);
  const back = priced.map((r) => backAt(r.price as number, r.status === "WON"));
  const units = back.length ? back.reduce((a, b) => a + b, 0) : null;
  return { graded: graded.length, won: graded.filter((r) => r.status === "WON").length, void: rows.filter((r) => r.status === "VOID").length, open: rows.filter((r) => r.status === "OPEN").length, perPick: units != null ? units / back.length : null, units };
}

export type UserRecord = {
  /** The picks they placed, each at the price they got. */
  took: Tally;
  /** The picks they were shown and passed on, at the price Fam showed (once the game has started). */
  skipped: Tally;
  /** Every pick shown to them, placed or not, at the price Fam showed: Fam's record for this user. */
  shown: Tally;
  /** Their slips with Fam legs on them, settled: what went in and what came back. */
  money: { slips: number; staked: number; back: number; open: number };
  recent: PickRow[];
};

/** Split shown picks into taken and skipped and tally each. Pure. `now` decides which unplaced picks are past placing. */
export function userRecordOf(rows: PickRow[], slips: { status: string; stake: number; value: number | null }[], now = Date.now()): UserRecord {
  const took = rows.filter((r) => r.slipId);
  const skipped = rows.filter((r) => !r.slipId && (r.status !== "OPEN" || (r.start != null && r.start.getTime() <= now)));
  const settled = slips.filter((s) => s.status !== "OPEN");
  return {
    took: tally(took.map((r) => ({ status: r.status, price: r.placedPrice ?? r.price }))),
    skipped: tally(skipped.map((r) => ({ status: r.status, price: r.price }))),
    shown: tally(rows.map((r) => ({ status: r.status, price: r.price }))),
    money: {
      slips: settled.length,
      staked: settled.reduce((a, s) => a + s.stake, 0),
      back: settled.reduce((a, s) => a + (s.status === "WON" ? (s.value ?? 0) : s.status === "VOID" ? s.stake : 0), 0),
      open: slips.length - settled.length,
    },
    // The ones they placed first (that is the question), then the latest graded ones they passed on.
    recent: [...took.slice(0, 12), ...rows.filter((r) => !r.slipId && r.status !== "OPEN").slice(0, 6)],
  };
}

/** The signed-in user's record with Fam, for the record page. */
export async function userFamRecord(db: PrismaClient, userId: string, now = Date.now()): Promise<UserRecord> {
  const rows = await db.famPick.findMany({ where: { userId }, orderBy: [{ start: "desc" }, { createdAt: "desc" }], take: 2000, select: { title: true, game: true, status: true, price: true, placedPrice: true, slipId: true, start: true, actual: true, source: true } });
  const slipIds = [...new Set(rows.flatMap((r) => (r.slipId ? [r.slipId] : [])))];
  const slips = slipIds.length ? await db.slip.findMany({ where: { userId, id: { in: slipIds } }, select: { status: true, stake: true, value: true } }) : [];
  return userRecordOf(rows, slips, now);
}
