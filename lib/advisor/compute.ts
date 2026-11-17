import { above } from "../books/kalshi";
import { american, type BoardPick } from "../books/odds";
import { leagueOf, type Game } from "../sports/game";

/**
 * The numbers for a question, worked out by the app rather than by a language model: which posted
 * line the question is about, the books' fair chance of it, and whether the best price beats that.
 * A margin the books do not post ("by more than a field goal") is read off the posted spread with
 * the sport's usual spread of results. Returns null when the question is not about one clear thing;
 * the model then answers from the facts alone.
 */
export type Computed = { chance: number; read: "good price" | "about fair" | "poor price" | "no price"; line: string; /** The posted line this is about, when it is one: what gets written to the record. */ pick?: BoardPick };

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9.+-]+/g, " ")
    .trim();
const pct = (p: number) => `${Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
const breakEven = (price: number) => (price < 0 ? -price / (-price + 100) : 100 / (price + 100));

/** Standard normal CDF (Abramowitz and Stegun 7.1.26). */
function normalCdf(x: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-x * x) / 2);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

/** A price is good or poor only when it is a clear three points either side of fair. */
export function readOf(chance: number, price: number): "good price" | "about fair" | "poor price" {
  const d = chance - breakEven(price);
  return d >= 0.03 ? "good price" : d <= -0.03 ? "poor price" : "about fair";
}

/** Where a team is first named in the text, or -1. */
const mentions = (text: string, t: Game["home"]) => {
  const at = [t.name, t.short, t.mascot, t.location].map(plain).filter((n) => n.length >= 3).map((n) => text.search(new RegExp(`(?<![a-z0-9])${n.replace(/[.+]/g, "\\$&")}(?![a-z0-9])`))).filter((k) => k >= 0);
  return at.length ? Math.min(...at) : -1;
};

const fromPick = (p: BoardPick, what: string): Computed => {
  const best = p.prices[0];
  const chance = p.fair as number;
  const read = readOf(chance, best.price);
  return { pick: p, chance, read, line: `For the thing asked (${what}): the books' fair chance is ${pct(chance)}; the best price is ${american(best.price)} at ${best.title}, which needs ${pct(breakEven(best.price))} to break even, so it is ${read === "about fair" ? "about fair" : `a ${read}`}` };
};

export function compute(question: string, game: Game, picks: BoardPick[]): Computed | null {
  const text = plain(question);
  const home = mentions(text, game.home);
  const away = mentions(text, game.away);
  const pick = (suffix: string) => picks.find((p) => p.id.endsWith(suffix) && p.fair != null && p.prices.length > 0) ?? null;

  // ---- the total ----
  const ou = /\b(over|under)\b(?:\s+(\d{1,3}(?:\.\d)?))?/.exec(text);
  if (ou) {
    const p = pick(`:totals:${ou[1]}`);
    const n = ou[2] ? Number(ou[2]) : null;
    if (p && (n == null || n === p.point)) return fromPick(p, p.label);
    const over = n == null ? null : above(game.curves?.total, n);
    if (n == null || over == null) return null;
    const chance = Math.min(0.98, Math.max(0.02, ou[1] === "over" ? over : 1 - over));
    const odds = chance >= 0.5 ? -Math.round((chance / (1 - chance)) * 100) : Math.round(((1 - chance) / chance) * 100);
    return { chance, read: "no price", line: `For the thing asked (${ou[1] === "over" ? "Over" : "Under"} ${n}): Kalshi's ladder for this game puts it at about ${pct(chance)}, a fair price of about ${american(odds)}` };
  }

  // Neither side named, or one weighed against the other ("Celtics or Magic?"): left to the write-up.
  // With both named, the question is about the one named first ("does Medvedev beat Cobolli").
  if ((home < 0 && away < 0) || (home >= 0 && away >= 0 && /\b(or|versus|vs)\b/.test(text))) return null;
  const side: "home" | "away" = away < 0 || (home >= 0 && home < away) ? "home" : "away";
  const team = game[side];
  const spreadSide = game.spreadHome == null ? null : side === "home" ? game.spreadHome : -game.spreadHome;

  // ---- the posted spread ----
  const signed = /([+-]\d{1,2}(?:\.\d)?)(?![\d.])/.exec(text);
  if (/\b(cover|covers|spread|ats)\b/.test(text) || signed) {
    const p = pick(`:spreads:${side}`);
    const n = signed ? Number(signed[1]) : null;
    if (p && (n == null || n === p.point)) return fromPick(p, p.label);
    if (n == null) return null;
    return margin(game, team.short, spreadSide, -n, `${team.short} ${n > 0 ? "+" : ""}${n}`);
  }

  // ---- a winning margin the books may not post ----
  const by = /\bby\s+(?:more than|at least|over)?\s*(?:a\s+)?(\d{1,2}(?:\.\d)?|field goal|touchdown|td|score|possession)\b/.exec(text);
  if (by) {
    const word = by[1];
    const n = /field goal/.test(word) ? 3 : /touchdown|td|score|possession/.test(word) ? 7 : Number(word);
    const strict = /more than|over/.test(by[0]) || !/^\d/.test(word);
    // "By more than 3" needs 4; "by 7" or "by at least 7" needs 7: either way the line sits half a point under.
    const need = Number.isInteger(n) ? (strict ? n + 0.5 : n - 0.5) : n;
    return margin(game, team.short, spreadSide, need, `${team.short} to win by ${strict ? "more than" : "at least"} ${n}`);
  }

  // ---- to win ----
  if (/\b(win|wins|winning|beat|beats|moneyline|ml|upset|take down|hold on|come back|comeback)\b/.test(text) || /\?$/.test(question.trim())) {
    const p = pick(`:h2h:${side}`);
    return p ? fromPick(p, `${team.short} to win`) : null;
  }
  return null;
}

/** The chance a side wins by more than `need`, from the posted spread and the sport's spread of results. */
function margin(game: Game, name: string, spreadSide: number | null, need: number, what: string): Computed | null {
  // The exchange's ladder prices this exact margin, before or during the game.
  const home = name === game.home.short;
  const quoted = above(game.curves?.margin, home ? need : -need);
  if (quoted != null) {
    const p = Math.min(0.98, Math.max(0.02, home ? quoted : 1 - quoted));
    const odds = p >= 0.5 ? -Math.round((p / (1 - p)) * 100) : Math.round(((1 - p) / p) * 100);
    return { chance: p, read: "no price", line: `For the thing asked (${what}): Kalshi's ladder for this game puts it at about ${pct(p)}, a fair price of about ${american(odds)}` };
  }
  const sigma = leagueOf(game.league)?.sigma;
  if (spreadSide == null || !sigma || game.state !== "pre") return null;
  // The posted spread is the middle of the expected margin: a side giving 4.5 wins by 4.5 on average.
  const chance = Math.min(0.98, Math.max(0.02, 1 - normalCdf((need + spreadSide) / sigma)));
  const fair = chance >= 0.5 ? -Math.round((chance / (1 - chance)) * 100) : Math.round(((1 - chance) / chance) * 100);
  return { chance, read: "no price", line: `For the thing asked (${what}): no book price for that exact number is in hand. Read off the posted spread (${name} ${spreadSide > 0 ? "+" : ""}${spreadSide}) it is about ${pct(chance)}, which would be a fair price of about ${american(fair)}` };
}
