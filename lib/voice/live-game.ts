import { mathReprice, type LiveMarket } from "../live-math";
import { VIDEO_GAME, encodeRef, leagueOf, matchGame, matchup, readingOf, scoreLine, spoken, type Game, type GameMatch } from "../sports/game";
import { above } from "../books/kalshi";
import { wholePcts } from "../odds/american";
import { round6 } from "./odds";
import type { VoiceBetParse, VoiceLine } from "./types";

/**
 * A bet on a real game ("Warriors come back and beat the Spurs", "I've got Chiefs, Sam has the
 * Falcons", "over 220 in the Warriors game"): find the game on this week's schedule and build the
 * ticket from it. The winner line starts at the posted pre-game price, or, when the game is already
 * being played, at where the score and clock put it right now. The bet then keeps following the
 * game (Bet.gameRef, lib/sports/sync.ts).
 *
 * Pure: the caller passes the schedule and the game's current state, so this is tested without a
 * network. Returns null whenever the words are not clearly about a real fixture.
 */
export type LinkInput = { text: string; rules: VoiceBetParse; me?: string; friends?: string[] };

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const SPORT_WORDS: Record<string, RegExp> = {
  basketball: /basketball|hoops|nba|wnba|ncaa|college/,
  football: /football|nfl|ncaa|college/,
  hockey: /hockey|nhl/,
  baseball: /baseball|mlb/,
  soccer: /soccer|football|futbol|premier|league|mls|champions/,
  other: /tennis|mma|ufc|fight|boxing|cricket|rugby|afl|footy|lacrosse|handball|match|bout|esports?|league of legends|dota|valorant|counter strike|overwatch|rocket league|call of duty|darts|chess|volleyball|golf|squash|wrestling/,
};
const UNIT: Record<string, string> = { basketball: "points", football: "points", hockey: "goals", baseball: "runs", soccer: "goals", other: "points" };
/** What a total counts in a sportsbook-only sport. */
const BOOK_UNIT: [RegExp, string][] = [[/^books\/tennis_/, "games"], [/^books\/(mma|boxing)_/, "rounds"], [/^books\/cricket_/, "runs"]];

/** The claimed team loses in this sentence ("the Warriors blow it", "no way the Spurs win"). */
const NEGATIVE = /\b(lose|loses|losing|lost|wont win|will not win|not going to win|not gonna win|cant win|cannot win|no way|blow it|blows it|choke|chokes|get beat|gets beat|get blown out|gets blown out)\b/;

/** Step 1: is this about a game on the schedule? */
export function findRealGame(i: LinkInput, games: Game[], now = Date.now()): GameMatch | null {
  const { text, rules } = i;
  if (rules.behavior === "refuse" || rules.sides.length > 2 || VIDEO_GAME.test(text)) return null;
  const m = matchGame(text, games, now);
  if (!m) return null;
  const league = leagueOf(m.game.league);
  if (!league) return null;
  // Said to be some other activity ("Chelsea will win at beer pong"): not the fixture.
  const act = rules.activity && rules.activity !== "custom" ? plain(rules.activity) : "";
  if (act && !SPORT_WORDS[league.sport].test(act)) return null;
  // The speaker or a friend shares a name with a team ("Chelsea", "Jordan", "Paris"): theirs wins.
  const people = [i.me, ...(i.friends ?? [])].filter(Boolean).map((p) => plain(p as string));
  const teamWords = [m.game.home, m.game.away].flatMap((t) => [t.name, t.mascot, t.location, t.short].map(plain));
  if (people.some((p) => p && teamWords.includes(p))) return null;
  // One team only: it has to read like a result ("win", "beat", "cover", "over 220", "tonight").
  if (!(m.home && m.away) && !/\b(wins?|winning|beats?|covers?|lose|loses|comeback|come back|comes back|over|under|tonight|today|tomorrow|game|match|score|points|goals|runs|up|down|lead|leads|ml|moneyline|spread)\b/.test(plain(text))) return null;
  return m;
}

/** Standard normal CDF (Abramowitz and Stegun 7.1.26), good to about 1e-7. */
function normalCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const erf = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-x * x) / 2);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

const signed = (n: number) => `${n > 0 ? "+" : "−"}${Math.abs(n)}`;
const two = (a: string, b: string, p: number) => [
  { label: a, chance: round6(p) },
  { label: b, chance: round6(1 - p) },
];

