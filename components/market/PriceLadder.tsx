"use client";

import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { americanToProb } from "@/lib/odds/american";
import { fmtOdds, fmtSideLabel, ladderRows, type LadderPick } from "@/lib/market-view";
import { AvatarStack } from "./Monogram";
import type { MarketView } from "./types";

export type OfferedLine = { marketId: string; offeredBy: string; outcomes: { id: string; label: string; odds: number }[]; picks: LadderPick[] };

/**
 * Friends' prices on one market (Novig make-or-take sized for a friend group): a dense list, best
 * first. Rows come from real data only: the posted price, friends' matching active lines, and the
 * prices friends locked at. The posted price itself is the market above, so it is not repeated
 * here: the list holds friends' own lines (takeable) and the prices people locked earlier.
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
  // The posted price is already the market above; list only what adds to it (friends' lines, earlier locks).
  const rows = ladderRows({ id: market.id, outcomes: market.outcomes, picks: market.picks }, offered).filter((r) => !r.current || r.offeredBy);
  const worthShowing = rows.length > 0;
  const shown = all ? rows : rows.slice(0, 3);
  const nobody = market.picks.length === 0 && offered.every((o) => o.picks.length === 0);
  const currentOdds = new Map(market.outcomes.map((o) => [o.label.trim().toLowerCase(), o.odds]));
  const link = "flex min-h-11 items-center text-[13px] text-ink-3 underline-offset-4 hover:text-ink hover:underline";

  return (
    <div className="mt-3">
      {worthShowing && (
        <>
          <p className="text-[13px] text-ink-3">Friends&apos; prices</p>
          <ul className="mt-1">
            {shown.map((r) => {
              const now = currentOdds.get(r.side.trim().toLowerCase());
              const moved = !r.current && now != null && now !== r.odds ? (americanToProb(now) > americanToProb(r.odds) ? "up" : "down") : null;
              return (
                <li key={r.id} className="flex min-h-11 items-center gap-3">
                  <span className="num w-[52px] shrink-0 text-[15px] text-ink">{fmtOdds(r.odds)}</span>
                  <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">
                    {fmtSideLabel(r.side)}
                    {r.offeredBy && <span className="text-ink-3"> · offered by {r.offeredBy}</span>}
                  </span>
                  <span className="flex shrink-0 items-center" title={r.who.map((w) => w.username).join(", ")}>
                    <AvatarStack people={r.who} max={2} />
                  </span>
                  {r.current && canTake ? (
                    <button type="button" onClick={() => onTake(r.marketId, r.outcomeId)} className="press relative inline-flex h-8 shrink-0 items-center rounded-full border border-line bg-surface-2 px-3 text-[12px] font-medium text-ink after:absolute after:-inset-y-1.5 after:inset-x-0 hover:bg-surface-3">
                      Take <span className="num ml-1">{fmtOdds(r.odds)}</span>
                    </button>
                  ) : !r.current ? (
                    <span className="flex shrink-0 items-center gap-1 text-[12px] text-ink-3">
                      {moved === "up" && <ArrowUpIcon size={12} className="text-yes" aria-label="Price shortened since" />}
                      {moved === "down" && <ArrowDownIcon size={12} className="text-no" aria-label="Price drifted since" />}
                      locked earlier
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {nobody && <p className="text-[13px] text-ink-3">No one&apos;s on this yet.</p>}
      <div className="flex items-center justify-between gap-3">
        {onMake ? (
          <button type="button" onClick={onMake} className={link}>
            {hasExtraLines ? "Make a line" : "Think the line's wrong? Make one."}
          </button>
        ) : makeHref ? (
          <Link href={makeHref} className={link}>
            Join to add a line
          </Link>
        ) : (
          <span />
        )}
        {worthShowing && rows.length > 3 && (
          <button type="button" onClick={() => setAll((a) => !a)} className="flex min-h-11 items-center text-[13px] text-ink-3 hover:text-ink">
            {all ? "Show less" : `Show all ${rows.length}`}
          </button>
        )}
      </div>
    </div>
  );
}
