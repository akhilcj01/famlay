import {
  ArrowCounterClockwiseIcon,
  ArrowsLeftRightIcon,
  CheckCircleIcon,
  CheckIcon,
  FlagIcon,
  LockSimpleIcon,
  MedalIcon,
  PencilSimpleLineIcon,
  PencilSimpleSlashIcon,
  PlusCircleIcon,
  ScalesIcon,
  UserPlusIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/ssr";
import type { Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { Fragment } from "react";
import { Monogram } from "@/components/market/Monogram";
import { prisma } from "@/lib/db";
import { collapseJoins, stripEmoji, joinedCount, joinedNames, ledgerText, ODDS_TOKEN, type LedgerRow } from "@/lib/ledger-view";
import { canSeeAmounts } from "@/lib/market-view";
import { timeAgo } from "@/lib/util";

export type ActivityItem = {
  id: string;
  type: string;
  text: string;
  createdAt: Date;
  user: { id: string; username: string };
  bet?: { slug: string; title: string; creatorId: string; groupId: string | null } | null;
  group?: { id: string } | null;
};

/** One muted 16px glyph per verb (§2.4: Phosphor only, no emoji). */
const GLYPH: Record<string, Icon> = {
  PICK: LockSimpleIcon,
  SETTLED: ScalesIcon,
  BET_CREATED: PlusCircleIcon,
  STAKE_SWITCHED: ArrowsLeftRightIcon,
  JOINED: UserPlusIcon,
  GROUP_JOINED: UserPlusIcon,
  GROUP_CREATED: UsersThreeIcon,
  LINE_ADDED: PencilSimpleLineIcon,
  LINE_PROPOSED: PencilSimpleLineIcon,
  LINE_WITHDRAWN: PencilSimpleSlashIcon,
  PROPOSAL: ScalesIcon,
  VOTE: CheckIcon,
  DISPUTE: FlagIcon,
  PAID: CheckCircleIcon,
  UNPAID: ArrowCounterClockwiseIcon,
  BADGE: MedalIcon,
};

/** Bets on which `viewerId` may see amounts (§4.6): creator, picker, or a member of the bet's group. */
async function insiderBets(viewerId: string | null | undefined, items: ActivityItem[]): Promise<Set<string>> {
  const bets = new Map<string, NonNullable<ActivityItem["bet"]>>();
  for (const a of items) if (a.bet) bets.set(a.bet.slug, a.bet);
  if (!viewerId || !bets.size) return new Set();
  const slugs = [...bets.keys()];
  const groupIds = [...new Set([...bets.values()].map((b) => b.groupId).filter((g): g is string => !!g))];
  const [picked, member] = await Promise.all([
    prisma.pick.findMany({ where: { userId: viewerId, bet: { slug: { in: slugs } } }, select: { bet: { select: { slug: true } } } }),
    groupIds.length ? prisma.groupMember.findMany({ where: { userId: viewerId, groupId: { in: groupIds } }, select: { groupId: true } }) : Promise.resolve([]),
  ]);
  const pickedSlugs = new Set(picked.map((p) => p.bet.slug));
  const groups = new Set(member.map((m) => m.groupId));
  return new Set(
    [...bets.values()]
      .filter((b) => canSeeAmounts({ viewerId, creatorId: b.creatorId, pickerIds: pickedSlugs.has(b.slug) ? [viewerId] : [], groupMember: !!b.groupId && groups.has(b.groupId) }))
      .map((b) => b.slug),
  );
}

/** Odds inside a sentence set in tabular mono (§4.13), the rest as text. */
function Verb({ text }: { text: string }) {
  const parts = text.split(ODDS_TOKEN);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="num-mono text-[13px] text-ink">
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

function hrefFor(a: ActivityItem): string {
  if (a.bet) return `/b/${a.bet.slug}`;
  if (a.group) return `/groups/${a.group.id}`;
  const u = `/u/${encodeURIComponent(a.user.username)}`;
  return a.type === "BADGE" ? `${u}#badges` : u;
}

function Time({ at, type }: { at: Date; type: string }) {
  const Glyph = GLYPH[type];
  return (
    <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-ink-3">
      {Glyph && <Glyph size={16} aria-hidden />}
      <time dateTime={at.toISOString()} className="num-mono text-[12px] leading-5">
        {timeAgo(at)}
      </time>
    </span>
  );
}

/**
 * The Venmo-style ledger (DIRECTION §3.4, §4.13). One surface, hairline dividers. Each row: a
 * monogram, the actor in ink 500, the verb in ink-2 with odds in tabular mono, the bet title as a
 * link on its own line, and the relative time in mono on the right. Runs of consecutive joins
 * collapse into one row. Amounts only where the viewer is in the bet (§4.6).
 */
export async function ActivityList({ items, viewerId, empty = "Nothing on the ledger yet." }: { items: ActivityItem[]; viewerId?: string | null; empty?: string }) {
  if (!items.length)
    return (
      <div className="raised rounded-[14px] border border-line bg-surface-1 px-4 py-6">
        <p className="text-body text-ink-2">{empty}</p>
        <Link href="/new" className="mt-2 inline-flex min-h-11 items-center text-label font-semibold text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink">
          Call a bet
        </Link>
      </div>
    );
  const insiders = await insiderBets(viewerId, items);
  const rows = collapseJoins(items);
  return (
    <ul className="raised divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1">
      {rows.map((r) => (
        <li key={r.kind === "one" ? r.item.id : r.id}>{r.kind === "one" ? <OneRow a={r.item} amounts={!r.item.bet || insiders.has(r.item.bet.slug)} /> : <JoinedRow run={r} />}</li>
      ))}
    </ul>
  );
}

function OneRow({ a, amounts }: { a: ActivityItem; amounts: boolean }) {
  const verb = ledgerText(a.text, { betTitle: a.bet?.title, amounts, type: a.type });
  const href = hrefFor(a);
  return (
    <div className="group relative flex items-start gap-3 px-4 py-3 transition-colors duration-[var(--dur-1)] hover:bg-surface-2">
      <Monogram id={a.user.id} name={a.user.username} size={32} />
      <div className="min-w-0 flex-1">
        <p className="text-[14px] leading-5 text-ink-2">
          {/* The whole row is one link (stretched); the bet title below is the visible link text. */}
          <Link href={href} className="font-medium text-ink after:absolute after:inset-0 after:content-['']">
            {a.user.username}
          </Link>{" "}
          <Verb text={verb} />
        </p>
        {a.bet && <p className="mt-0.5 truncate text-label text-ink-2 underline decoration-transparent underline-offset-2 group-hover:decoration-line-strong">{stripEmoji(a.bet.title)}</p>}
      </div>
      <Time at={a.createdAt} type={a.type} />
    </div>
  );
}

function JoinedRow({ run }: { run: Extract<LedgerRow<ActivityItem>, { kind: "joined" }> }) {
  const people = [...new Map(run.items.map((i) => [i.user.id, i.user])).values()];
  const n = joinedCount(run.items);
  const first = run.items[0];
  return (
    <div className="relative flex items-start gap-3 px-4 py-3 transition-colors duration-[var(--dur-1)] hover:bg-surface-2">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-surface-2 text-ink-2" aria-hidden>
        <UserPlusIcon size={16} />
      </span>
      <p className="min-w-0 flex-1 text-[14px] leading-5 text-ink-2">
        <Link href={hrefFor(first)} className="font-medium text-ink after:absolute after:inset-0 after:content-['']">
          {n} {n === 1 ? "person" : "people"}
        </Link>{" "}
        {run.verb} <span className="text-ink-3">·</span> {joinedNames(people.map((p) => p.username))}
      </p>
      <Time at={run.createdAt} type="" />
    </div>
  );
}

export const activityInclude = {
  user: { select: { id: true, username: true } },
  bet: { select: { slug: true, title: true, creatorId: true, groupId: true } },
  group: { select: { id: true } },
};
