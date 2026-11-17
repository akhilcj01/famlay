/**
 * Home: a stack of ledgers (DIRECTION §3.2, §4.14). One row per friend and per group, built from
 * plain data so it can be tested without a database. The loader at the bottom is the only part that
 * touches Prisma.
 *
 * Rules:
 * - Friend record: head-to-head games (lib/stats.ts headToHeadGames: same market, opposite sides).
 * - Friend net: Transfer rows between you two, by stake type, paid or not (the season net; paying an
 *   IOU never changes it). Open IOUs: unpaid money/meals/cents transfers, which float the row.
 * - Group record and place: your picks on the group's bets (summarizePicks), ranked like
 *   groupLeaderboard (compareStandings: record, win %, points, wins, name). Group net: your own picks' net only.
 * - Privacy: only transfers the viewer is a party to and only the viewer's own pick nets ever feed
 *   an amount. Other members' picks feed records and places, never numbers with units.
 */
import type { PrismaClient } from "@prisma/client";
import { formatStake, isCountStake, isIouStake, STAKE_TYPES } from "./stakes";
import { compareStandings, headToHeadGames, headToHeadStreak, pointsOf, summarizePicks, type H2HStreak } from "./stats";

// ---------- Input ----------

export type HLUser = { id: string; username: string };
export type HLPick = {
  userId: string;
  betId: string;
  marketId: string;
  outcomeId: string;
  result: string;
  net: number;
  createdAt: Date;
  settledAt: Date | null;
  stakeType: string;
  groupId: string | null;
};
export type HLTransfer = { fromId: string; toId: string; amount: number; stakeType: string; paidAt: Date | null; createdAt: Date };
export type HLGroup = { id: string; name: string; iconKey?: string | null; members: HLUser[]; openBets: number; lastActivityAt: Date | null };
export type HomeLedgerInput = { viewerId: string; users: HLUser[]; picks: HLPick[]; transfers: HLTransfer[]; groups: HLGroup[] };

// ---------- Output ----------

export type Tone = "up" | "down" | "even";
/** One stake type's net: "+40 pts", "+$19.36", "−1 meal", "+41¢", "+2 favors" (U+2212 minus). Custom stakes are counted, never named. */
export type NetLine = { stakeType: string; amount: number; text: string; tone: Tone };
export type Record3 = { wins: number; losses: number; pushes: number };

export type LedgerRow = {
  kind: "friend" | "group";
  id: string;
  name: string;
  /** group only: the group mark (lib/group-icons.ts) */
  iconKey?: string | null;
  /** "vs TJ" or the group name */
  title: string;
  href: string;
  record: Record3;
  /** "5-3", or "6-1-1" once there's a push */
  recordText: string;
  /** group only: 1-based place among members, and how many members */
  place: number | null;
  of: number | null;
  /** "You lead" / "TJ leads" / "All square" / "No results yet" (friend), "1st of 4" / "4 members" (group) */
  standing: string;
  tone: Tone;
  /** net by stake type, Bragging first; empty when nothing numeric has moved */
  nets: NetLine[];
  /** open head-to-head games (friend) or open bets in the group */
  open: number;
  streak: H2HStreak | null;
  /** your wins as a share of decided games (0..1); null before anything is decided */
  share: number | null;
  /** open IOUs between you (friend rows only: an IOU is always between two people) */
  owed: { count: number; theyOwe: NetLine[]; youOwe: NetLine[] } | null;
  lastActivityAt: Date | null;
};

// ---------- Formatting ----------

const EPS = 0.005;

/** Signed net in its unit. Meals are whole units; a meal net that rounds to 0 is no net at all. */
export function netLine(stakeType: string, amount: number): NetLine | null {
  const v = isCountStake(stakeType) ? Math.round(amount) : stakeType === "POINTS" || stakeType === "CENTS" ? Math.round(amount) : amount;
  if (Math.abs(v) < EPS) return null;
  return { stakeType, amount: v, text: formatStake(v, stakeType, true), tone: v > 0 ? "up" : "down" };
}

