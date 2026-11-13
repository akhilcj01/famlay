import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react/ssr";
import Link from "next/link";
import { fmtOdds, fmtSideLabel, type Move } from "@/lib/market-view";
import { stripEmoji } from "@/lib/ledger-view";
import { cn } from "@/lib/util";

export type Quote = { k: string; slug: string; label: string; odds: number; move?: Move | null };

function QuoteItem({ q, hidden }: { q: Quote; hidden?: boolean }) {
  return (
    <Link
      href={`/b/${q.slug}`}
      tabIndex={hidden ? -1 : undefined}
      className="flex h-9 shrink-0 items-center gap-2 border-l border-line px-3.5 first:border-l-0 hover:bg-surface-2 focus-visible:bg-surface-2"
    >
      <span className="max-w-[16ch] truncate text-label text-ink-2">{stripEmoji(fmtSideLabel(q.label))}</span>
      <span className="num-mono text-[13px] font-medium text-ink">{fmtOdds(q.odds)}</span>
      {q.move && q.move.dir !== "flat" && q.move.points > 0 && (
        <span className={cn("flex items-center gap-0.5", q.move.dir === "up" ? "text-yes" : "text-no")}>
          {q.move.dir === "up" ? <ArrowUpIcon size={12} weight="bold" aria-hidden /> : <ArrowDownIcon size={12} weight="bold" aria-hidden />}
          <span className="num-mono text-[11px]">{q.move.points}</span>
          <span className="sr-only">{q.move.dir === "up" ? "points up" : "points down"}</span>
        </span>
      )}
    </Link>
  );
}

/**
 * Home quote strip (§4.13): a Kalshi-style tape of open prices. Outcome label in ink-2, American
 * odds in tabular mono with a real minus, and a small up/down arrow only when the price has
 * actually moved (OddsTick history). Hairline separators, edge fades by mask (not a gradient
 * fill). It pauses on hover and keyboard focus; under reduced motion it doesn't move at all and
 * scrolls by hand instead.
 */
export function QuoteStrip({ quotes }: { quotes: Quote[] }) {
  if (!quotes.length) return null;
  const seconds = Math.max(20, quotes.length * 4);
  return (
    <nav
      aria-label="Open prices"
      className="quote-strip relative mt-4 overflow-hidden border-y border-line [mask-image:linear-gradient(90deg,transparent,#000_24px,#000_calc(100%-24px),transparent)] motion-reduce:overflow-x-auto motion-reduce:no-scrollbar"
    >
      <div className="animate-ticker flex w-max" style={{ animationDuration: `${seconds}s` }}>
        <div className="flex">
          {quotes.map((q) => (
            <QuoteItem key={q.k} q={q} />
          ))}
        </div>
        {/* Second copy for the seamless loop; never focusable or announced, and gone under reduced motion. */}
        <div className="flex border-l border-line motion-reduce:hidden" aria-hidden>
          {quotes.map((q) => (
            <QuoteItem key={`dup-${q.k}`} q={q} hidden />
          ))}
        </div>
      </div>
    </nav>
  );
}
