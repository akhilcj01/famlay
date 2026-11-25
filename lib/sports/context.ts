/**
 * What kind of game this is, in plain lines for Fam: a Cup game, a playoff or play-in game, a
 * tournament or bowl, a neutral floor, and whether the two teams share a division or conference
 * (with the records that matter for that: division games, conference games). Pure: the game and
 * the standings in, lines out.
 */
import type { Game } from "./game";
import { leagueOf } from "./game";
import type { Standing, Table, TaggedGame } from "./standings";

export type Occasion = "cup" | "cup-knockout" | "playoffs" | "play-in" | "tournament" | "bowl" | "championship" | "preseason" | null;

/** The kind of occasion, from the feed's tag and season type. */
export function occasionOf(game: Pick<Game, "league" | "context">): Occasion {
  const c = game.context;
  if (!c) return null;
  const note = (c.note ?? "").toLowerCase();
  if (/\b(nba cup|in-season tournament|emirates)\b/.test(note)) return /quarter|semi|final|championship|knockout/.test(note) ? "cup-knockout" : "cup";
  if (c.seasonType === 5 || /play-?in/.test(note)) return "play-in";
  if (/super bowl|stanley cup final|nba finals|world series|national championship|title game/.test(note)) return "championship";
  if (/\bbowl\b/.test(note)) return "bowl";
  if (c.seasonType === 3 || /\b(\d(st|nd|rd|th) round|first round|playoffs?|wild ?card|divisional round|conference finals?|afc championship|nfc championship|alcs|nlcs|alds|nlds)\b/.test(note)) return "playoffs";
  if (c.seasonType === 1) return "preseason";
  if (note) return "tournament";
  return null;
}

const WHY: Record<Exclude<Occasion, null>, string> = {
  cup: "NBA Cup group-play games count in the regular-season standings as well. The best team in each group plus one wild card per conference go on to the knockout rounds in December, and point differential is the first tiebreaker, so a team that leads late may keep pushing instead of easing off.",
  "cup-knockout": "NBA Cup knockout game: single elimination. It counts in the regular-season standings unless it is the championship game.",
  playoffs: "Playoff game: rotations shorten and starters play more minutes than in the regular season.",
  "play-in": "Play-in game: one game decides who goes to the playoffs, so starters play heavy minutes.",
  championship: "A championship game: starters play heavy minutes and nobody rests.",
  bowl: "A bowl game: teams can be missing players who opted out or entered the transfer portal.",
  tournament: "A tournament or event game, not a usual home-and-away game.",
  preseason: "Preseason: starters may play few minutes, so the usual numbers do not hold.",
};

const rec = (label: string, v: string | null | undefined) => (v ? `${label} ${v}` : null);
const lineFor = (s: Standing, parts: (string | null)[]) => {
  const kept = parts.filter(Boolean);
  return kept.length ? `${s.abbr}: ${kept.join(", ")}` : null;
};

