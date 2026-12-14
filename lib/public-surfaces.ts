import "server-only";
import { betCardData, loadBetPage } from "./bet-share-data";
import { prisma } from "./db";
import { getFeedForViewer } from "./feed";
import { loadHomeLedgers, rivalBoard } from "./home-ledgers";
import { loadSuggestions } from "./personalize";
import { profileView } from "./profile-data";
import { loadRivalryShare } from "./rivalry-load";
import { groupLeaderboard, rivalry } from "./stats";
import { groupStory, userStory, wrappedCardData } from "./wrapped-data";

/**
 * Every public or share surface: pages anyone with a link can open, link-preview images, and the
 * JSON / event streams those pages call. tests/privacy-sweep.test.ts walks this list and fails on any
 * stake or settled amount ("$", "N meals", "N favors", stakeAmount, Pick.net, IOU amounts) or a custom
 * stake's text (Bet.stakeLabel) reaching a viewer who isn't on the bet.
 *
 * TEAM RULE: a new public or share page (or OG image, or JSON a share page fetches) goes in this list.
 * So does every leaderboard (group standings, home rail standings): those show no amounts to ANY
 * viewer, the group's own members and the viewer's own row included.
 *
 * NOT listed, on purpose: POST /api/voice-bet and POST /api/transcribe (like /api/parse and
 * /api/odds). They answer 401 without a session, are never linked or shared, and return only what
 * the caller just said (a parse or a transcript): no bet, stake or amount of anyone else's.
 */

/**
 * Who looks: nobody signed in, a signed-in user who is on none of the money bets, a member of the
 * bet's group who is on none of its money / meals bets' sides (and created one only to referee it),
 * or the share's subject (on every bet).
 */
export type ViewerKind = "anon" | "visitor" | "member" | "owner";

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
  /**
   * Settled MONEY bet in the group that the MEMBER created and settled but isn't a side of (no pick,
   * not a named participant): the organizer / referee. Owner and rival picked. P1 3f37507: its
   * creator sees no amounts.
   */
  refMoney: SweepBet;
  /** Settled CUSTOM-stake bet in the group ("loser owes <label>"): the label is stake information. */
  groupCustom: SweepBet;
  /** OPEN CUSTOM-stake bet with locked picks, no group (invite landing, open board). */
  openCustom: SweepBet;
  /** Settled CUSTOM-stake bet in the group that the MEMBER organized without being a side (referee). */
  refCustom: SweepBet;
  /** The winner on every money / meals bet: the profile and Wrapped subject. */
  owner: { id: string; username: string };
  /** Signed in, not on any money / meals bet, not in the group; knows the owner from a points bet. */
  visitor: { id: string; username: string };
  /** In the group, on none of its money / meals bets' sides: no pick, never named; only refMoney's organizer. */
  member: { id: string; username: string };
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
  /**
   * For these viewers the server check scans only one part of the page (the rest may rightly show
   * them their own amounts): the element carrying `html` (an attribute, e.g. data-surface="x") and,
   * when set, the RSC flight value of the client prop `rsc`. The region must be present.
   */
  region?: { viewers: ViewerKind[]; html: string; rsc?: string };
};

