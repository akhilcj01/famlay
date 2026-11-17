import { wholePcts } from "../odds/american";
import { VIDEO_GAME, type Game } from "../sports/game";
import { SPORT_KEYS, consensus, type BookEvent } from "./odds";

/**
 * Sports the app has no scores feed for but a sportsbook prices: tennis, fights, cricket, rugby,
 * other soccer and college leagues, and whatever the provider adds next. Pure: which of the
 * provider's sports some words could be about, and one of its events as a game the rest of the app
 * understands (no score, no clock; the line follows the books).
 */
export type BookSport = { key: string; group: string; title: string };

type Json = Record<string, unknown>;
const obj = (x: unknown): Json => (x && typeof x === "object" && !Array.isArray(x) ? (x as Json) : {});
const str = (x: unknown): string => (typeof x === "string" ? x : "");

/** The provider's sport list: in season, a two-sided contest (not "who wins the title"), well-formed key. */
export function parseSports(json: unknown): BookSport[] {
  return (Array.isArray(json) ? json : []).flatMap((s) => {
    const o = obj(s);
    const key = str(o.key);
    if (!/^[a-z0-9_]{3,60}$/.test(key) || o.active === false || o.has_outrights === true) return [];
    return [{ key, group: str(o.group), title: str(o.title) || key }];
  });
}

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Words that point at a kind of sport, by the provider's group name. */
const CUES: [RegExp, RegExp][] = [
  [/^tennis$/i, /\b(tennis|atp|wta|wimbledon|roland garros|grand slam|straight sets|in (?:two|three|four|five) sets)\b/],
  [/^mixed martial arts$/i, /\b(ufc|mma|octagon|submission|fight night|cage)\b/],
  [/^boxing$/i, /\b(boxing|boxer|bout|title fight|heavyweight|welterweight|middleweight|lightweight)\b/],
  [/^cricket$/i, /\b(cricket|ipl|t20|odi|test match|big bash|wickets?)\b/],
  [/^rugby/i, /\b(rugby|six nations|nrl|super rugby)\b/],
  [/^aussie rules$/i, /\b(afl|aussie rules|footy)\b/],
  [/^lacrosse$/i, /\b(lacrosse|pll)\b/],
  [/^handball$/i, /\bhandball\b/],
];
/** A fight said loosely ("the fight", "knocks out") could be either code. */
const FIGHT = /\b(fights?|knock(?:s|ed)? out|knockout|ko|tko|by decision|goes the distance)\b/;
/** With no sport named, a one-on-one bet is checked against the sports where two named people meet. */
const ONE_ON_ONE = /^(tennis|mixed martial arts|boxing)$/i;
const MAX_SPORTS = 6;

/**
 * Which of the provider's sports to look in. A sport is in when the words name its kind (the cues),
 * or name the competition itself ("Eredivisie", "Copa Libertadores", "KBO"). With neither, only the
 * one-on-one sports are checked. Sports the scores feed already covers are left to it.
 */
export function sportsFor(said: string, sports: BookSport[]): BookSport[] {
  if (VIDEO_GAME.test(said)) return [];
  const text = plain(said);
  if (!text) return [];
  const covered = new Set(Object.values(SPORT_KEYS));
  const open = sports.filter((s) => !covered.has(s.key));
  const titled = (s: BookSport) => {
    // "ATP Paris Masters" is named by "paris masters", "UEFA Nations League" by "nations league",
    // "Ligue 2 - France" by "ligue 2". A bare "ATP" or "Cup" is not a competition.
    const full = plain(s.title.split(" - ")[0]);
    const bare = full.replace(/\b(atp|wta|ufc|mma|ncaa|uefa|fifa|efl|concacaf|conmebol|men s|women s)\b/g, " ").replace(/\s+/g, " ").trim();
    return [full, bare].some((t) => t.length >= 5 && new RegExp(`(?<![a-z0-9])${t}(?![a-z0-9])`).test(text));
  };
  const cued = (s: BookSport) => CUES.some(([group, cue]) => group.test(s.group) && cue.test(text)) || (/^(mixed martial arts|boxing)$/i.test(s.group) && FIGHT.test(text));
  const named = open.filter((s) => titled(s) || cued(s));
  const list = named.length ? named : open.filter((s) => ONE_ON_ONE.test(s.group));
  // A competition named outright comes first, then the rest in the provider's order.
  return [...list.filter(titled), ...list.filter((s) => !titled(s))].slice(0, MAX_SPORTS);
}

/** People, not clubs: known by surname ("Alcaraz", "Sinner"). */
const PEOPLE = /^(tennis_|mma_|boxing_)/;

/** One of the provider's events as a game. Started means the listed start time has passed. */
export function gameOf(sportKey: string, e: BookEvent, now = Date.now()): Game {
  const people = PEOPLE.test(sportKey);
  const side = (name: string) => {
    const last = people ? (name.trim().split(/\s+/).pop() ?? "") : "";
    return { name, short: name, mascot: last.length >= 3 ? last : "", location: "", abbr: "", score: 0 };
  };
  const start = Date.parse(e.start);
  const live = Number.isFinite(start) && start <= now;
  const c = consensus(e);
  const agreed = c.books >= 2 && c.homeWin != null;
  // During play the free exchange is the fresher price; before it, the books' consensus when there is one.
  const x = e.exchange ?? null;
  const homeWin = x && (live || !agreed) ? x.homeWin : agreed ? c.homeWin : null;
  const drawP = x && (live || !agreed) ? x.draw : agreed ? c.draw : null;
  const priced = homeWin != null;
  const when = Number.isFinite(start) ? new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(start)) : "";
  return {
    league: `books/${sportKey}`,
    id: e.id,
    state: live ? "in" : "pre",
    start: e.start,
    detail: live ? "Live" : when,
    period: 0,
    clock: "",
    home: side(e.home),
    away: side(e.away),
    preHomeWin: homeWin,
    preDraw: drawP,
    total: c.total,
    spreadHome: c.spreadHome,
    totalOverP: c.totalOverP,
    spreadHomeP: c.spreadHomeP,
    liveHomeWin: live && priced ? homeWin : null,
    noScore: true,
  };
}

/** The books' current chances from the bet's first side's view, or null when they are not pricing it. */
export function booksNow(g: Game, first: "home" | "away", source = "Sportsbooks"): { first: number; draw: number | null; other: number; text: string } | null {
  if (g.preHomeWin == null) return null;
  const d = g.preDraw ?? 0;
  const home = g.preHomeWin;
  const away = Math.max(0, 1 - d - home);
  const [a, b] = first === "home" ? [g.home, g.away] : [g.away, g.home];
  const [pa, pb] = first === "home" ? [home, away] : [away, home];
  // The line of text shown on the bet: "Sportsbooks now: Estonia 26%, Draw 45%, Bulgaria 29%".
  const w = d > 0.005 ? wholePcts([pa, d, pb]) : wholePcts([pa, pb]);
  const text = d > 0.005 ? `${source} now: ${a.short} ${w[0]}%, Draw ${w[1]}%, ${b.short} ${w[2]}%` : `${source} now: ${a.short} ${w[0]}%, ${b.short} ${w[1]}%`;
  return { first: pa, draw: d > 0.005 ? d : null, other: pb, text };
}

export const booksLine = (g: Game, first: "home" | "away"): string | null => booksNow(g, first)?.text ?? null;