/** The lines for one game. The standings table may be empty (college, or the feed did not answer). */
export function contextLines(game: Game, table: Table = new Map(), tagged: { home: TaggedGame[]; away: TaggedGame[] } | null = null): string[] {
  const out: string[] = [];
  const c = game.context;
  const occasion = occasionOf(game);
  const league = leagueOf(game.league)?.name ?? "";
  if (c?.note) out.push(`This game is tagged by the league as: ${c.note}`);
  else if (c?.seasonType === 3) out.push(`${league} postseason game`);
  if (occasion) out.push(WHY[occasion]);
  if (c?.neutral) out.push("Played at a neutral site: neither team is really at home");
  // Each team's earlier games of the same kind this season ("NBA Cup" games, this playoff series).
  const kind = eventOf(c?.note);
  if (kind && tagged) {
    for (const [abbr, games] of [[game.away.abbr, tagged.away], [game.home.abbr, tagged.home]] as const) {
      const done = games.filter((g) => g.id !== game.id && g.won != null && eventOf(g.note) === kind);
      if (!done.length) continue;
      const w = done.filter((g) => g.won).length;
      const diff = done.reduce((a, g) => a + ((g.us ?? 0) - (g.them ?? 0)), 0);
      const each = done.map((g) => `${g.won ? "beat" : "lost to"} ${g.opp} ${g.us}-${g.them}`).join(", ");
      out.push(`${abbr} in ${kind} games this season: ${w}-${done.length - w}, ${diff >= 0 ? "+" : ""}${diff} point differential (${each})`);
    }
  }

  const h = table.get(game.home.abbr);
  const a = table.get(game.away.abbr);
  const confWord = game.league === "baseball/mlb" ? "league" : "conference";
  if (h && a) {
    if (h.division && h.division === a.division) {
      out.push(`Division game: both teams are in the ${h.division}${/division/i.test(h.division) ? "" : " division"}`);
      for (const [s, where] of [[a, "on the road"], [h, "at home"]] as const) {
        const l = lineFor(s, [rec("in division games", s.vsDiv), rec(`in ${confWord} games`, s.vsConf), rec(where, where === "at home" ? s.home : s.road), rec("last ten", s.lastTen), rec("streak", s.streak), s.seed ? `${ordinal(s.seed)} in the ${s.conference}` : null]);
        if (l) out.push(l);
      }
    } else if (h.conference === a.conference) {
      out.push(`${confWord === "league" ? "League" : "Conference"} game: both teams are in the ${h.conference} (${a.division ?? "?"} at ${h.division ?? "?"})`);
      for (const [s, where] of [[a, "on the road"], [h, "at home"]] as const) {
        const l = lineFor(s, [rec(`in ${confWord} games`, s.vsConf), rec(where, where === "at home" ? s.home : s.road), rec("last ten", s.lastTen), rec("streak", s.streak), s.seed ? `${ordinal(s.seed)} in the ${s.conference}` : null]);
        if (l) out.push(l);
      }
    } else {
      out.push(`Cross-${confWord} game: ${a.abbr} (${a.conference}) at ${h.abbr} (${h.conference}). It does not count in ${confWord} tiebreakers`);
      for (const [s, where] of [[a, "on the road"], [h, "at home"]] as const) {
        const l = lineFor(s, [rec(where, where === "at home" ? s.home : s.road), rec("last ten", s.lastTen), rec("streak", s.streak), s.seed ? `${ordinal(s.seed)} in the ${s.conference}` : null]);
        if (l) out.push(l);
      }
    }
  } else if (c?.conference != null) {
    out.push(c.conference ? "Conference game: both teams play in the same conference" : "Non-conference game");
    if (c.conference && c.confRecord) {
      if (c.confRecord.away) out.push(`${game.away.abbr} in conference games: ${c.confRecord.away}`);
      if (c.confRecord.home) out.push(`${game.home.abbr} in conference games: ${c.confRecord.home}`);
    }
  }
  return out;
}

const ordinal = (n: string) => {
  const k = Number(n);
  if (!Number.isFinite(k)) return n;
  const s = k % 100 >= 11 && k % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[k % 10] ?? "th";
  return `${k}${s}`;
};

/** The event a tag belongs to, without the stage: "NBA Cup - Group Play" is "NBA Cup". */
export const eventOf = (note: string | null | undefined): string | null => {
  const t = (note ?? "").split(/\s+-\s+/)[0].trim();
  return t || null;
};

/**
 * A player's numbers in games like this one: his team's earlier games of the same event ("NBA Cup"),
 * and his games against teams in the opponent's division or conference when it is a rival. Pure:
 * his stored games (each with its value for the stat) in, lines out. Only slices with games.
 */
export function playerOccasionLines(o: {
  name: string;
  label: string;
  games: { gameId: string; opp: string; value: number }[];
  /** Ids of his team's earlier games of this event, and the event's name. */
  event?: { name: string; ids: Set<string> } | null;
  /** The opponent's division or conference when it is shared with his team, and the teams in it. */
  rivals?: { name: string; teams: Set<string> } | null;
}): string[] {
  const avg = (xs: number[]) => Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10;
  if (!o.games.length) return [];
  const season = avg(o.games.map((g) => g.value));
  const out: string[] = [];
  const slice = (what: string, gs: typeof o.games) => {
    if (!gs.length) return;
    out.push(`${o.name} in ${what}: ${avg(gs.map((g) => g.value))} ${o.label} a game over ${gs.length} game${gs.length === 1 ? "" : "s"} (${gs.map((g) => `${g.value} vs ${g.opp}`).join(", ")}), against ${season} over the whole season`);
  };
  if (o.event) slice(`${o.event.name} games this season`, o.games.filter((g) => o.event!.ids.has(g.gameId)));
  if (o.rivals) slice(`games against ${o.rivals.name} teams`, o.games.filter((g) => o.rivals!.teams.has(g.opp)));
  return out;
}

/** The rival group two teams share: the division when they share one, else the conference. Null across conferences or when unknown. */
export function rivalsOf(table: Table, mine: string, other: string): { name: string; teams: string[] } | null {
  const me = table.get(mine);
  const them = table.get(other);
  if (!me || !them) return null;
  const by = me.division && me.division === them.division ? "division" : me.conference === them.conference ? "conference" : null;
  if (!by) return null;
  const name = by === "division" ? me.division! : me.conference;
  return { name: `the ${name}`, teams: [...table.values()].filter((s) => (by === "division" ? s.division === name : s.conference === name) && s.abbr !== mine).map((s) => s.abbr) };
}