/** Unsigned amount for prose ("TJ owes you 1 meal"). */
const owedLine = (stakeType: string, amount: number): NetLine | null => {
  const l = netLine(stakeType, amount);
  return l && { ...l, text: formatStake(Math.abs(l.amount), stakeType) };
};

/** W-L, or W-L-T when a push exists (§2.1: ties are pushes). */
export function recordText(r: Record3): string {
  return r.pushes ? `${r.wins}-${r.losses}-${r.pushes}` : `${r.wins}-${r.losses}`;
}

export function ordinal(n: number): string {
  const s = n % 100 >= 11 && n % 100 <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
  return `${n}${s}`;
}

const order = (t: string) => {
  const i = STAKE_TYPES.indexOf(t as (typeof STAKE_TYPES)[number]);
  return i < 0 ? 99 : i;
};

function nets(by: Map<string, number>): NetLine[] {
  return [...by.entries()]
    .sort((a, b) => order(a[0]) - order(b[0]))
    .map(([t, v]) => netLine(t, v))
    .filter((x): x is NetLine => !!x);
}

const later = (a: Date | null, b: Date | null) => (!a ? b : !b ? a : a > b ? a : b);
const share = (r: Record3) => (r.wins + r.losses ? r.wins / (r.wins + r.losses) : null);

// ---------- Rows ----------

function friendRows(input: HomeLedgerInput): LedgerRow[] {
  const { viewerId: me } = input;
  const names = new Map(input.users.map((u) => [u.id, u.username]));
  const games = headToHeadGames(me, input.picks);
  type Acc = { games: typeof games; net: Map<string, number>; theyOwe: Map<string, number>; youOwe: Map<string, number>; iouCount: number; last: Date | null };
  const acc = new Map<string, Acc>();
  const get = (id: string) => {
    let a = acc.get(id);
    if (!a) acc.set(id, (a = { games: [], net: new Map(), theyOwe: new Map(), youOwe: new Map(), iouCount: 0, last: null }));
    return a;
  };
  for (const g of games) {
    const a = get(g.opponentId);
    a.games.push(g);
    a.last = later(a.last, g.at);
  }
  for (const t of input.transfers) {
    // Privacy: a transfer between two other people never reaches the viewer's ledger.
    if (t.fromId !== me && t.toId !== me) continue;
    const other = t.fromId === me ? t.toId : t.fromId;
    if (other === me) continue;
    const a = get(other);
    const signed = t.toId === me ? t.amount : -t.amount;
    a.net.set(t.stakeType, (a.net.get(t.stakeType) ?? 0) + signed);
    a.last = later(a.last, later(t.createdAt, t.paidAt));
    if (!t.paidAt && isIouStake(t.stakeType)) {
      a.iouCount++;
      const m = signed > 0 ? a.theyOwe : a.youOwe;
      m.set(t.stakeType, (m.get(t.stakeType) ?? 0) + Math.abs(t.amount));
    }
  }

  const rows: LedgerRow[] = [];
  for (const [id, a] of acc) {
    const name = names.get(id);
    if (!name) continue;
    const decided = a.games.filter((g): g is typeof g & { result: "W" | "L" | "P" } => g.result !== null);
    const record = {
      wins: decided.filter((g) => g.result === "W").length,
      losses: decided.filter((g) => g.result === "L").length,
      pushes: decided.filter((g) => g.result === "P").length,
    };
    const tone: Tone = record.wins > record.losses ? "up" : record.wins < record.losses ? "down" : "even";
    const theyOwe = [...a.theyOwe].sort((x, y) => order(x[0]) - order(y[0])).map(([t, v]) => owedLine(t, v)).filter((x): x is NetLine => !!x);
    const youOwe = [...a.youOwe].sort((x, y) => order(x[0]) - order(y[0])).map(([t, v]) => owedLine(t, v)).filter((x): x is NetLine => !!x);
    rows.push({
      kind: "friend",
      id,
      name,
      title: `vs ${name}`,
      href: `/rivals/${id}`,
      record,
      recordText: recordText(record),
      place: null,
      of: null,
      standing: !decided.length ? "No results yet" : tone === "up" ? "You lead" : tone === "down" ? `${name} leads` : "All square",
      tone,
      nets: nets(a.net),
      open: new Set(a.games.filter((g) => g.result === null).map((g) => g.marketId)).size,
      streak: headToHeadStreak(decided),
      share: share(record),
      owed: a.iouCount && (theyOwe.length || youOwe.length) ? { count: a.iouCount, theyOwe, youOwe } : null,
      lastActivityAt: a.last,
    });
  }
  return rows;
}

