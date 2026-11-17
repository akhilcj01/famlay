import "server-only";
import type { PrismaClient } from "@prisma/client";
import { applyBookLine, applyGameState, settleFromScore, settleFromWinner } from "../bets";
import { bookGame, bookStartsAt, gameWithBooks, kalshiNow, kalshiResultFor } from "../books/feed";
import { sameSide } from "../books/kalshi";
import { booksNow } from "../books/sports";
import { fetchGame } from "./feed";
import { bookKeyOf, decodeRef, kalshiKeyOf, preOf, readingOf, scoreLine } from "./game";

/** When each sportsbook-only bet's event was last listed, to tell "finished" from "not answered". */
const lastSeen = new Map<string, number>();

/** The two sides of a bet's winner line, in order (a draw left out), or null. */
async function mainSides(db: PrismaClient, betId: string): Promise<[string, string] | null> {
  const m = await db.market.findFirst({ where: { betId, status: "ACTIVE", line: null, kind: { in: ["moneyline", "winner"] } }, orderBy: { sort: "asc" }, select: { outcomes: { orderBy: { sort: "asc" }, select: { label: true } } } });
  const real = (m?.outcomes ?? []).map((o) => o.label).filter((label) => !/^(draw|tie)$/i.test(label.trim()));
  return real.length === 2 ? [real[0], real[1]] : null;
}

export type GameSync = { changed: boolean; state: "none" | "pre" | "in" | "post" };

/**
 * Bring one bet up to date with the real game it follows: read the game, and if it has started and
 * anything changed since the last look, move the open lines (lib/bets.ts applyGameState).
 * Never throws: a feed that is down leaves the bet as it is.
 */
export async function syncBetGame(db: PrismaClient, betId: string): Promise<GameSync> {
  try {
    const bet = await db.bet.findUnique({ where: { id: betId }, select: { status: true, gameRef: true } });
    const ref = decodeRef(bet?.gameRef);
    if (!bet || !ref || bet.status !== "OPEN") return { changed: false, state: "none" };
    if (kalshiKeyOf(ref.league)) {
      // Known from the exchange alone: the line follows its prices, and its result settles the bet.
      const now = await kalshiNow(ref.league, ref.id);
      if (!now) return { changed: false, state: "pre" };
      if ("over" in now) {
        const sides = await mainSides(db, betId);
        const w = now.over.draw ? "draw" : !sides || !now.over.winner ? null : sameSide(now.over.winner, sides[0]) ? "first" : sameSide(now.over.winner, sides[1]) ? "other" : null;
        const settled = w ? await settleFromWinner(db, { betId, winner: w }).catch(() => false) : false;
        return { changed: settled, state: "post" };
      }
      const line = booksNow(now.game, ref.first, "Kalshi");
      if (!line) return { changed: false, state: now.game.state };
      const r = await applyBookLine(db, { betId, first: line.first, draw: line.draw, other: line.other, text: line.text });
      // Before it starts the price still moves, just not fast enough to check every few seconds.
      return { changed: r.changed, state: now.game.state === "in" ? "in" : "pre" };
    }
    if (bookKeyOf(ref.league)) {
      // Not started yet, by the free schedule: nothing to follow, and no reason to buy odds.
      const starts = await bookStartsAt(ref.league, ref.id);
      if (starts != null && starts > Date.now()) return { changed: false, state: "pre" };
      // No score feed: the line follows the books. Once the provider drops the event it is over.
      const hit = await bookGame(ref.league, ref.id);
      if (!hit) {
        // Gone from the books: if the exchange has published who won, that settles it.
        const sides = await mainSides(db, betId);
        const made = (await db.bet.findUnique({ where: { id: betId }, select: { createdAt: true } }))?.createdAt;
        const w = sides && made ? await kalshiResultFor(ref.league, sides[0], sides[1], made).catch(() => null) : null;
        if (w && (await settleFromWinner(db, { betId, winner: w }).catch(() => false))) return { changed: true, state: "post" };
      }
      if (!hit) return { changed: false, state: Date.now() - (lastSeen.get(betId) ?? 0) < 6 * 3_600_000 ? "post" : "pre" };
      lastSeen.set(betId, Date.now());
      const now = booksNow(hit.game, ref.first);
      if (hit.game.state !== "in" || !now) return { changed: false, state: "pre" };
      const r = await applyBookLine(db, { betId, first: now.first, draw: now.draw, other: now.other, text: now.text });
      return { changed: r.changed, state: "in" };
    }
    const read = await fetchGame(ref.league, ref.id);
    // The feed did not answer: say "not yet" so the open page asks again in a minute instead of giving up.
    if (!read) return { changed: false, state: "pre" };
    if (read.state === "pre") return { changed: false, state: "pre" };
    // During the game the books' live prices, when there are any, are the win chance the lines follow.
    const { game } = await gameWithBooks(read);
    const r = await applyGameState(db, { betId, game: readingOf(game, ref.first), pre: preOf(game, ref.first), text: scoreLine(game) });
    // The game is complete: settle from the final score when it decides every open line.
    const reading = readingOf(game, ref.first);
    const settled = game.final ? await settleFromScore(db, { betId, bySide: reading.bySide }).catch(() => false) : false;
    return { changed: r.changed || settled, state: game.state };
  } catch (e) {
    console.warn("[game-sync] failed:", e instanceof Error ? e.message : e);
    return { changed: false, state: "none" };
  }
}
