import { CaretRightIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import type { ReactNode } from "react";
import { BetRow, type BetCardData } from "@/components/BetCard";
import { Monogram } from "@/components/market/Monogram";
import { prisma } from "@/lib/db";
import { rivalBoard } from "@/lib/home-ledgers";
import { fmtOdds, fmtSideLabel, minus, shortDate } from "@/lib/market-view";
import { formatStake, isCountStake } from "@/lib/stakes";
import { cn } from "@/lib/util";
import { homeRows } from "./data";

const label = "text-[13px] text-ink-3";

/**
 * Home's second column at 1280; on phones the same blocks stack under the ledgers (the rival
 * standings stay desktop-only: on a phone the stack already says it). Open bets with the leading
 * side, who is in and your own pick where you have one; your latest results; rivals ranked by your
 * record against them. Every block is real data; a block with nothing in it is gone.
 */
export async function HomeRail({
  userId,
  open: openBets = [],
  results,
  badges,
  children,
}: {
  userId: string;
  open?: (BetCardData & { id: string })[];
  results: { id: string; slug: string; title: string; status: string; settledAt: Date | null; stakeType: string; net: number | null }[];
  badges: { have: number; of: number };
  /** Rendered after the standings and before the badges line (Home puts activity here). */
  children?: ReactNode;
}) {
  const [rows, open] = await Promise.all([
    homeRows(userId).catch(() => []),
    prisma.pick.findMany({
      where: { userId, result: "PENDING", bet: { status: "OPEN" } },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, odds: true, bet: { select: { slug: true, title: true } }, outcome: { select: { label: true, prob: true } } },
    }),
  ]);
  const board = rivalBoard(rows);
  const settled = results.filter((r) => r.net != null).slice(0, 3);
  const mine = new Map<string, (typeof open)[number]>();
  for (const p of open) if (!mine.has(p.bet.slug)) mine.set(p.bet.slug, p);
  // Bets you're in come first; the list stays short.
  const shown = [...openBets].sort((a, b) => Number(mine.has(b.slug)) - Number(mine.has(a.slug))).slice(0, 6);

  return (
    <div className="space-y-10">
      {shown.length > 0 && (
        <section aria-labelledby="rail-open">
          <h2 id="rail-open" className={cn(label, "mb-2 flex items-baseline justify-between")}>
            <span>Open bets</span>
            {openBets.length > shown.length && <span className="num">{openBets.length}</span>}
          </h2>
          <ul className="divide-y divide-line border-t border-line">
            {shown.map((b) => {
              const p = mine.get(b.slug);
              return (
                <li key={b.id}>
                  <BetRow
                    bet={b}
                    note={
                      p ? (
                        <>
                          you took {fmtSideLabel(p.outcome.label)} at <span className="num">{fmtOdds(p.odds)}</span>
                        </>
                      ) : undefined
                    }
                  />
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {settled.length > 0 && (
        <section aria-labelledby="rail-results">
          <h2 id="rail-results" className={cn(label, "mb-2")}>
            Latest results
          </h2>
          <ul className="divide-y divide-line border-t border-line">
            {settled.map((b) => (
              <li key={b.id}>
                <Link href={`/b/${b.slug}`} className="flex min-h-11 items-center gap-3 py-3.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] leading-5 text-ink">{b.title}</span>
                    <span className="num mt-0.5 block text-[13px] text-ink-3">{b.status === "VOID" ? "Void" : b.settledAt ? shortDate(b.settledAt) : ""}</span>
                  </span>
                  <span className={cn("num-md shrink-0", b.net! > 0.004 ? "text-yes" : b.net! < -0.004 ? "text-no" : "text-ink-2")}>{minus(formatStake(isCountStake(b.stakeType) ? Math.round(b.net!) : b.net!, b.stakeType, true))}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {board.length > 0 && (
        <section data-surface="rival-standings" className="hidden lg:block" aria-labelledby="rail-rivals">
          <h2 id="rail-rivals" className={cn(label, "mb-2 flex items-baseline justify-between")}>
            <span>Rival standings</span>
            <span>vs you</span>
          </h2>
          <ol className="divide-y divide-line border-t border-line">
            {board.map((r, i) => (
              <li key={r.id}>
                <Link href={r.href} className="flex min-h-11 items-center gap-3 py-2">
                  <span className={cn("num w-3 text-[13px]", i === 0 ? "text-gold" : "text-ink-3")}>{i + 1}</span>
                  <Monogram id={r.id} name={r.name} size={24} />
                  <span className="min-w-0 flex-1 truncate text-[15px] text-ink">{r.name}</span>
                  <span className="num text-[15px] text-ink">{r.recordText}</span>
                  <span className="num w-11 text-right text-[13px] text-ink-3">{r.pct}%</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {children}

      <Link href="/badges" className="flex min-h-11 items-center gap-2 border-t border-line text-[13px] text-ink-2 hover:text-ink">
        <span className="flex-1">Badges</span>
        <span className="num text-ink-3">
          {badges.have} of {badges.of}
        </span>
        <CaretRightIcon size={12} className="text-ink-3" aria-hidden />
      </Link>
    </div>
  );
}

export function HomeRailSkeleton() {
  return (
    <div className="space-y-10" aria-hidden>
      {[3, 3].map((n, k) => (
        <div key={k}>
          <span className="skeleton block h-3 w-24" />
          {Array.from({ length: n }, (_, i) => (
            <span key={i} className="mt-5 flex items-center justify-between gap-3">
              <span className="skeleton block h-4 w-44" />
              <span className="skeleton block h-4 w-8" />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