function groupRows(input: HomeLedgerInput): LedgerRow[] {
  const { viewerId: me } = input;
  return input.groups.map((g) => {
    const picks = input.picks.filter((p) => p.groupId === g.id);
    const toRec = (userId: string) =>
      summarizePicks(picks.filter((p) => p.userId === userId).map((p) => ({ result: p.result, net: p.net, settledAt: p.settledAt, createdAt: p.createdAt, bet: { stakeType: p.stakeType } })));
    const board = g.members
      .map((m) => ({ m, r: toRec(m.id), points: pointsOf(picks.filter((p) => p.userId === m.id)) }))
      .sort((a, b) => compareStandings({ ...a.r, points: a.points, user: a.m }, { ...b.r, points: b.points, user: b.m }));
    const idx = board.findIndex((x) => x.m.id === me);
    const mine = idx >= 0 ? board[idx].r : toRec(me);
    const record = { wins: mine.wins, losses: mine.losses, pushes: mine.pushes };
    const place = idx >= 0 ? idx + 1 : null;
    const of = g.members.length;
    // Net: only the viewer's own picks (privacy: never another member's numbers).
    const net = new Map<string, number>();
    for (const [t, v] of Object.entries(mine.net)) if (v) net.set(t, v);
    const last = picks.reduce<Date | null>((d, p) => later(d, later(p.createdAt, p.settledAt)), g.lastActivityAt);
    const anyDecided = board.some((x) => x.r.wins + x.r.losses > 0);
    const tone: Tone = !anyDecided || place == null ? "even" : place === 1 ? "up" : place === of ? "down" : "even";
    return {
      kind: "group" as const,
      id: g.id,
      name: g.name,
      iconKey: g.iconKey ?? null,
      title: g.name,
      href: `/groups/${g.id}`,
      record,
      recordText: recordText(record),
      place: anyDecided ? place : null,
      of,
      standing: anyDecided && place ? `${ordinal(place)} of ${of}` : `${of} ${of === 1 ? "member" : "members"}`,
      tone,
      nets: nets(net),
      open: g.openBets,
      streak: mine.streak.type ? { kind: mine.streak.type, count: mine.streak.count } : null,
      share: share(record),
      owed: null,
      lastActivityAt: last,
    };
  });
}

/**
 * Every ledger row for the viewer, sorted: rows with open IOUs first (so "Settle up" is never buried),
 * then most recent activity, then name.
 */
export function homeLedgers(input: HomeLedgerInput): LedgerRow[] {
  const rows = [...friendRows(input), ...groupRows(input)];
  const t = (r: LedgerRow) => r.lastActivityAt?.getTime() ?? 0;
  return rows.sort((a, b) => Number(!!b.owed) - Number(!!a.owed) || t(b) - t(a) || a.name.localeCompare(b.name));
}