/** Step 2: the ticket for that game. `game` is its current state (the pre-game line and live score). */
export function ticketForGame(i: LinkInput, match: GameMatch, game: Game): VoiceBetParse | null {
  const league = leagueOf(game.league);
  if (!league) return null;
  // "Cavs" is the Cavaliers and "20 bucks" is money, so the team the bet is about is read right.
  const text = spoken(plain(i.text));
  // Names come from the schedule (the single-game page has fewer of them); state from `game`.
  const home = { ...match.game.home, score: game.home.score };
  const away = { ...match.game.away, score: game.away.score };
  const at = (t: typeof home) => {
    const hits = [t.name, t.mascot, t.short, t.location, t.abbr.length >= 3 ? t.abbr : ""].map(plain).filter((n) => n.length >= 3).map((n) => text.search(new RegExp(`(?<![a-z0-9])${n}(?![a-z0-9])`))).filter((x) => x >= 0);
    return hits.length ? Math.min(...hits) : Infinity;
  };
  // The first side is the team the bet is about: the one named first, or the other one when the
  // sentence has the named team losing.
  let first: "home" | "away" = at(home) <= at(away) ? "home" : "away";
  // "No way the Ravens lose", "the Ravens won't lose": two negatives, so the named team is the pick.
  const twice = /\b(wont|will not|cant|cannot|not going to|not gonna|never|no way)\b.{0,24}\b(lose|loses|losing|blow it|choke|get beat)\b/.test(text);
  if (!(match.home && match.away) && NEGATIVE.test(text) && !twice) first = first === "home" ? "away" : "home";
  const A = first === "home" ? home : away;
  const B = first === "home" ? away : home;
  // A draw is on the ticket when the sport allows one or the books are pricing one (a cricket test).
  const draws = Boolean(league.draw) || (game.preDraw ?? 0) > 0.01;
  const unit = BOOK_UNIT.find(([re]) => re.test(game.league))?.[1] ?? UNIT[league.sport];

  const spreadPosted = game.spreadHome ?? match.game.spreadHome;
  // No price to win outright (common when one side is a huge favourite): read it off the spread.
  const fromSpread = spreadPosted != null && league.sigma ? normalCdf(-spreadPosted / league.sigma) : null;
  const preHome = game.preHomeWin ?? match.game.preHomeWin ?? fromSpread;
  const preDraw = draws ? (game.preDraw ?? match.game.preDraw ?? 0.26) : 0;
  const preA = preHome == null ? (1 - preDraw) / 2 : first === "home" ? preHome : 1 - preDraw - preHome;
  const total = game.total ?? match.game.total;
  const spreadHome = game.spreadHome ?? match.game.spreadHome;
  const spreadA = spreadHome == null ? null : first === "home" ? spreadHome : -spreadHome;

  const lines: VoiceLine[] = [];
  if (draws) {
    lines.push({ market_type: "multi_way", label: "Result", line: null, sides: [{ label: A.short, chance: round6(preA) }, { label: "Draw", chance: round6(preDraw) }, { label: B.short, chance: round6(Math.max(0.01, 1 - preA - preDraw)) }] });
  } else {
    lines.push({ market_type: "moneyline", label: "Winner", line: null, sides: two(A.short, B.short, Math.min(0.99, Math.max(0.01, preA))) });
  }
  // What the user asked for by number comes before the posted lines, and is theirs (not "suggested").
  const raw = i.text.toLowerCase();
  const by = /\bby\s+(at least\s+|more than\s+|over\s+)?(\d{1,2}(?:\.5)?)(?![\d.])/.exec(raw);
  const ou = /\b(over|under)\s+(\d{1,3}(?:\.5)?)(?![\d.])/.exec(raw);
  const asked: VoiceLine[] = [];
  if (by && !draws) {
    const n = Number(by[2]);
    // "By more than 5" is 6 or more (gives 5.5); "by 5" and "by at least 5" are 5 or more (gives 4.5).
    const more = /more than|over/.test(by[1] ?? "");
    const h = Number.isInteger(n) ? (more ? n + 0.5 : n - 0.5) : n;
    asked.push({ market_type: "spread", label: Number.isInteger(n) ? `${A.short} by ${more ? `more than ${n}` : `${n} or more`}` : `${A.short} by more than ${n}`, line: -h, line_on: A.short, unit, sides: two(`${A.short} ${signed(-h)}`, `${B.short} ${signed(h)}`, 0.5) });
  }
  if (ou) {
    const n = Number(ou[2]);
    asked.push({ market_type: "over_under", label: `Total ${unit}`, line: n, unit, sides: two(`Over ${n}`, `Under ${n}`, 0.5) });
  }
  const posted: VoiceLine[] = [];
  // The books' own fair chance at the posted number when there is one (a 1.5-goal line is not a coin flip).
  const inRange = (p: number | null | undefined) => (typeof p === "number" && p > 0.02 && p < 0.98 ? p : 0.5);
  const overP = inRange(game.totalOverP);
  const coverA = inRange(game.spreadHomeP == null ? null : first === "home" ? game.spreadHomeP : 1 - game.spreadHomeP);
  if (total != null) posted.push({ market_type: "over_under", label: `Total ${unit}`, line: total, unit, sides: two(`Over ${total}`, `Under ${total}`, overP), suggested: true });
  // "Nuggets cover", "against the spread": the posted spread is the bet they asked for, not a suggestion.
  const wantsSpread = /\b(covers?|covering|spread|ats)\b/.test(text) && !by;
  if (spreadA != null && spreadA !== 0 && !draws) posted.push({ market_type: "spread", label: "Spread", line: spreadA, line_on: A.short, unit, sides: two(`${A.short} ${signed(spreadA)}`, `${B.short} ${signed(-spreadA)}`, coverA), ...(wantsSpread ? {} : { suggested: true }) });

  // Price everything at where the game stands. The posted total goes first so the model takes its
  // scoring rate from it; lines the user asked for are priced off that, before or during the game.
  const order = [lines[0], ...posted, ...asked];
  const markets: LiveMarket[] = order.map((l, k) => ({
    key: `m${k}`,
    kind: l.market_type === "over_under" ? "total" : l.market_type === "multi_way" ? "winner" : "moneyline",
    label: l.label,
    line: l.market_type === "over_under" ? l.line : null,
    outcomes: l.sides.map((s, j) => ({ key: l.market_type === "over_under" ? (j === 0 ? "over" : "under") : `o${j}`, label: s.label, prob: s.chance, openProb: s.chance })),
  }));
  const reading = readingOf({ ...game, home, away }, first);
  const priced = mathReprice({ title: matchup(game), context: league.sport, markets, updates: [], text: "", game: reading }).probs;
  const live = order.map((l, k) => {
    const next = priced[`m${k}`];
    // Before the start the posted prices stand as they are; only the lines the user asked for are worked out.
    // The same goes for a game known only from the books: their prices are already the live ones.
    if ((game.state === "pre" || game.noScore) && k <= posted.length) return l;
    return next ? { ...l, sides: l.sides.map((s, j) => ({ ...s, chance: round6(next[markets[k].outcomes[j].key] ?? s.chance) })) } : l;
  });
  // Same number asked for as posted: keep the user's.
  const same = (x: VoiceLine, y: VoiceLine) => x.market_type === y.market_type && x.line === y.line;
  const [main, ...rest] = live;
  const postedLive = rest.slice(0, posted.length).filter((p) => !rest.slice(posted.length).some((a) => same(a, p)));
  // A number the user asked for is priced from the exchange's ladder when it quotes that game:
  // a live market's price for exactly that number, before or during the game.
  const fromLadder = (line: VoiceLine): VoiceLine => {
    if (line.suggested || line.line == null) return line;
    let p: number | null = null;
    if (line.market_type === "over_under") p = above(game.curves?.total, line.line);
    else if (line.market_type === "spread") {
      // The first side gives -line: it covers when it wins by more than that.
      const need = -line.line;
      const home = above(game.curves?.margin, first === "home" ? need : -need);
      p = home == null ? null : first === "home" ? home : 1 - home;
    }
    return p != null && p > 0.02 && p < 0.98 ? { ...line, sides: [{ ...line.sides[0], chance: round6(p) }, { ...line.sides[1], chance: round6(1 - p) }] } : line;
  };
  const out = [main, ...rest.slice(posted.length).map(fromLadder), ...postedLive];

  const pA = main.sides[0].chance;
  const pB = main.sides[main.sides.length - 1].chance;
  // The two sides' percentages as they are printed: whole numbers that fit with the draw's share.
  const [wA, , wB] = (() => {
    const w = wholePcts(main.sides.map((s) => s.chance));
    return [w[0], 0, w[w.length - 1]];
  })();
  const pct = (p: number) => `${p === pA ? wA : p === pB ? wB : Math.min(99, Math.max(1, Math.round(p * 100)))}%`;
  const state = game.state === "in" ? scoreLine({ ...game, home, away }) : game.detail;
  const reasoning = game.noScore
    ? `Across the sportsbooks${game.state === "in" ? ", live right now" : ""}, margin taken out: ${A.short} ${pct(pA)}, ${B.short} ${pct(pB)}. There is no score feed for this one, so the line follows the books' prices.`
    : game.state === "in"
      ? `Live right now: ${state}. From here ${A.short} win about ${pct(pA)} of the time and ${B.short} ${pct(pB)}. The line keeps following the game after you send it.`
      : `${preHome == null ? "No line is posted for this game yet, so it starts even" : game.preHomeWin == null && match.game.preHomeWin == null ? `No price to win outright is posted, so this is read off the ${Math.abs(spreadPosted ?? 0)}-point spread: ${A.short} ${pct(pA)}, ${B.short} ${pct(pB)}` : `From the posted line: ${A.short} ${pct(pA)}, ${B.short} ${pct(pB)}`}. Once the game starts, the line follows the score.`;
  return {
    ...i.rules,
    behavior: "create",
    activity: league.name,
    game: null,
    sides: draws ? [{ label: A.short }, { label: "Draw" }, { label: B.short }] : [{ label: A.short }, { label: B.short }],
    teams: null,
    record: null,
    modifiers: [],
    lines: out,
    chance: pA,
    chanceOn: A.short,
    chanceSource: "live",
    reasoning,
    followUp: null,
    understanding: `${league.name}: ${matchup({ ...game, home, away })}. ${game.state === "in" ? "In progress" : game.detail}`.trim(),
    event: { ref: encodeRef({ league: game.league, id: game.id, first }), label: matchup({ ...game, home, away }), live: game.state === "in" },
  };
}
