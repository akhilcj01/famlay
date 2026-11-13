/**
 * Turn Wrapped stats into story slides. Pure data so the same slides drive the in-app story
 * and the per-slide OG share images.
 */
import { CATEGORIES, isCategory } from "./categories";
import { formatAmericanDisplay } from "./odds/american";
import type { GroupWrappedStats, Highlight, Person, WrappedStats } from "./wrapped";

export type Tone = "yes" | "no" | "gold" | "ink";
export type Slide = { id: string; kicker: string; big: string; headline: string; sub: string; tone: Tone; emoji: string };

const pct = (p: number) => `${Math.round(p * 100)}%`;

/** A highlight with the settled amount and stake removed: what a share surface may know about it. */
export type PublicHighlight = Pick<Highlight, "title" | "slug" | "odds">;
/** Wrapped stats as share surfaces see them: records, counts, prices and streaks; never `net`. */
export type PublicWrappedStats = Omit<WrappedStats, "net" | "biggestWin" | "longestShot"> & { biggestWin: PublicHighlight | null; longestShot: PublicHighlight | null };
export type PublicGroupWrappedStats = Omit<GroupWrappedStats, "biggestUpset"> & { biggestUpset: (PublicHighlight & { user: Person }) | null };

const publicHighlight = (h: Highlight | PublicHighlight | null): PublicHighlight | null => (h ? { title: h.title, slug: h.slug, odds: h.odds } : null);

/**
 * Strip settled amounts before stats leave the data layer. Wrapped is a share surface for everyone,
 * the owner included (the story is built to be screenshotted and shared), so the slides, the RSC
 * payload and the OG images only ever see these.
 */
export function toPublicStats(s: WrappedStats | PublicWrappedStats): PublicWrappedStats {
  return {
    picks: s.picks,
    bets: s.bets,
    wins: s.wins,
    losses: s.losses,
    pushes: s.pushes,
    winPct: s.winPct,
    biggestWin: publicHighlight(s.biggestWin),
    longestShot: publicHighlight(s.longestShot),
    nemesis: s.nemesis,
    favoriteVictim: s.favoriteVictim,
    favoriteCategory: s.favoriteCategory,
    bestStreak: s.bestStreak,
    badges: s.badges,
  };
}

export function toPublicGroupStats(s: GroupWrappedStats | PublicGroupWrappedStats): PublicGroupWrappedStats {
  const u = s.biggestUpset;
  return {
    bets: s.bets,
    picks: s.picks,
    activeMembers: s.activeMembers,
    topWinner: s.topWinner,
    mostActive: s.mostActive,
    biggestUpset: u ? { title: u.title, slug: u.slug, odds: u.odds, user: u.user } : null,
    favoriteCategory: s.favoriteCategory,
    hottestRivalry: s.hottestRivalry,
  };
}

/**
 * Story slides for a user's Wrapped. No amounts for anyone (owner included): the biggest-win slide
 * shows the price it hit at and the outro shows the record.
 */
