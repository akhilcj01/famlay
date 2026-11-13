import { ArrowDownIcon, ArrowUpIcon, CaretRightIcon, MedalIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { Monogram } from "@/components/market/Monogram";
import { prisma } from "@/lib/db";
import { rivalBoard } from "@/lib/home-ledgers";
import { fmtImplied, fmtOdds, fmtSideLabel, minus, shortDate } from "@/lib/market-view";
import { americanToProb } from "@/lib/odds/american";
import { formatStake } from "@/lib/stakes";
import { cn } from "@/lib/util";
import { homeRows } from "./data";

const head = "flex items-baseline justify-between px-4 pb-2 pt-3.5";

/**
 * Home's right column at 1280 (§3.1, §4.14); on phones the same blocks stack under the ledgers
 * (the rival standings stay desktop-only: on a phone the stack already says it).
 * Your open picks with your side and today's implied %, rivals ranked by your record vs them, your
 * latest results, and the badge count. Every block is real data; a block with nothing in it is gone.
 */
export async function HomeRail({ userId, results, badges }: { userId: string; results: { id: string; slug: string; title: string; status: string; settledAt: Date | null; stakeType: string; net: number | null }[]; badges: { have: number; of: number } }) {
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

  return (
    <div className="space-y-4">
      {open.length > 0 && (
        <section className="raised overflow-hidden rounded-[14px] border border-line bg-surface-1" aria-labelledby="rail-open">
          <h2 id="rail-open" className={head}>
            <span className="text-label font-semibold">Your open picks</span>
            <span className="num-sm text-ink-3">now</span>
          </h2>
          <ul className="divide-y divide-line border-t border-line">
            {open.map((p) => {
              const locked = americanToProb(p.odds);
              const pts = Math.round((p.outcome.prob - locked) * 100);
              return (
                <li key={p.id}>
                  <Link href={`/b/${p.bet.slug}`} className="flex min-h-11 items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-label font-semibold text-ink">{p.bet.title}</span>
                      <span className="block truncate text-label text-ink-2">
                        You took {fmtSideLabel(p.outcome.label)} at <span className="num">{fmtOdds(p.odds)}</span>
                      </span>
                    </span>
                    <span className="flex shrink-0 flex-col items-end">
                      <span className="num-sm text-ink">{fmtImplied(p.outcome.prob)}</span>
                      {pts !== 0 && (
                        <span className={cn("num-sm flex items-center gap-0.5 text-[11px]", pts > 0 ? "text-yes" : "text-no")} aria-label={`${pts > 0 ? "Up" : "Down"} ${Math.abs(pts)} points since you locked`}>
                          {pts > 0 ? <ArrowUpIcon size={10} weight="bold" aria-hidden /> : <ArrowDownIcon size={10} weight="bold" aria-hidden />}
                          {Math.abs(pts)}
                        </span>
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {board.length > 0 && (
        <section data-surface="rival-standings" className="raised hidden overflow-hidden rounded-[14px] border border-line bg-surface-1 lg:block" aria-labelledby="rail-rivals">
          <h2 id="rail-rivals" className={head}>
            <span className="text-label font-semibold">Rival standings</span>
            <span className="num-sm text-ink-3">vs you</span>
          </h2>
          <ol className="divide-y divide-line border-t border-line">
            {board.map((r, i) => (
              <li key={r.id}>
                <Link href={r.href} className="flex min-h-11 items-center gap-3 px-4 py-2 hover:bg-surface-2">
                  <span className={cn("num-sm w-4 text-right", i === 0 ? "text-gold" : "text-ink-3")}>{i + 1}</span>
                  <Monogram id={r.id} name={r.name} size={24} />
                  <span className="min-w-0 flex-1 truncate text-label font-semibold">{r.name}</span>
                  <span className="num-sm text-ink">{r.recordText}</span>
                  <span className="num-sm w-10 text-right text-ink-2">{r.pct}%</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      )}

      {settled.length > 0 && (
        <section className="raised overflow-hidden rounded-[14px] border border-line bg-surface-1" aria-labelledby="rail-results">
          <h2 id="rail-results" className={head}>
            <span className="text-label font-semibold">Latest results</span>
          </h2>
          <ul className="divide-y divide-line border-t border-line">
            {settled.map((b) => (
              <li key={b.id}>
                <Link href={`/b/${b.slug}`} className="flex min-h-11 items-center gap-3 px-4 py-2.5 hover:bg-surface-2">
                  <span className="num-sm w-12 shrink-0 text-ink-3">{b.status === "VOID" ? "Void" : b.settledAt ? shortDate(b.settledAt) : ""}</span>
                  <span className="min-w-0 flex-1 truncate text-label text-ink">{b.title}</span>
                  <span className={cn("num-sm shrink-0", b.net! > 0.004 ? "text-yes" : b.net! < -0.004 ? "text-no" : "text-ink-2")}>{minus(formatStake(b.stakeType === "MEALS" ? Math.round(b.net!) : b.net!, b.stakeType, true))}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Link href="/badges" className="flex min-h-11 items-center gap-3 rounded-[14px] border border-line px-4 py-2 text-label hover:bg-surface-2">
        <MedalIcon size={16} className="text-gold" aria-hidden />
        <span className="flex-1">Badges</span>
        <span className="num-sm text-ink-2">
          {badges.have} of {badges.of}
        </span>
        <CaretRightIcon size={14} className="text-ink-3" aria-hidden />
      </Link>
    </div>
  );
}

export function HomeRailSkeleton() {
  return (
    <div className="space-y-4" aria-hidden>
      {[3, 4].map((n, k) => (
        <div key={k} className="rounded-[14px] border border-line bg-surface-1 p-4">
          <span className="skeleton block h-4 w-28" />
          {Array.from({ length: n }, (_, i) => (
            <span key={i} className="mt-3 flex items-center justify-between gap-3">
              <span className="skeleton block h-3 w-40" />
              <span className="skeleton block h-3 w-8" />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