/** Desktop right rail: friends ranked by your record against them (win %, then wins, then name). Decided games only. */
export function rivalBoard(rows: LedgerRow[], max = 5): { id: string; name: string; href: string; recordText: string; pct: number }[] {
  return rows
    .filter((r) => r.kind === "friend" && r.share != null)
    .sort((a, b) => b.share! - a.share! || b.record.wins - a.record.wins || a.name.localeCompare(b.name))
    .slice(0, max)
    .map((r) => ({ id: r.id, name: r.name, href: r.href, recordText: r.recordText, pct: Math.round(r.share! * 100) }));
}

/** The one-line season strip: "You 7-3 · W-3 · +40 pts". Streaks under 2 aren't a streak. */
export function seasonLine(rec: { wins: number; losses: number; pushes: number; streak: { type: "W" | "L" | null; count: number }; net: Record<string, number | undefined> }): {
  record: string;
  streak: string | null;
  streakKind: "W" | "L" | null;
  nets: NetLine[];
} {
  const by = new Map<string, number>();
  for (const [t, v] of Object.entries(rec.net)) if (v) by.set(t, v);
  const s = rec.streak.type && rec.streak.count >= 2 ? `${rec.streak.type}-${rec.streak.count}` : null;
  return { record: recordText(rec), streak: s, streakKind: s ? rec.streak.type : null, nets: nets(by) };
}

// ---------- Loader ----------

/** Reads everything homeLedgers() needs for one viewer. */
export async function loadHomeLedgers(db: PrismaClient, viewerId: string): Promise<LedgerRow[]> {
  const [memberships, mine] = await Promise.all([
    db.groupMember.findMany({
      where: { userId: viewerId },
      select: { group: { select: { id: true, name: true, iconKey: true, createdAt: true, members: { select: { user: { select: { id: true, username: true } } } } } } },
    }),
    db.pick.findMany({ where: { userId: viewerId }, select: { marketId: true } }),
  ]);
  const groupIds = memberships.map((m) => m.group.id);
  const [picks, transfers, groupBets] = await Promise.all([
    db.pick.findMany({
      where: { OR: [{ marketId: { in: [...new Set(mine.map((p) => p.marketId))] } }, { bet: { groupId: { in: groupIds } } }] },
      select: {
        userId: true,
        betId: true,
        marketId: true,
        outcomeId: true,
        result: true,
        net: true,
        createdAt: true,
        settledAt: true,
        user: { select: { id: true, username: true } },
        bet: { select: { stakeType: true, groupId: true } },
      },
    }),
    db.transfer.findMany({
      where: { OR: [{ fromId: viewerId }, { toId: viewerId }] },
      select: { fromId: true, toId: true, amount: true, stakeType: true, paidAt: true, createdAt: true, from: { select: { id: true, username: true } }, to: { select: { id: true, username: true } } },
    }),
    groupIds.length ? db.bet.findMany({ where: { groupId: { in: groupIds } }, select: { groupId: true, status: true, createdAt: true, settledAt: true } }) : Promise.resolve([]),
  ]);
  const users = new Map<string, HLUser>();
  for (const p of picks) users.set(p.user.id, p.user);
  for (const t of transfers) (users.set(t.from.id, t.from), users.set(t.to.id, t.to));
  for (const m of memberships) for (const x of m.group.members) users.set(x.user.id, x.user);
  return homeLedgers({
    viewerId,
    users: [...users.values()],
    picks: picks.map((p) => ({ ...p, stakeType: p.bet.stakeType, groupId: p.bet.groupId })),
    transfers,
    groups: memberships.map(({ group: g }) => {
      const bets = groupBets.filter((b) => b.groupId === g.id);
      return {
        id: g.id,
        name: g.name,
        iconKey: g.iconKey,
        members: g.members.map((m) => m.user),
        openBets: bets.filter((b) => b.status === "OPEN").length,
        lastActivityAt: bets.reduce<Date | null>((d, b) => later(d, later(b.createdAt, b.settledAt)), g.createdAt),
      };
    }),
  });
}
