/**
 * Personalization: a taste profile built from what a user actually bets on (categories, friends,
 * stake types, times of day) and rules-based "Suggested bets for you". Pure functions plus one
 * DB loader. Suggestions carry a natural-language prompt that pre-fills the create box.
 */
import type { PrismaClient } from "@prisma/client";
import { CATEGORIES, CATEGORY_KEYS, type Category, isCategory } from "./categories";

export type TasteEvent = {
  kind: "created" | "picked";
  category: string;
  stakeType: string;
  hour: number; // 0..23 local-ish
  friends: string[]; // usernames involved (other pickers / creator)
  at: Date;
};

export type TasteProfile = {
  events: number;
  categories: { category: Category; weight: number }[];
  friends: { username: string; weight: number }[];
  stakeType: string | null;
  peakHour: number | null;
};

/** Recent activity counts more: half-life of 30 days. */
function recency(at: Date, now: Date) {
  const days = Math.max(0, (now.getTime() - at.getTime()) / 86400_000);
  return Math.pow(0.5, days / 30);
}

function ranked<K>(m: Map<K, number>) {
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export function buildTasteProfile(events: TasteEvent[], now = new Date()): TasteProfile {
  const cats = new Map<Category, number>();
  const friends = new Map<string, number>();
  const stakes = new Map<string, number>();
  const hours = new Map<number, number>();
  for (const e of events) {
    const w = recency(e.at, now) * (e.kind === "created" ? 1.5 : 1);
    const c: Category = isCategory(e.category) ? e.category : "other";
    cats.set(c, (cats.get(c) ?? 0) + w);
    stakes.set(e.stakeType, (stakes.get(e.stakeType) ?? 0) + w);
    hours.set(e.hour, (hours.get(e.hour) ?? 0) + w);
    for (const f of e.friends) friends.set(f, (friends.get(f) ?? 0) + w);
  }
  return {
    events: events.length,
    categories: ranked(cats).map(([category, weight]) => ({ category, weight })),
    friends: ranked(friends).map(([username, weight]) => ({ username, weight })),
    stakeType: ranked(stakes)[0]?.[0] ?? null,
    peakHour: ranked(hours)[0]?.[0] ?? null,
  };
}

export type Suggestion = {
  id: string;
  title: string;
  prompt: string;
  reason: string;
  category: Category;
  stakeType?: string;
};

type Ctx = {
  me: string;
  /** Friends you could bet with (group-mates), most relevant first. */
  friends: string[];
  /** Most recent rivalry loss, for a "run it back". */
  lastLoss?: { opponent: string; title: string; category: string } | null;
  now?: Date;
};

/** Prompt templates per category: {me}, {a}, {b}, {c} are substituted. */
const IDEAS: Record<Category, { title: string; prompt: string }[]> = {
  sports: [
    { title: "{me} vs {a}: 20 threes each", prompt: "{me} vs {a}, 20 threes each. {me} usually hits 8/20, {a} 9/20. O/U 16.5 combined" },
    { title: "Free throw duel with {a}", prompt: "{me} vs {a}, 10 free throws each, most makes wins" },
  ],
  video_games: [
    { title: "{me} vs {a} · FC 26 El Clásico", prompt: "{me} vs {a} FC 26, Real Madrid vs Barcelona, O/U 3.5 goals" },
    { title: "Mario Kart 4-way on Rainbow Road", prompt: "Mario Kart Rainbow Road, {me}, {a}, {b} and {c}, who wins" },
  ],
  board_games: [
    { title: "Catan night: who takes it?", prompt: "Catan game night tonight, {me}, {a}, {b} and {c}" },
    { title: "Chess: {me} vs {a}, best of 3", prompt: "{me} vs {a} chess, best of 3" },
  ],
  eating: [
    { title: "{a} vs {me}: burrito speed run", prompt: "{a} vs {me}, who eats a burrito faster, done in under 5 minutes?" },
    { title: "Wing challenge: 20 wings", prompt: "Can {a} finish 20 hot wings in 10 minutes" },
  ],
  chores: [
    { title: "{a} does the dishes before 9pm", prompt: "{a} does the dishes before 9pm tonight" },
    { title: "Laundry gets folded this weekend", prompt: "{a} folds the laundry by Sunday night" },
  ],
  fitness: [
    { title: "Pushup-off: {me} vs {a}", prompt: "{me} vs {a}, most pushups in 2 minutes, O/U 60.5 combined" },
    { title: "{a} runs a sub-25 5K", prompt: "{a} runs a 5K under 25 minutes this week" },
  ],
  dares: [
    { title: "{a} takes a 2-minute ice bath", prompt: "{a} takes a 2 minute ice bath, dare" },
    { title: "Karaoke dare: {a} sings first", prompt: "Dare: {a} sings the first song at karaoke Friday" },
  ],
  other: [
    { title: "{a} shows up on time Saturday", prompt: "{a} shows up on time Saturday" },
    { title: "Who texts back first?", prompt: "{a} vs {b}, who replies to the group chat first" },
  ],
};

function fill(s: string, me: string, f: string[]) {
  const [a = "Friend", b = "Player 3", c = "Player 4"] = f;
  return s.replaceAll("{me}", me).replaceAll("{a}", a).replaceAll("{b}", b).replaceAll("{c}", c);
}

/** Deterministic daily rotation so suggestions change day to day but not on every refresh. */
function dayIndex(now: Date) {
  return Math.floor(now.getTime() / 86400_000);
}

export function suggestBets(profile: TasteProfile, ctx: Ctx, max = 4): Suggestion[] {
  const now = ctx.now ?? new Date();
  const day = dayIndex(now);
  const friends = [
    ...profile.friends.map((f) => f.username).filter((f) => f !== ctx.me && ctx.friends.includes(f)),
    ...ctx.friends.filter((f) => f !== ctx.me),
  ].filter((f, i, xs) => xs.indexOf(f) === i);
  const rotate = (i: number) => (friends.length ? [...friends.slice(i % friends.length), ...friends.slice(0, i % friends.length)] : []);
  const out: Suggestion[] = [];
  const push = (s: Suggestion) => {
    if (out.length < max && !out.some((x) => x.prompt === s.prompt)) out.push(s);
  };

  if (ctx.lastLoss) {
    const cat: Category = isCategory(ctx.lastLoss.category) ? ctx.lastLoss.category : "other";
    push({
      id: "rematch",
      title: `Run it back vs ${ctx.lastLoss.opponent}`,
      prompt: `${ctx.me} vs ${ctx.lastLoss.opponent} rematch: ${ctx.lastLoss.title}`,
      reason: `${ctx.lastLoss.opponent} got you last time`,
      category: cat,
      stakeType: profile.stakeType ?? undefined,
    });
  }

  const top = profile.categories.slice(0, 2).map((c) => c.category);
  top.forEach((cat, i) => {
    const ideas = IDEAS[cat];
    const idea = ideas[(day + i) % ideas.length];
    const f = rotate(day + i);
    push({
      id: `fav-${cat}`,
      title: fill(idea.title, ctx.me, f),
      prompt: fill(idea.prompt, ctx.me, f),
      reason: i === 0 ? `You bet on ${CATEGORIES[cat].label.toLowerCase()} the most` : `More ${CATEGORIES[cat].label.toLowerCase()}`,
      category: cat,
      stakeType: profile.stakeType ?? undefined,
    });
  });

  // Weekend / evening game-night nudge.
  const dow = now.getDay();
  const evening = now.getHours() >= 17 || (profile.peakHour != null && profile.peakHour >= 17);
  if ((dow === 5 || dow === 6) && evening) {
    const f = rotate(day + 3);
    push({
      id: "game-night",
      title: "Game night pool",
      prompt: fill(IDEAS.board_games[0].prompt, ctx.me, f),
      reason: "It's the weekend",
      category: "board_games",
    });
  }

  // Explore: a category they've never tried.
  const tried = new Set(profile.categories.map((c) => c.category));
  const fresh = CATEGORY_KEYS.filter((c) => c !== "other" && !tried.has(c));
  for (let i = 0; out.length < max && i < CATEGORY_KEYS.length; i++) {
    const cat = fresh.length ? fresh[(day + i) % fresh.length] : CATEGORY_KEYS[(day + i) % CATEGORY_KEYS.length];
    const idea = IDEAS[cat][(day + i) % IDEAS[cat].length];
    const f = rotate(day + i + 1);
    push({
      id: `try-${cat}-${i}`,
      title: fill(idea.title, ctx.me, f),
      prompt: fill(idea.prompt, ctx.me, f),
      reason: fresh.length ? `New for you: ${CATEGORIES[cat].label.toLowerCase()}` : "Popular with friends",
      category: cat,
    });
  }
  return out;
}

// ---------------- DB loader ----------------

export async function loadSuggestions(db: PrismaClient, user: { id: string; username: string }, max = 4, now = new Date()) {
  const since = new Date(now.getTime() - 180 * 86400_000);
  const [created, picks, groupmates, lastLossPick] = await Promise.all([
    db.bet.findMany({
      where: { creatorId: user.id, createdAt: { gte: since } },
      select: { category: true, stakeType: true, createdAt: true, picks: { select: { user: { select: { username: true } } } } },
      take: 100,
      orderBy: { createdAt: "desc" },
    }),
    db.pick.findMany({
      where: { userId: user.id, createdAt: { gte: since } },
      select: {
        localHour: true,
        createdAt: true,
        bet: { select: { category: true, stakeType: true, creator: { select: { username: true } } } },
        market: { select: { picks: { select: { user: { select: { username: true } } } } } },
      },
      take: 200,
      orderBy: { createdAt: "desc" },
    }),
    db.groupMember.findMany({
      where: { group: { members: { some: { userId: user.id } } }, userId: { not: user.id } },
      select: { user: { select: { username: true } } },
      take: 50,
    }),
    db.pick.findFirst({
      where: { userId: user.id, result: "LOSS" },
      orderBy: { settledAt: "desc" },
      select: {
        outcomeId: true,
        bet: { select: { title: true, category: true } },
        market: { select: { picks: { where: { result: "WIN" }, select: { user: { select: { username: true } } }, take: 1 } } },
      },
    }),
  ]);

  const events: TasteEvent[] = [
    ...created.map((b) => ({
      kind: "created" as const,
      category: b.category,
      stakeType: b.stakeType,
      hour: b.createdAt.getHours(),
      friends: b.picks.map((p) => p.user.username).filter((u) => u !== user.username),
      at: b.createdAt,
    })),
    ...picks.map((p) => ({
      kind: "picked" as const,
      category: p.bet.category,
      stakeType: p.bet.stakeType,
      hour: p.localHour ?? p.createdAt.getHours(),
      friends: [p.bet.creator.username, ...p.market.picks.map((x) => x.user.username)].filter((u) => u !== user.username),
      at: p.createdAt,
    })),
  ];
  const profile = buildTasteProfile(events, now);
  const winner = lastLossPick?.market.picks[0]?.user.username;
  const suggestions = suggestBets(
    profile,
    {
      me: user.username,
      friends: [...new Set(groupmates.map((g) => g.user.username))],
      lastLoss: winner && lastLossPick ? { opponent: winner, title: lastLossPick.bet.title, category: lastLossPick.bet.category } : null,
      now,
    },
    max,
  );
  return { profile, suggestions };
}
