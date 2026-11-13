import "server-only";
import { betCardData, loadBetPage } from "./bet-share-data";
import { prisma } from "./db";
import { getFeedForViewer } from "./feed";
import { loadSuggestions } from "./personalize";
import { profileView } from "./profile-data";
import { loadRivalryShare } from "./rivalry-load";
import { rivalry } from "./stats";
import { groupStory, userStory, wrappedCardData } from "./wrapped-data";

/**
 * Every public or share surface: pages anyone with a link can open, link-preview images, and the
 * JSON / event streams those pages call. tests/privacy-sweep.test.ts walks this list and fails on any
 * stake or settled amount ("$", "N meals", stakeAmount, Pick.net, IOU amounts) reaching a viewer who
 * isn't on the bet.
 *
 * TEAM RULE: a new public or share page (or OG image, or JSON a share page fetches) goes in this list.
 */

/** Who looks: nobody signed in, a signed-in user who is on none of the money bets, or the share's subject. */
export type ViewerKind = "anon" | "visitor" | "owner";

/** Ids the sweep seeds (tests/privacy-sweep.test.ts) and the URL builders read. */
export type SweepBet = { id: string; slug: string; shareToken: string };
export type SurfaceFixtures = {
  /** Settled MONEY bet in the group. */
  groupMoney: SweepBet;
  /** Settled MEALS bet in the group. */
  groupMeals: SweepBet;
  /** Settled MONEY bet with no group (shows in the visitor's feed via the owner). */
  loneMoney: SweepBet;
  /** OPEN MONEY bet with locked picks (invite landing, open board). */
  openMoney: SweepBet;
  /** The winner on every money / meals bet: the profile and Wrapped subject. */
  owner: { id: string; username: string };
  /** Signed in, not on any money / meals bet, not in the group; knows the owner from a points bet. */
  visitor: { id: string; username: string };
  group: { id: string; inviteCode: string };
  /** Public rivalry links (/r/[token]) between the owner and the rival, who played the money and meals bets. */
  rivalryLink: { token: string; revokedToken: string };
};

export type SurfaceKind = "page" | "image" | "json" | "sse";

export type PublicSurface = {
  id: string;
  /** App route pattern, for humans and the coverage check against the app directory. */
  route: string;
  kind: SurfaceKind;
  /** Concrete URLs (path + query) built from the seeded fixtures. */
  urls: (f: SurfaceFixtures) => string[];
  viewers: ViewerKind[];
  /**
   * What the surface renders from, loaded in-process: the OG card's text inputs (PNG bytes can't be
   * grepped) or the page's loader. Runs under plain `npm test`; return everything the surface shows.
   */
  data?: (f: SurfaceFixtures, viewer: ViewerKind) => Promise<unknown>;
  /** Text the HTML must contain for this viewer, so a 404 or a redirect can't pass the sweep vacuously. */
  marker?: (f: SurfaceFixtures, viewer: ViewerKind) => string | null;
};

const viewerId = (f: SurfaceFixtures, v: ViewerKind) => (v === "anon" ? null : v === "visitor" ? f.visitor.id : f.owner.id);
const allBets = (f: SurfaceFixtures) => [f.groupMoney, f.groupMeals, f.loneMoney, f.openMoney];
const TITLE = "Lefty vs Righty";
/** Wrapped decks are at most ~12 slides; the OG route clamps the index, so this covers every card. */
const CARD_SIZES = ["og", "square", "story"] as const;
const SLIDES = Array.from({ length: 12 }, (_, i) => i);

