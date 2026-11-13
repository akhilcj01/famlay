import Link from "next/link";
import type { ReactNode } from "react";
import { AvatarStack } from "@/components/market/Monogram";
import { categoryText, fmtImplied, fmtOdds, fmtSideLabel, leadingIndex, minus, shortDate, stakeTypeLabel } from "@/lib/market-view";
import { stripEmoji } from "@/lib/ledger-view";
import { formatStake } from "@/lib/stakes";
import { cn, timeAgo } from "@/lib/util";

export type BetCardData = {
  slug: string;
  title: string;
  status: string;
  /** The type label only: cards never show the stake amount (they appear on public profiles). */
  stakeType: string;
  category: string;
  disputed?: boolean;
  createdAt: Date;
  settledAt?: Date | null;
  creator: { username: string };
  group?: { name: string } | null;
  markets: { label: string; result: string | null; outcomes: { key: string; label: string; odds: number; prob: number }[] }[];
  picks?: { user: { id: string; username: string } }[];
  _count: { picks: number };
};

/** One surface, hairline dividers between bets (§2.3: hairlines over boxes). */
export function BetList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("raised divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface-1", className)}>{children}</div>;
}

function StatusChip({ bet }: { bet: BetCardData }) {
  if (bet.disputed) return <span className="rounded-[6px] bg-no-tint px-2 py-1 text-micro text-no">Disputed</span>;
  if (bet.status === "OPEN")
    return (
      <span className="flex items-center gap-1.5 rounded-[6px] bg-surface-2 px-2 py-1 text-micro text-ink">
        <span aria-hidden className="live-dot h-1.5 w-1.5 rounded-full bg-yes" />
        Open
      </span>
    );
  if (bet.status === "VOID") return <span className="rounded-[6px] bg-surface-2 px-2 py-1 text-micro text-ink-3">Void</span>;
  return <span className="rounded-[6px] bg-surface-2 px-2 py-1 text-micro text-ink-2">{bet.settledAt ? `Settled · ${shortDate(bet.settledAt)}` : "Settled"}</span>;
}

/**
 * A bet as a market row (DIRECTION §2.4, §4.13): category and stake as text chips, the question,
 * then the leading side with implied % and American odds in tabular mono (real minus), and the
 * pickers' monograms. Never an amount: list cards show on profiles that outsiders can open, so the
 * stake is its type only. Your own settled net shows only when you were in it (`myNet`).
 */
export function BetCard({ bet, myNet }: { bet: BetCardData; template?: string; myNet?: number | null }) {
  const m = bet.markets[0];
  const settled = bet.status === "SETTLED";
  const winner = m?.result && m.result !== "PUSH" ? m.outcomes.find((o) => o.key === m.result) : null;
  const lead = m?.outcomes.length ? (winner ?? m.outcomes[leadingIndex(m.outcomes.map((o) => o.prob))]) : null;
  const people = [...new Map((bet.picks ?? []).map((p) => [p.user.id, p.user])).values()];
  const more = bet.markets.length - 1;

  return (
    <Link href={`/b/${bet.slug}`} className="group block px-4 py-3.5 transition-colors duration-[var(--dur-1)] hover:bg-surface-2 active:bg-surface-3">
      <div className="flex items-center gap-2">
        <span className="rounded-[6px] bg-surface-2 px-2 py-1 text-micro text-ink-2 group-hover:bg-surface-3">{categoryText(bet.category)}</span>
        <span className="text-micro text-ink-3">{stakeTypeLabel(bet.stakeType)}</span>
        <span className="ml-auto">
          <StatusChip bet={bet} />
        </span>
      </div>

      <p className="mt-2 line-clamp-2 text-[15px] font-semibold leading-snug text-ink">{stripEmoji(bet.title)}</p>

      {lead && (
        <div className={cn("mt-2.5 flex items-center gap-3", bet.status === "VOID" && "opacity-40")}>
          <p className="flex min-w-0 flex-1 items-baseline gap-2">
            {winner ? <span className="shrink-0 text-label text-ink-3">Won</span> : m?.result === "PUSH" ? <span className="shrink-0 text-label text-ink-3">Push</span> : null}
            <span className="truncate text-label text-ink-2">{fmtSideLabel(lead.label)}</span>
            {!settled && <span className="num-mono shrink-0 text-[13px] text-ink">{fmtImplied(lead.prob)}</span>}
            <span className="num-mono shrink-0 text-[13px] text-ink">{fmtOdds(lead.odds)}</span>
          </p>
          {settled && myNet != null && myNet !== 0 ? (
            <span className={cn("num-mono shrink-0 text-[13px] font-medium", myNet > 0 ? "text-yes" : "text-no")}>{minus(formatStake(myNet, bet.stakeType, true))}</span>
          ) : people.length ? (
            <AvatarStack people={people} max={3} size={20} />
          ) : null}
        </div>
      )}

      <p className="mt-2 truncate text-[12px] leading-4 text-ink-3">
        {bet.creator.username}
        {bet.group ? ` · ${stripEmoji(bet.group.name)}` : ""} · <span className="num-mono">{bet._count.picks}</span> {bet._count.picks === 1 ? "pick" : "picks"}
        {more > 0 ? ` · ${more} more ${more === 1 ? "line" : "lines"}` : ""} · <span className="num-mono">{timeAgo(bet.createdAt)}</span>
      </p>
    </Link>
  );
}

export const betCardInclude = {
  creator: { select: { username: true } },
  group: { select: { name: true } },
  markets: { where: { status: "ACTIVE" }, orderBy: { sort: "asc" as const }, include: { outcomes: { orderBy: { sort: "asc" as const } } } },
  picks: { select: { user: { select: { id: true, username: true } } }, orderBy: { createdAt: "asc" as const }, take: 12 },
  _count: { select: { picks: true } },
};
