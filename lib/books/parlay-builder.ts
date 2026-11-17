import { americanToDecimal } from "../odds/american";
import { decimalToAmerican, type BoardEvent, type BoardPick } from "./odds";

/**
 * Building a parlay worth placing. A parlay only makes sense when each leg is at a price that beats
 * its true chance, so this starts from the books' own fair chance for every line (their consensus
 * with the margin out) and looks, book by book, for legs that book is paying over the odds on. The
 * legs come from different games, so their chances multiply: that product is the honest chance the
 * parlay hits, and it is shown next to what the book pays.
 *
 * Pure arithmetic on prices already in hand. It finds value that exists; it does not predict games.
 */
export type Style = "safer" | "balanced" | "longshot";
/** The band of single-leg chances each style draws from. */
const BANDS: Record<Style, [number, number]> = { safer: [0.58, 0.9], balanced: [0.38, 0.66], longshot: [0.12, 0.42] };

export type BuiltLeg = { event: BoardEvent; pick: BoardPick; /** This book's price for the leg. */ price: number; /** Return per 1 staked above fair at that price. */ edge: number };
export type BuiltParlay = {
  book: string;
  title: string;
  legs: BuiltLeg[];
  /** What the book pays for all legs together. */
  decimal: number;
  price: number;
  /** The chance every leg hits, from the books' fair chances. */
  chance: number;
  /** Return per 1 staked above fair: 0.06 means the parlay pays about 6% more than its true chance warrants. */
  edge: number;
};

export type BuildOptions = { legs?: number; style?: Style; take?: number; minBooks?: number };

const name = (p: BoardPick) => (p.group === "Winner" && p.label !== "Draw" ? `${p.label} to win` : p.label);
export const legName = name;

/**
 * Up to `take` parlays, best value first. Each uses one book for every leg (a parlay is placed at
 * one book), one leg per game, and only legs priced by `minBooks` or more (three where the board has them).
 * Games already under way are left out: prices for those go stale in seconds.
 */
export function buildParlays(board: BoardEvent[], opts: BuildOptions = {}): BuiltParlay[] {
  const n = Math.min(4, Math.max(2, Math.round(opts.legs ?? 3)));
  const [lo, hi] = BANDS[opts.style ?? "balanced"];
  const events = board.filter((e) => !e.live);
  // Three books make "fair" a real consensus. A board with fewer (the free exchange board, or only
  // the couple of apps someone has) still gets a parlay, from what it has: the legs are then about
  // fair rather than better than fair, and the parlay's edge says so.
  const depth = Math.max(0, ...events.flatMap((e) => e.picks.map((p) => p.prices.length)));
  const minBooks = opts.minBooks ?? Math.max(1, Math.min(3, depth));
  const floor = minBooks < 3 ? -0.06 : -0.02;
  const books = new Map<string, string>();
  for (const e of events) for (const p of e.picks) for (const pr of p.prices) books.set(pr.book, pr.title);

  const built: BuiltParlay[] = [];
  for (const [book, title] of books) {
    // This book's best leg in each game.
    const best: BuiltLeg[] = [];
    for (const event of events) {
      let top: BuiltLeg | null = null;
      for (const pick of event.picks) {
        if (pick.fair == null || pick.fair < lo || pick.fair > hi || pick.prices.length < minBooks) continue;
        const at = pick.prices.find((x) => x.book === book);
        if (!at) continue;
        const edge = americanToDecimal(at.price) * pick.fair - 1;
        // A leg well under fair drags the parlay down; a gap over 20% is a stale or mistaken price.
        // Favourites are rarely priced above fair anywhere, so a leg may sit up to 2% under.
        if (edge < floor || edge > 0.2) continue;
        if (!top || edge > top.edge) top = { event, pick, price: at.price, edge };
      }
      if (top) best.push(top);
    }
    if (best.length < n) continue;
    const legs = best.sort((a, b) => b.edge - a.edge).slice(0, n);
    const decimal = legs.reduce((a, l) => a * americanToDecimal(l.price), 1);
    const chance = legs.reduce((a, l) => a * (l.pick.fair as number), 1);
    // Without a consensus of books there is nothing to be "over fair" against: the fair chance is
    // this same book's number, so a small positive gap is rounding, and is not claimed as value.
    const edge = decimal * chance - 1;
    built.push({ book, title, legs, decimal, price: decimalToAmerican(decimal), chance, edge: minBooks < 3 ? Math.min(edge, 0) : edge });
  }
  // The same legs at two books: keep the one that pays more.
  const seen = new Set<string>();
  return built
    .sort((a, b) => b.edge - a.edge || b.decimal - a.decimal)
    .filter((p) => {
      const key = p.legs.map((l) => l.pick.id).sort().join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, opts.take ?? 3);
}

/** What someone asked for, read from their words: "safe 2 leg NBA parlay", "give me a longshot". */
export function parlayAsk(said: string): { legs: number; style: Style } | null {
  const t = said.toLowerCase();
  if (!/\bparlay|\bparlays|\bleg(?:s|ger)?\b|\bsame game\b/.test(t)) return null;
  const words: Record<string, number> = { two: 2, three: 3, four: 4, five: 4, six: 4 };
  const m = /\b(\d|two|three|four|five|six)[\s-]*(?:leg|team|pick)/.exec(t);
  const legs = m ? (words[m[1]] ?? Number(m[1])) : 3;
  const style: Style = /\b(safe|safer|safest|likely|low risk|conservative|chalk|favorites?)\b/.test(t) ? "safer" : /\b(long ?shot|big payout|risky|lottery|underdogs?|plus money|high risk)\b/.test(t) ? "longshot" : "balanced";
  return { legs: Math.min(4, Math.max(2, legs)), style };
}