export const PUBLIC_SURFACES: PublicSurface[] = [
  {
    id: "bet-page",
    route: "/b/[slug]",
    kind: "page",
    urls: (f) => allBets(f).map((b) => `/b/${b.slug}`),
    viewers: ["anon", "visitor"],
    data: async (f) => Promise.all(allBets(f).map((b) => loadBetPage(prisma, b.slug))),
    marker: () => TITLE,
  },
  {
    id: "bet-invite",
    route: "/b/[slug]?s=[token]",
    kind: "page",
    // Settled -> "locked before you joined"; open -> the invite landing with the pick board.
    urls: (f) => allBets(f).map((b) => `/b/${b.slug}?s=${b.shareToken}&i=${encodeURIComponent(f.owner.username)}`),
    viewers: ["anon", "visitor"],
    data: async (f) => Promise.all(allBets(f).map((b) => loadBetPage(prisma, b.slug))),
    marker: () => TITLE,
  },
  {
    id: "bet-og",
    route: "/b/[slug]/og",
    kind: "image",
    urls: (f) => allBets(f).map((b) => `/b/${b.slug}/og`),
    viewers: ["anon"],
    data: async (f) => Promise.all(allBets(f).map((b) => betCardData(prisma, b.slug))),
  },
  {
    id: "site-og",
    route: "/opengraph-image",
    kind: "image",
    urls: () => ["/opengraph-image"],
    viewers: ["anon"],
    // Static art, no data.
  },
  {
    id: "profile",
    route: "/u/[username]",
    kind: "page",
    urls: (f) => [`/u/${encodeURIComponent(f.owner.username)}`],
    viewers: ["anon", "visitor"],
    data: async (f, v) => profileView(prisma, f.owner.username, viewerId(f, v)),
    marker: (f) => f.owner.username,
  },
  {
    id: "wrapped-user-share",
    route: "/wrapped/u/[username]",
    kind: "page",
    urls: (f) => [`/wrapped/u/${encodeURIComponent(f.owner.username)}?period=all`, `/wrapped/u/${encodeURIComponent(f.owner.username)}?period=all&slide=3`],
    viewers: ["anon", "visitor", "owner"],
    data: async (f) => userStory(f.owner.username, "all"),
    marker: (f) => f.owner.username,
  },
  {
    id: "wrapped-group-share",
    route: "/wrapped/g/[id]",
    kind: "page",
    urls: (f) => [`/wrapped/g/${f.group.id}?period=all`],
    viewers: ["anon", "visitor", "owner"],
    data: async (f) => groupStory(f.group.id, "all"),
    marker: () => "Sweep crew",
  },
  {
    id: "wrapped-in-app",
    route: "/wrapped",
    kind: "page",
    // The in-app story has a share button on every slide (and gets screenshotted): same rule.
    urls: () => ["/wrapped?period=all"],
    viewers: ["anon", "owner"],
    data: async (f) => userStory(f.owner.username, "all"),
    marker: (_f, v) => (v === "owner" ? "Callit Wrapped" : null),
  },
  {
    id: "group-wrapped-in-app",
    route: "/groups/[id]/wrapped",
    kind: "page",
    urls: (f) => [`/groups/${f.group.id}/wrapped?period=all`],
    viewers: ["anon", "visitor", "owner"],
    data: async (f) => groupStory(f.group.id, "all"),
    marker: (_f, v) => (v === "owner" ? "Group Wrapped" : null),
  },
  {
    id: "wrapped-og",
    route: "/api/og/wrapped",
    kind: "image",
    urls: (f) => [
      ...SLIDES.map((i) => `/api/og/wrapped?u=${encodeURIComponent(f.owner.username)}&period=all&slide=${i}`),
      ...SLIDES.map((i) => `/api/og/wrapped?g=${f.group.id}&period=all&slide=${i}`),
    ],
    viewers: ["anon"],
    data: async (f) =>
      Promise.all(
        ["u", "g"].flatMap((k) =>
          SLIDES.map((i) => wrappedCardData(new URLSearchParams({ [k]: k === "u" ? f.owner.username : f.group.id, period: "all", slide: String(i) }))),
        ),
      ),
  },
  {
    id: "feed",
    route: "/feed",
    kind: "page",
    urls: () => ["/feed"],
    viewers: ["anon", "visitor"],
    data: async (f, v) => (v === "anon" ? null : getFeedForViewer(f.visitor.id, { take: 60 })),
    marker: (_f, v) => (v === "visitor" ? "Activity" : null),
  },
  {
    id: "home-activity",
    route: "/",
    kind: "page",
    urls: () => ["/"],
    viewers: ["anon", "visitor"],
    data: async (f, v) => (v === "anon" ? null : getFeedForViewer(f.visitor.id, { take: 6 })),
    marker: (_f, v) => (v === "visitor" ? "Live activity" : null),
  },
  {
    id: "group-invite",
    route: "/join/[code]",
    kind: "page",
    urls: (f) => [`/join/${f.group.inviteCode}`],
    viewers: ["anon", "visitor"],
    marker: () => "Sweep crew",
  },
  {
    id: "group-page",
    route: "/groups/[id]",
    kind: "page",
    // Non-members bounce to the invite; the bounce must not carry the board.
    urls: (f) => [`/groups/${f.group.id}`],
    viewers: ["anon", "visitor"],
  },
  {
    id: "rivalry",
    route: "/rivals/[id]",
    kind: "page",
    // A visitor opening the owner's rivalry sees only their own head-to-head (none with money).
    urls: (f) => [`/rivals/${f.owner.id}`],
    viewers: ["anon", "visitor"],
    data: async (f, v) => (v === "visitor" ? rivalry(prisma, f.visitor.id, f.owner.id) : null),
  },
  {
    id: "rivalry-link",
    route: "/r/[token]",
    kind: "page",
    // Revocable public rivalry link. The owner is a participant (gets Share), the others are strangers.
    urls: (f) => [`/r/${f.rivalryLink.token}`],
    viewers: ["anon", "visitor", "owner"],
    data: async (f) => loadRivalryShare(prisma, f.rivalryLink.token, "https://callit.app"),
    marker: (f) => f.owner.username,
  },
  {
    id: "rivalry-link-card",
    route: "/r/[token]/card",
    kind: "image",
    urls: (f) => CARD_SIZES.map((size) => `/r/${f.rivalryLink.token}/card?size=${size}&v=1`),
    viewers: ["anon"],
    data: async (f) => (await loadRivalryShare(prisma, f.rivalryLink.token, "https://callit.app"))?.view ?? null,
  },
  {
    id: "live-events",
    route: "/api/live",
    kind: "sse",
    urls: (f) => [...allBets(f).map((b) => `/api/live?topic=bet:${b.slug}`), "/api/live?topic=feed", `/api/live?topic=group:${f.group.id}`],
    viewers: ["anon", "visitor"],
  },
  {
    id: "suggestions-api",
    route: "/api/suggestions",
    kind: "json",
    urls: () => ["/api/suggestions"],
    viewers: ["anon", "visitor"],
    data: async (f, v) => (v === "visitor" ? loadSuggestions(prisma, f.visitor, 4) : null),
  },
];