const viewerId = (f: SurfaceFixtures, v: ViewerKind) => (v === "anon" ? null : f[v].id);
const allBets = (f: SurfaceFixtures) => [f.groupMoney, f.groupMeals, f.loneMoney, f.openMoney, f.refMoney, f.groupCustom, f.openCustom, f.refCustom];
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
    // The member sees the group bets (sides, prices) but none of their amounts: they're not in them.
    viewers: ["anon", "visitor", "member"],
    data: async (f) => Promise.all(allBets(f).map((b) => loadBetPage(prisma, b.slug))),
    marker: () => TITLE,
  },
  {
    id: "bet-invite",
    route: "/b/[slug]?s=[token]",
    kind: "page",
    // Settled -> "locked before you joined"; open -> the invite landing with the pick board.
    urls: (f) => allBets(f).map((b) => `/b/${b.slug}?s=${b.shareToken}&i=${encodeURIComponent(f.owner.username)}`),
    // The member sees the group bets (sides, prices) but none of their amounts: they're not in them.
    viewers: ["anon", "visitor", "member"],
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
    viewers: ["anon", "visitor", "member"],
    data: async (f, v) => profileView(prisma, f.owner.username, viewerId(f, v)),
    marker: (f) => f.owner.username,
  },
  {
    id: "wrapped-user-share",
    route: "/wrapped/u/[username]",
    kind: "page",
    urls: (f) => [`/wrapped/u/${encodeURIComponent(f.owner.username)}?period=all`, `/wrapped/u/${encodeURIComponent(f.owner.username)}?period=all&slide=3`],
    viewers: ["anon", "visitor", "member", "owner"],
    data: async (f) => userStory(f.owner.username, "all"),
    marker: (f) => f.owner.username,
  },
  {
    id: "wrapped-group-share",
    route: "/wrapped/g/[id]",
    kind: "page",
    urls: (f) => [`/wrapped/g/${f.group.id}?period=all`],
    viewers: ["anon", "visitor", "member", "owner"],
    data: async (f) => groupStory(f.group.id, "all"),
    marker: () => "Sweep crew",
  },
  {
    id: "wrapped-in-app",
    route: "/wrapped",
    kind: "page",
    // The in-app story has a share button on every slide (and gets screenshotted): same rule.
    urls: () => ["/wrapped?period=all"],
    viewers: ["anon", "member", "owner"],
    data: async (f, v) => userStory((v === "member" ? f.member : f.owner).username, "all"),
    marker: (_f, v) => (v === "anon" ? null : "Famlay Wrapped"),
  },
  {
    id: "group-wrapped-in-app",
    route: "/groups/[id]/wrapped",
    kind: "page",
    urls: (f) => [`/groups/${f.group.id}/wrapped?period=all`],
    viewers: ["anon", "visitor", "member", "owner"],
    data: async (f) => groupStory(f.group.id, "all"),
    marker: (_f, v) => (v === "owner" || v === "member" ? "Group Wrapped" : null),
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
    // The member's feed holds every group bet's rows, amounts stripped (getFeedForViewer redacts).
    viewers: ["anon", "visitor", "member"],
    data: async (f, v) => (v === "anon" ? null : getFeedForViewer(viewerId(f, v)!, { take: 60 })),
    marker: (_f, v) => (v === "anon" ? null : "Activity"),
  },
  {
    id: "home-activity",
    route: "/",
    kind: "page",
    urls: () => ["/"],
    // Home for the member: their ledgers (group row: their own picks only), rail and live activity.
    viewers: ["anon", "visitor", "member"],
    data: async (f, v) => (v === "anon" ? null : { feed: await getFeedForViewer(viewerId(f, v)!, { take: 6 }), ledgers: await loadHomeLedgers(prisma, viewerId(f, v)!) }),
    marker: (_f, v) => (v === "anon" ? null : "Live activity"),
  },
  {
    id: "group-invite",
    route: "/join/[code]",
    kind: "page",
    urls: (f) => [`/join/${f.group.inviteCode}`],
    viewers: ["anon", "visitor", "member"],
    marker: () => "Sweep crew",
  },
  {
    id: "group-page",
    route: "/groups/[id]",
    kind: "page",
    // Non-members bounce to the invite; the bounce must not carry the board. The member gets the
    // whole page (board, open bets, history, group activity) with no amount from any bet.
    urls: (f) => [`/groups/${f.group.id}`],
    viewers: ["anon", "visitor", "member"],
    marker: (_f, v) => (v === "member" ? "Sweep crew" : null),
  },
  {
    id: "group-leaderboard",
    route: "/groups/[id]",
    kind: "page",
    // Standings show records and points only, to everyone. The owner (on every bet) is scanned on the
    // board alone: the rest of their page may rightly show their own amounts.
    urls: (f) => [`/groups/${f.group.id}`],
    viewers: ["anon", "visitor", "member", "owner"],
    data: async (f) => groupLeaderboard(prisma, f.group.id),
    marker: (_f, v) => (v === "member" || v === "owner" ? "Leaderboard" : null),
    region: { viewers: ["owner"], html: 'data-surface="leaderboard"', rsc: "rows" },
  },
  {
    id: "home-standings",
    route: "/",
    kind: "page",
    // Home rail "Rival standings" and each group ledger's place ("2nd of 3"): records, never amounts.
    urls: () => ["/"],
    viewers: ["visitor", "member", "owner"],
    data: async (f, v) => {
      const rows = await loadHomeLedgers(prisma, viewerId(f, v)!);
      return { rivals: rivalBoard(rows), groups: rows.filter((r) => r.kind === "group").map((r) => ({ name: r.name, record: r.recordText, place: r.place, of: r.of, standing: r.standing })) };
    },
    region: { viewers: ["owner"], html: 'data-surface="rival-standings"' },
  },
  {
    id: "rivalry",
    route: "/rivals/[id]",
    kind: "page",
    // A visitor or group member opening the owner's rivalry sees only their own head-to-head (none with money).
    urls: (f) => [`/rivals/${f.owner.id}`],
    viewers: ["anon", "visitor", "member"],
    data: async (f, v) => (v === "anon" ? null : rivalry(prisma, viewerId(f, v)!, f.owner.id)),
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
    kind: "json",
    urls: (f) => [...allBets(f).map((b) => `/api/live?topic=bet:${b.slug}`), "/api/live?topic=feed", `/api/live?topic=group:${f.group.id}`],
    viewers: ["anon", "visitor", "member"],
  },
  {
    id: "suggestions-api",
    route: "/api/suggestions",
    kind: "json",
    urls: () => ["/api/suggestions"],
    viewers: ["anon", "visitor", "member"],
    data: async (f, v) => (v === "anon" ? null : loadSuggestions(prisma, v === "member" ? f.member : f.visitor, 4)),
  },
];
