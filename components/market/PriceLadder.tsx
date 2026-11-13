"use client";

import { ArrowDownIcon, ArrowUpIcon, PlusIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { americanToProb } from "@/lib/odds/american";
import { fmtOdds, fmtPriceDecimal, ladderRows, type LadderPick } from "@/lib/market-view";
import { cn } from "@/lib/util";
import { AvatarStack } from "./Monogram";
import type { MarketView } from "./types";

export type OfferedLine = { marketId: string; offeredBy: string; outcomes: { id: string; label: string; odds: number }[]; picks: LadderPick[] };

/**
 * Friends' prices on one market (§4.2a, Novig make-or-take sized for a friend group). Rows come
 * from real data only: the posted price, friends' matching active lines, and the prices friends
 * locked at. Current rows can be taken; older rows are history. No depth, size or volume.
 */
export function PriceLadder({
  market,
  offered,
  canTake,
  onTake,
  makeHref,
  onMake,
  hasExtraLines,
}: {
  market: MarketView;
  offered: OfferedLine[];
  canTake: boolean;
  onTake: (marketId: string, outcomeId: string) => void;
  /** visitors: where "Join to add a line" goes */
  makeHref?: string;
  onMake?: () => void;
  hasExtraLines: boolean;
}) {
  const [all, setAll] = useState(false);
  const rows = ladderRows({ id: market.id, outcomes: market.outcomes, picks: market.picks }, offered);
  const shown = all ? rows : rows.slice(0, 3);
  const nobody = market.picks.length === 0 && offered.every((o) => o.picks.length === 0);
  const currentOdds = new Map(market.outcomes.map((o) => [o.label.trim().toLowerCase(), o.odds]));

  return (
    <div className="mt-3 border-t border-line pt-3">
      <p className="text-label text-ink-2">Friends&apos; prices</p>
      <ul className="mt-1">
        {shown.map((r, i) => {
          const now = currentOdds.get(r.side.trim().toLowerCase());
          const moved = !r.current && now != null && now !== r.odds ? (americanToProb(now) > americanToProb(r.odds) ? "up" : "down") : null;
          return (
            <li key={r.id} className={cn("flex h-10 items-center gap-1.5 pl-2.5", i === 0 && "shadow-[inset_2px_0_0_var(--color-ink)]")}>
              <span className="min-w-0 flex-1 truncate text-label">
                {r.side}
                {r.offeredBy && <span className="text-ink-3"> · offered by {r.offeredBy}</span>}
              </span>
              <span className="num w-[52px] text-right text-[15px] font-semibold">{fmtOdds(r.odds)}</span>
              <span className="num-sm w-9 text-right text-ink-2">{fmtPriceDecimal(r.odds)}</span>
              <span className="flex w-11 justify-end min-[420px]:w-28" title={r.who.map((w) => w.username).join(", ")}>
                <AvatarStack people={r.who} max={2} />
                {r.who.length > 0 && <span className="ml-1.5 hidden text-micro text-ink-3 min-[420px]:inline">{`${r.who.length} friend${r.who.length === 1 ? "" : "s"}`}</span>}
              </span>
              <span className="flex w-[80px] justify-end">
                {r.current && canTake ? (
                  <button type="button" onClick={() => onTake(r.marketId, r.outcomeId)} className="press h-8 rounded-[6px] border border-line-strong px-2 text-[12px] font-semibold hover:bg-surface-3">
                    Take <span className="num">{fmtOdds(r.odds)}</span>
                  </button>
                ) : !r.current ? (
                  <span className="flex items-center gap-1 text-micro text-ink-3">
                    {moved === "up" && <ArrowUpIcon size={12} weight="bold" className="text-yes" aria-label="Price shortened since" />}
                    {moved === "down" && <ArrowDownIcon size={12} weight="bold" className="text-no" aria-label="Price drifted since" />}
                    locked earlier
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      {nobody && <p className="mt-1 text-label text-ink-3">No one&apos;s on this yet.</p>}
      <div className="mt-2 flex items-center justify-between gap-3">
        {rows.length > 3 ? (
          <button type="button" onClick={() => setAll((a) => !a)} className="text-label text-ink-2 hover:text-ink">
            {all ? "Show less" : `Show all ${rows.length}`}
          </button>
        ) : (
          <span />
        )}
        {onMake ? (
          <button type="button" onClick={onMake} className="flex items-center gap-1 text-label font-semibold text-ink hover:text-ink-2">
            <PlusIcon size={14} weight="bold" aria-hidden />
            {hasExtraLines ? "Make a line" : "Think the line's wrong? Make one."}
          </button>
        ) : makeHref ? (
          <Link href={makeHref} className="text-label text-ink-2 hover:text-ink">
            Join to add a line
          </Link>
        ) : null}
      </div>
    </div>
  );
}