export function userSlides(stats: WrappedStats | PublicWrappedStats, who: string, periodLabel: string): Slide[] {
  const s = toPublicStats(stats);
  const out: Slide[] = [
    {
      id: "intro",
      kicker: `${periodLabel} · Callit Wrapped`,
      big: String(s.picks),
      headline: s.picks === 1 ? "call made" : "calls made",
      sub: s.picks ? `${who} took sides on ${s.bets} bet${s.bets === 1 ? "" : "s"}.` : `${who} hasn't made a call yet. Time to change that.`,
      tone: "ink",
      emoji: "📣",
    },
  ];
  if (s.wins + s.losses > 0)
    out.push({
      id: "record",
      kicker: "The record",
      big: `${s.wins}-${s.losses}`,
      headline: `${pct(s.winPct)} win rate`,
      sub: s.winPct >= 0.6 ? "Sharp. The group should be scared." : s.winPct >= 0.45 ? "Right around the money." : "The comeback starts now.",
      tone: s.winPct >= 0.5 ? "yes" : "no",
      emoji: s.winPct >= 0.5 ? "📈" : "📉",
    });
  if (s.biggestWin)
    out.push({
      id: "biggest",
      kicker: "Biggest win",
      big: formatAmericanDisplay(s.biggestWin.odds),
      headline: s.biggestWin.title,
      sub: "Called it and cashed.",
      tone: "yes",
      emoji: "💰",
    });
  if (s.longestShot && s.longestShot.odds >= 150 && s.longestShot.slug !== s.biggestWin?.slug)
    out.push({
      id: "longshot",
      kicker: "Longest shot that hit",
      big: formatAmericanDisplay(s.longestShot.odds),
      headline: s.longestShot.title,
      sub: "Nobody believed. You did.",
      tone: "gold",
      emoji: "🐶",
    });
  if (s.nemesis)
    out.push({
      id: "nemesis",
      kicker: "Your nemesis",
      big: `${s.nemesis.emoji} ${s.nemesis.username}`,
      headline: `${s.nemesis.wins}-${s.nemesis.losses} against them`,
      sub: s.favoriteVictim ? `Meanwhile you own ${s.favoriteVictim.username} (${s.favoriteVictim.wins}-${s.favoriteVictim.losses}).` : "Run it back.",
      tone: "no",
      emoji: "😤",
    });
  else if (s.favoriteVictim)
    out.push({
      id: "victim",
      kicker: "Favorite opponent",
      big: `${s.favoriteVictim.emoji} ${s.favoriteVictim.username}`,
      headline: `${s.favoriteVictim.wins}-${s.favoriteVictim.losses} against them`,
      sub: "They keep coming back for more.",
      tone: "yes",
      emoji: "😈",
    });
  if (s.favoriteCategory) {
    const c = s.favoriteCategory.category;
    const label = isCategory(c) ? CATEGORIES[c].label : c;
    out.push({
      id: "category",
      kicker: "Favorite thing to bet on",
      big: isCategory(c) ? CATEGORIES[c].icon : "✨",
      headline: label,
      sub: `${pct(s.favoriteCategory.share)} of your calls.`,
      tone: "ink",
      emoji: "",
    });
  }
  if (s.bestStreak >= 2)
    out.push({ id: "streak", kicker: "Best streak", big: `W${s.bestStreak}`, headline: "in a row", sub: s.bestStreak >= 5 ? "Unconscious." : "Heating up.", tone: "gold", emoji: "🔥" });
  if (s.badges.length)
    out.push({
      id: "badges",
      kicker: "Badges unlocked",
      big: s.badges
        .slice(0, 5)
        .map((b) => b.icon)
        .join(" "),
      headline: `${s.badges.length} badge${s.badges.length === 1 ? "" : "s"}`,
      sub: s.badges
        .slice(0, 3)
        .map((b) => b.name)
        .join(" · "),
      tone: "gold",
      emoji: "",
    });
  out.push({
    id: "outro",
    kicker: "The record",
    big: s.wins + s.losses ? `${s.wins}-${s.losses}` : "0-0",
    headline: "Call it. Lock it. Collect.",
    sub: "Make your own bets on Callit.",
    tone: s.wins >= s.losses ? "yes" : "no",
    emoji: "📒",
  });
  return out;
}

export function groupSlides(stats: GroupWrappedStats | PublicGroupWrappedStats, group: { name: string; emoji: string }, periodLabel: string): Slide[] {
  const s = toPublicGroupStats(stats);
  const out: Slide[] = [
    {
      id: "intro",
      kicker: `${periodLabel} · ${group.emoji} ${group.name}`,
      big: String(s.bets),
      headline: s.bets === 1 ? "bet called" : "bets called",
      sub: `${s.picks} picks from ${s.activeMembers} member${s.activeMembers === 1 ? "" : "s"}.`,
      tone: "ink",
      emoji: group.emoji,
    },
  ];
  if (s.topWinner)
    out.push({
      id: "champ",
      kicker: "Group champ",
      big: `${s.topWinner.emoji} ${s.topWinner.username}`,
      headline: `${s.topWinner.wins}-${s.topWinner.losses}`,
      sub: "Bow down.",
      tone: "gold",
      emoji: "👑",
    });
  if (s.mostActive)
    out.push({ id: "active", kicker: "Most action", big: `${s.mostActive.emoji} ${s.mostActive.username}`, headline: `${s.mostActive.picks} picks`, sub: "Never met a line they didn't like.", tone: "ink", emoji: "⚡" });
  if (s.biggestUpset)
    out.push({
      id: "upset",
      kicker: "Biggest upset",
      big: formatAmericanDisplay(s.biggestUpset.odds),
      headline: s.biggestUpset.title,
      sub: `${s.biggestUpset.user.emoji} ${s.biggestUpset.user.username} called it.`,
      tone: "yes",
      emoji: "🐶",
    });
  if (s.hottestRivalry)
    out.push({
      id: "rivalry",
      kicker: "Hottest rivalry",
      big: `${s.hottestRivalry.a.emoji} vs ${s.hottestRivalry.b.emoji}`,
      headline: `${s.hottestRivalry.a.username} vs ${s.hottestRivalry.b.username}`,
      sub: `${s.hottestRivalry.games} head-to-head calls.`,
      tone: "no",
      emoji: "⚔️",
    });
  if (s.favoriteCategory) {
    const c = s.favoriteCategory.category;
    out.push({
      id: "category",
      kicker: "What this group bets on",
      big: isCategory(c) ? CATEGORIES[c].icon : "✨",
      headline: isCategory(c) ? CATEGORIES[c].label : c,
      sub: `${pct(s.favoriteCategory.share)} of the group's bets.`,
      tone: "ink",
      emoji: "",
    });
  }
  out.push({ id: "outro", kicker: "Callit Wrapped", big: group.emoji, headline: group.name, sub: "Same time next year?", tone: "yes", emoji: "" });
  return out;
}
