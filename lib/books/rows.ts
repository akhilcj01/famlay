import "server-only";
import type { BookPriceRow } from "@/components/market/BookPrices";
import { fetchGame } from "../sports/feed";
import { bookKeyOf, decodeRef, kalshiKeyOf, type Game } from "../sports/game";
import { localize, pricesFor, type BookEvent } from "./odds";
import { bookEventFor, bookGame, bookOddsAt, booksOn, kalshiBookEvent, kalshiNow, pricesOn, sportKeyOf } from "./feed";


/** The price rows for one event, from the first side's view: each side to win, then the total and the spread. */
export function rowsFor(game: Game, e: BookEvent, first: "home" | "away"): BookPriceRow[] {
  const a = first;
  const b = first === "home" ? "away" : "home";
  const name = (s: "home" | "away") => game[s].short;
  const draw = pricesFor(e, { market: "h2h", side: "draw" });
  const spread = (s: "home" | "away") => {
    const prices = pricesFor(e, { market: "spreads", side: s });
    return { label: `${name(s)} spread`, prices };
  };
  return [
    { label: `${name(a)} to win`, prices: pricesFor(e, { market: "h2h", side: a }) },
    ...(draw.length ? [{ label: "Draw", prices: draw }] : []),
    { label: `${name(b)} to win`, prices: pricesFor(e, { market: "h2h", side: b }) },
    { label: "Over", prices: pricesFor(e, { market: "totals", side: "over" }) },
    { label: "Under", prices: pricesFor(e, { market: "totals", side: "under" }) },
    spread(a),
    spread(b),
  ].filter((r) => r.prices.length > 0);
}

/** Sportsbook prices for the game a bet follows, or null (no key, game not found, finished, no books). */
export async function bookPriceRows(gameRef: string, state?: string | null): Promise<{ rows: BookPriceRow[]; asOf: string } | null> {
  const ref = decodeRef(gameRef);
  if (!ref || !pricesOn()) return null;
  if (!kalshiKeyOf(ref.league) && !sportKeyOf(ref.league)) return null;
  if (bookKeyOf(ref.league) && !booksOn()) return null;
  try {
    let game: Game | null;
    let event: BookEvent | null;
    if (kalshiKeyOf(ref.league)) {
      const now = await kalshiNow(ref.league, ref.id);
      game = now && "game" in now ? now.game : null;
      event = now && "game" in now ? kalshiBookEvent(now.game, now.event) : null;
    } else if (bookKeyOf(ref.league)) {
      const hit = await bookGame(ref.league, ref.id);
      game = hit?.game ?? null;
      event = hit?.event ?? null;
    } else {
      game = await fetchGame(ref.league, ref.id);
      event = game && game.state !== "post" ? await bookEventFor(game) : null;
    }
    if (!game || !event) return null;
    const rows = rowsFor(game, localize([event], state)[0], ref.first);
    if (!rows.length) return null;
    const asOf = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format((await bookOddsAt(ref.league)) ?? new Date());
    return { rows, asOf };
  } catch {
    return null;
  }
}
