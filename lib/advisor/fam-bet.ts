import type { SlipLeg } from "@/lib/books/slips";

/**
 * What a Fam pick is, exactly enough to grade it: a player line (graded from the box score) or a
 * game line (graded like a slip leg, from the final score). Pure and safe for the browser: the
 * pick's key is the same wherever Fam shows it, so the same pick shown twice is one pick.
 */
export type PropBet = { league: string; /** The game's Eastern day, "20261117". */ day: string; name: string; stat: string; /** Over this: "20+" is 19.5. */ line: number; under: boolean };
export type FamBet = { prop: PropBet } | { game: SlipLeg };

export const etDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)).replace(/-/g, "");

/** "p|nba|20261117|jalen brunson|points|24.5|o", "g|basketball_nba|<pick id>|-3.5". */
export function famKey(bet: FamBet): string {
  if ("prop" in bet) {
    const p = bet.prop;
    return `p|${p.league}|${p.day}|${p.name.trim().toLowerCase().replace(/\s+/g, " ")}|${p.stat}|${p.line}|${p.under ? "u" : "o"}`.slice(0, 200);
  }
  const g = bet.game;
  return `g|${g.sport}|${g.pickId}|${g.point ?? ""}`.slice(0, 200);
}

/** A player line as a slip leg, so a slip with props on it can be logged and settled like any other. */
export function propSlipLeg(p: PropBet, o: { title: string; game: string; start: string | null; price: number }): SlipLeg {
  return { sport: `props_${p.league}`, eventId: "", pickId: famKey({ prop: p }), market: "prop", side: p.under ? "under" : "over", point: p.line, label: o.title, home: "", away: "", start: o.start ?? "", price: o.price, prop: { ...p, game: o.game } };
}

/** Back per dollar on one leg at an American price: +0.91 for a win at -110, -1 for a loss. */
export const backAt = (price: number, won: boolean) => (won ? (price > 0 ? price / 100 : 100 / -price) : -1);

/** An American price people can type: "+150", "-110", "150", "−120". Null when it is not one. */
export function readPrice(said: string): number | null {
  const n = Number(said.trim().replace(/−/g, "-").replace(/^\+/, ""));
  return Number.isInteger(n) && Math.abs(n) >= 100 && Math.abs(n) <= 100_000 ? n : null;
}
