/**
 * Cold-start ideas (team/research/activation-spec.md §2 and §5, DIRECTION §4.12 B).
 *
 * Deterministic, no model: 3-5 catalog templates for a signed-in user with no group and no bets.
 *   score = time_bucket + season_boost + invite_match + north_star_boost + instant_action
 * then greedy top-N with one template per catalog category, forcing at least one instant-action
 * template in. Ties break by catalog order. Time is the user's zone if known, else America/New_York.
 */
import catalog from "./bet-catalog.json";

export type CatalogTemplate = { id: string; category: string; title: string; prompt: string; tags: string[] };
export type ColdStartIdea = { id: string; category: string; title: string; prompt: string; reason: string; rank: number };

export const CATALOG: CatalogTemplate[] = catalog.templates;
export const DEFAULT_TZ = "America/New_York";

/** Things you can finish today without a scheduled broadcast (pickup, chores, eating, wild, table games). */
const INSTANT = new Set(["pickup-basketball", "chores", "eating-drinking", "wild", "board-games"]);

export type TimeBucket =
  | "weekday_morning"
  | "weekday_day"
  | "weekday_evening"
  | "friday_evening"
  | "weekend_morning"
  | "weekend_day"
  | "weekend_evening"
  | "late_night";

type Local = { weekday: number; hour: number; month: number; day: number };

/** Weekday (0 = Sunday), hour, month (1-12) and day of month in `tz`. */
export function localParts(now: Date, tz = DEFAULT_TZ): Local {
  let f: Intl.DateTimeFormat;
  try {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "numeric", hourCycle: "h23", month: "numeric", day: "numeric" });
  } catch {
    f = new Intl.DateTimeFormat("en-US", { timeZone: DEFAULT_TZ, weekday: "short", hour: "numeric", hourCycle: "h23", month: "numeric", day: "numeric" });
  }
  const p = Object.fromEntries(f.formatToParts(now).map((x) => [x.type, x.value]));
  return {
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
    hour: Number(p.hour) % 24,
    month: Number(p.month),
    day: Number(p.day),
  };
}

export function timeBucket(l: Pick<Local, "weekday" | "hour">): TimeBucket {
  const { weekday: d, hour: h } = l;
  if (h < 5) return "late_night";
  const weekend = d === 0 || d === 6;
  if (h < 11) return weekend ? "weekend_morning" : "weekday_morning";
  if (h < 17) return weekend ? "weekend_day" : "weekday_day";
  if (d === 5) return "friday_evening";
  return weekend ? "weekend_evening" : "weekday_evening";
}

/** Category weight per time bucket, plus a few templates that fit the window exactly. */
const BUCKETS: Record<TimeBucket, { weights: Record<string, number>; favor?: string[]; reasons: Record<string, string> }> = {
  friday_evening: {
    weights: { sports: 2, "pickup-basketball": 3, "video-games": 2.6, "eating-drinking": 2.3, "board-games": 2, trivia: 1.5, wild: 1, "life-events": 1 },
    reasons: { sports: "Friday night window", "pickup-basketball": "Same-day pickup", "video-games": "Evening match", "eating-drinking": "Done tonight", "board-games": "Weekend table", trivia: "Friday quiz night" },
  },
  weekday_morning: {
    weights: { chores: 3, "travel-time": 2.8, fitness: 2.6, "school-work": 2.4, "eating-drinking": 1 },
    favor: ["chores-dishwasher-unloaded-morning", "travel-commute-door-to-door", "fitness-steps-today", "work-meeting-starts-late"],
    reasons: { chores: "Morning chores", "travel-time": "Commute window", fitness: "Same-day fitness", "school-work": "Workday", "eating-drinking": "Done today" },
  },
  weekday_day: {
    weights: { "school-work": 3, "eating-drinking": 2.6, wild: 2.4, trivia: 2, fitness: 1.8 },
    favor: ["work-slack-reply-time", "eat-leftovers-gone"],
    reasons: { "school-work": "Workday", "eating-drinking": "Lunch break", wild: "Right now", trivia: "Quick round", fitness: "Same-day fitness" },
  },
  weekday_evening: {
    weights: { "video-games": 3, "pickup-basketball": 2.6, sports: 2.4, "eating-drinking": 2.2, "board-games": 1.8, chores: 1.5 },
    favor: ["chores-dishes-by-8pm"],
    reasons: { "video-games": "Evening match", "pickup-basketball": "Same-day pickup", sports: "Game night", "eating-drinking": "Done tonight", "board-games": "Game night", chores: "Before bed" },
  },
  weekend_morning: {
    weights: { fitness: 3, "eating-drinking": 2.6, chores: 2.2, sports: 2, "travel-time": 1 },
    favor: ["eat-pancakes-stack"],
    reasons: { fitness: "Weekend workout", "eating-drinking": "Brunch", chores: "Weekend reset", sports: "Weekend match", "travel-time": "Weekend trip" },
  },
  weekend_day: {
    weights: { sports: 3, "pickup-basketball": 2.8, "board-games": 2.4, "video-games": 2.2, "eating-drinking": 2 },
    reasons: { sports: "Game day", "pickup-basketball": "Same-day pickup", "board-games": "Weekend table", "video-games": "Weekend session", "eating-drinking": "Done today" },
  },
  weekend_evening: {
    weights: { "board-games": 3, "video-games": 2.8, "eating-drinking": 2.4, sports: 2.2, trivia: 2 },
    reasons: { "board-games": "Weekend table", "video-games": "Evening match", "eating-drinking": "Done tonight", sports: "Game night", trivia: "Quiz night" },
  },
  late_night: {
    weights: { "video-games": 3, wild: 2.8, "eating-drinking": 2.4, "life-events": 2 },
    reasons: { "video-games": "One more game", wild: "Right now", "eating-drinking": "Late-night snack", "life-events": "By tomorrow" },
  },
};

