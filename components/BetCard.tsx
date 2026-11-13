import Link from "next/link";
import type { ReactNode } from "react";
import { AvatarStack } from "@/components/market/Monogram";
import { fmtImplied, fmtOdds, fmtSideLabel, leadingIndex, minus, shortDate, stakeTypeLabel } from "@/lib/market-view";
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

/** Bets as hairline rows on the canvas: no surface, no outer border. */
export function BetList({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("divide-y divide-line border-t border-line", className)}>{children}</div>;
}

/** Status as a dot plus text, or plain text. Never a chip. */
function Status({ bet }: { bet: BetCardData }) {
  if (bet.disputed) return <span className="text-no">Disputed</span>;
  if (bet.status === "OPEN")
    return (
      <span className="inline-flex items-center gap-1.5 text-ink-2">
        <span aria-hidden className="live-dot h-1.5 w-1.5 rounded-full bg-yes" />
        Open
      </span>
    );
  if (bet.status === "VOID") return <span>Void</span>;
  return <span>{bet.settledAt ? `Settled ${shortDate(bet.settledAt)}` : "Settled"}</span>;
}

function leadOf(bet: BetCardData) {
  const m = bet.markets[0];
  const winner = m?.result && m.result !== "PUSH" ? m.outcomes.find((o) => o.key === m.result) : null;
  const lead = m?.outcomes.length ? (winner ?? m.outcomes[leadingIndex(m.outcomes.map((o) => o.prob))]) : null;
  const people = [...new Map((bet.picks ?? []).map((p) => [p.user.id, p.user])).values()];
  return { m, winner, lead, people };
}

/**
 * A bet as a row: the question, the leading side with implied % and American odds, who is in, and
 * one quiet meta line (status, creator, group, picks). Never an amount: these rows show on profiles
 * that outsiders can open, so the stake is its type only. Your own settled net shows only when you
 * were in it (`myNet`).
 */
export function BetCard({ bet, myNet }: { bet: BetCardData; template?: string; myNet?: number | null }) {
  const { m, winner, lead, people } = leadOf(bet);
  const settled = bet.status === "SETTLED";
  const more = bet.markets.length - 1;

  return (
    <Link href={`/b/${bet.slug}`} className="group block py-4">
      <div className="flex items-start justify-between gap-4">
        <p className="line-clamp-2 min-w-0 text-[15px] leading-[1.35] text-ink">{stripEmoji(bet.title)}</p>
        {settled && myNet != null && myNet !== 0 ? (
          <span className={cn("num-md shrink-0", myNet > 0 ? "text-yes" : "text-no")}>{minus(formatStake(myNet, bet.stakeType, true))}</span>
        ) : !settled && lead && bet.status !== "VOID" ? (
          <span className="num-md shrink-0 text-ink">{fmtImplied(lead.prob)}</span>
        ) : null}
      </div>

      {lead && (
        <div className={cn("mt-1.5 flex items-center justify-between gap-3", bet.status === "VOID" && "opacity-40")}>
          <p className="min-w-0 truncate text-[13px] text-ink-2">
            {winner ? <span className="text-ink-3">Won </span> : m?.result === "PUSH" ? <span className="text-ink-3">Push </span> : null}
            {fmtSideLabel(lead.label)} <span className="num text-ink-3">{fmtOdds(lead.odds)}</span>
          </p>
          {people.length > 0 && <AvatarStack people={people} max={3} size={20} />}
        </div>
      )}

      <p className="mt-1.5 truncate text-[12px] leading-4 text-ink-3">
        <Status bet={bet} /> · {bet.creator.username}
        {bet.group ? ` · ${stripEmoji(bet.group.name)}` : ""} · {stakeTypeLabel(bet.stakeType)} · <span className="num">{bet._count.picks}</span> {bet._count.picks === 1 ? "pick" : "picks"}
        {more > 0 ? ` · ${more} more ${more === 1 ? "line" : "lines"}` : ""} · <span className="num">{timeAgo(bet.createdAt)}</span>
      </p>
    </Link>
  );
}

/**
 * The compact open-bet row for Home: title, the leading side (and an optional note, for example your
 * own pick), who is in, and the leading side's implied % as the one number.
 */
export function BetRow({ bet, note }: { bet: BetCardData; note?: ReactNode }) {
  const { lead, people } = leadOf(bet);
  return (
    <Link href={`/b/${bet.slug}`} className="flex min-h-11 items-center gap-3 py-3.5">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] leading-5 text-ink">{stripEmoji(bet.title)}</span>
        <span className="mt-0.5 block truncate text-[13px] text-ink-3">
          {lead && <span className="text-ink-2">{fmtSideLabel(lead.label)}</span>}
          {lead && note ? " · " : null}
          {note}
        </span>
      </span>
      {people.length > 0 && <AvatarStack people={people} max={3} size={20} />}
      {lead && <span className="num-md w-11 shrink-0 text-right text-ink">{fmtImplied(lead.prob)}</span>}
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
