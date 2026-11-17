"use client";

import { pctOf } from "@/lib/odds/american";
import { fmtImplied, fmtOdds, fmtSideLabel, moveFromHistory } from "@/lib/market-view";
import { cn } from "@/lib/util";
import { Delta } from "./Delta";
import { AvatarStack } from "./Monogram";
import { PriceButton, priceCapsule } from "./PriceButton";
import { Stamp } from "./SplitBar";
import type { OutcomeView } from "./types";

/**
 * One outcome as a row on the canvas: name (and who's on it), implied % in num-lg with its move
 * since open, then the price capsule. `share` draws a thin share-of-the-market bar underneath
 * (3+ outcome markets); two-way markets get one split bar from MarketTile instead.
 */
export function OutcomeRow({
  outcome,
  tone,
  selected,
  locked,
  disabled,
  state,
  note,
  onPick,
  quoteOnly,
  share,
}: {
  outcome: OutcomeView;
  tone: "yes" | "no" | "neutral";
  selected?: boolean;
  locked?: boolean;
  disabled?: boolean;
  /** settled state of this outcome */
  state?: "won" | "lost" | null;
  /** a quiet line under the label, e.g. "TJ took this side" on an invite */
  note?: string | null;
  onPick?: () => void;
  /** show the price as a quote, not a button (invite landing: the action card is the one way to pick) */
  quoteOnly?: boolean;
  share?: boolean;
}) {
  const move = moveFromHistory(outcome.history, outcome.prob);
  const pct = pctOf(outcome.prob);
  return (
    <div className={cn("py-1.5", state === "lost" && "opacity-40")}>
      <div className="flex min-h-11 items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-[15px] leading-5 text-ink">{fmtSideLabel(outcome.label)}</span>
            {state === "won" && <Stamp kind="won" />}
            <AvatarStack people={outcome.pickers} />
          </div>
          {note && <p className="mt-0.5 truncate text-[13px] text-ink-3">{note}</p>}
        </div>
        <div className="flex shrink-0 items-baseline gap-1.5">
          <Delta move={move} />
          <span className="num-lg w-[52px] text-right" aria-label={`${pct} percent implied`}>
            {fmtImplied(outcome.prob)}
          </span>
        </div>
        {quoteOnly ? (
          <span className={priceCapsule({ tone: "neutral", selected, quiet: !selected })} aria-label={`${fmtSideLabel(outcome.label)} at ${fmtOdds(outcome.odds)}${selected ? ", your pick" : ""}`}>
            {fmtOdds(outcome.odds)}
          </span>
        ) : (
          <PriceButton odds={outcome.odds} tone={tone} selected={selected} locked={locked} disabled={disabled} onClick={onPick} label={outcome.label} />
        )}
      </div>
      {share && (
        <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-surface-3" aria-hidden>
          <div className={cn("h-full rounded-full transition-[width] duration-[var(--dur-4)]", state === "won" ? "bg-yes" : "bg-ink")} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