const FALLBACK_REASON: Record<string, string> = {
  "pickup-basketball": "Same-day pickup",
  sports: "Game on",
  "video-games": "Play tonight",
  "board-games": "Table game",
  "eating-drinking": "Done today",
  chores: "Done today",
  fitness: "Same-day fitness",
  trivia: "Quick round",
  "life-events": "Settles soon",
  "travel-time": "Next trip",
  "school-work": "Workday",
  wild: "Right now",
};

/** US season calendar (no live schedule dependency). Month 1-12. */
export function nflInSeason(month: number, day: number) {
  return month >= 9 || month === 1 || (month === 2 && day <= 15);
}
export function nbaInSeason(month: number, day: number) {
  return (month === 10 && day >= 15) || month >= 11 || month <= 5 || (month === 6 && day <= 20);
}
export function soccerInSeason(month: number) {
  return month >= 8 || month <= 5;
}

/** App bet categories (lib/categories.ts) -> catalog categories, for the invite-context boost. */
const INVITE_CATEGORY: Record<string, string[]> = {
  sports: ["pickup-basketball", "sports"],
  video_games: ["video-games"],
  board_games: ["board-games"],
  eating: ["eating-drinking"],
  chores: ["chores"],
  fitness: ["fitness"],
  dares: ["wild"],
};

function seasonScore(t: CatalogTemplate, l: Local, bucket: TimeBucket): number | null {
  if (t.id === "watch-nfl-game") {
    if (!nflInSeason(l.month, l.day)) return null; // not in the offseason
    const weekend = l.weekday === 0 || l.weekday === 6;
    const edge = (l.weekday === 1 || l.weekday === 5) && (bucket === "friday_evening" || bucket === "weekday_evening");
    return weekend || edge ? 3 : 0;
  }
  if (t.id === "watch-nba-game") {
    if (!nbaInSeason(l.month, l.day)) return null;
    return bucket.endsWith("evening") ? 2 : 0;
  }
  if (t.id === "watch-soccer-match") {
    if (!soccerInSeason(l.month)) return null;
    return bucket === "weekend_morning" ? 2 : 0;
  }
  return 0;
}

export function scoreTemplate(t: CatalogTemplate, l: Local, inviteCategory?: string | null): number | null {
  const bucket = timeBucket(l);
  const b = BUCKETS[bucket];
  const season = seasonScore(t, l, bucket);
  if (season == null) return null;
  const invite = inviteCategory && INVITE_CATEGORY[inviteCategory]?.includes(t.category) ? 2 : 0;
  return (b.weights[t.category] ?? 0) + (b.favor?.includes(t.id) ? 1 : 0) + season + invite + (t.tags.includes("north-star") ? 1 : 0) + (INSTANT.has(t.category) ? 0.25 : 0);
}

/**
 * The cold-start slate: `count` (3-5) ideas, one per catalog category, at least one instant-action.
 * `inviteCategory` is the app category of the bet that brought this user in, if any.
 */
export function coldStartIdeas(a: { now?: Date; tz?: string | null; inviteCategory?: string | null; count?: number; templates?: CatalogTemplate[] } = {}): ColdStartIdea[] {
  const count = Math.min(5, Math.max(3, a.count ?? 5));
  const l = localParts(a.now ?? new Date(), a.tz || DEFAULT_TZ);
  const bucket = timeBucket(l);
  const ranked = (a.templates ?? CATALOG)
    .map((t, i) => ({ t, i, s: scoreTemplate(t, l, a.inviteCategory) }))
    .filter((x): x is { t: CatalogTemplate; i: number; s: number } => x.s != null)
    .sort((x, y) => y.s - x.s || x.i - y.i);

  const picked: typeof ranked = [];
  const cats = new Set<string>();
  for (const x of ranked) {
    if (picked.length >= count) break;
    if (cats.has(x.t.category)) continue;
    picked.push(x);
    cats.add(x.t.category);
  }
  if (!picked.some((x) => INSTANT.has(x.t.category))) {
    const instant = ranked.find((x) => INSTANT.has(x.t.category) && !cats.has(x.t.category));
    if (instant) picked.splice(picked.length - 1, 1, instant);
  }
  return picked.map((x, rank) => ({
    id: x.t.id,
    category: x.t.category,
    title: x.t.title,
    prompt: x.t.prompt,
    reason: BUCKETS[bucket].reasons[x.t.category] ?? FALLBACK_REASON[x.t.category] ?? "Start one",
    rank: rank + 1,
  }));
}
