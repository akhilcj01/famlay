import "server-only";
import { propPrices } from "@/lib/books/player-props";
import { prisma } from "@/lib/db";
import { BOX_LEAGUES } from "@/lib/sports/box";
import { closestName, nameKey, type Row } from "@/lib/sports/box-read";
import { seasonRows } from "@/lib/sports/box-store";
import { slateOn } from "@/lib/sports/feed";
import { logCalls, type NewCall } from "./calls";
import { dayOfEvent } from "./learn";
import { fullName, propLabel, propLegs } from "./props";

/**
 * Tracking someone else's picks (a handle on X, a group chat, a friend): their player lines are
 * pasted in, matched to tonight's games, written down with the market's price at the time, and
 * graded the next morning like Fam's own. Only lines on games that have not started are taken,
 * so nobody's record can be padded after the fact.
 */
const etDay = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)).replace(/-/g, "");

export type Taken = { said: string; ok: boolean; why?: string };

/** Clean a handle: "@Name_123" stays, anything else is cut to letters, numbers, dots, dashes and underscores. */
export const cleanHandle = (s: string) => s.trim().replace(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com\//i, "@").replace(/[^@A-Za-z0-9_.\- ]/g, "").replace(/\s+/g, " ").slice(0, 40).trim();

/** Match pasted picks to games and write them down for one tracked person. */
export async function addTips(tipsterId: string, text: string, now = Date.now()): Promise<Taken[]> {
  const legs = propLegs(text.slice(0, 2000)).slice(0, 12);
  if (!legs.length) return [];
  const known = new Map<string, { league: string; row: Row }>();
  const names: string[] = [];
  for (const league of Object.keys(BOX_LEAGUES)) {
    for (const r of await seasonRows(prisma, league, now).catch(() => [] as Row[])) {
      const k = nameKey(r.name);
      if (!known.has(k)) (known.set(k, { league, row: r }), names.push(r.name));
    }
  }
  const out: Taken[] = [];
  const calls: NewCall[] = [];
  for (const leg of legs) {
    const said = `${fullName(leg.name)} ${propLabel(leg)}`;
    const typed = fullName(leg.name);
    const found = known.get(nameKey(typed)) ?? known.get(nameKey(closestName(names, typed) ?? ""));
    if (!found) {
      out.push({ said, ok: false, why: "no NBA or NFL player by that name in this season's games" });
      continue;
    }
    const { league, row } = found;
    // "25+" counts 25, so it is over 24.5. "25.5 points" is already a strike. "over 25" stays 25, and landing on it is a push.
    const strike = !leg.under && leg.inclusive && Number.isInteger(leg.line) ? leg.line - 0.5 : leg.line;
    const ladder = (await propPrices(league, leg.stat, now).catch(() => new Map())).get(nameKey(row.name));
    // His next game that has not started: the one the price is for, else the coming days (a week for football).
    const ahead = Array.from({ length: league === "nfl" ? 8 : 3 }, (_, k) => etDay(now + k * 86_400_000));
    const days = [...new Set([...(ladder ? [dayOfEvent(ladder.event)].filter((d): d is string => !!d) : []), ...ahead])];
    let day: string | null = null;
    let game = null as Awaited<ReturnType<typeof slateOn>>[number] | null;
    let started = false;
    for (const d of days) {
      const g = (await slateOn(`${BOX_LEAGUES[league].sport}/${BOX_LEAGUES[league].path}`, d, now).catch(() => [])).find((x) => x.home.abbr === row.team || x.away.abbr === row.team) ?? null;
      // A game already finished today: the pick is for his next one. A game under way: too late.
      if (!g || g.state === "post") continue;
      if (g.state === "in") started = true;
      else (day = d), (game = g);
      break;
    }
    if (!game || !day) {
      out.push({ said: `${row.name} ${propLabel(leg)}`, ok: false, why: started ? "that game has already started, so it would not be a fair test" : `no ${row.team} game in the next few days` });
      continue;
    }
    // The price only counts when it is for this game.
    const priced = ladder && dayOfEvent(ladder.event) === day ? ladder : null;
    const rung = priced?.rungs.find((r: { line: number }) => r.line === strike);
    calls.push({ source: `tip:${tipsterId}`, league, day, name: row.name, team: row.team, opp: game.home.abbr === row.team ? game.away.abbr : game.home.abbr, stat: leg.stat, line: strike, under: leg.under, market: rung ? rung.chance : null });
    out.push({ said: `${row.name} ${propLabel(leg)}`, ok: true });
  }
  await logCalls(prisma, calls);
  return out;
}
