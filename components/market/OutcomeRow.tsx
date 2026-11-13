"use client";

import { fmtImplied, fmtOdds, fmtSideLabel, moveFromHistory } from "@/lib/market-view";
import { cn } from "@/lib/util";
import { Delta } from "./Delta";
import { AvatarStack } from "./Monogram";
import { PriceButton } from "./PriceButton";
import { Sparkline } from "./Sparkline";
import type { OutcomeView } from "./types";

/**
 * One outcome (§4.2 item 4): label + pickers, implied % in num-lg with Delta and a small
 * sparkline when there's real history, and the PriceButton. A 2px implied-% bar runs underneath
 * in neutral ink, never green.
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
}) {
  const move = moveFromHistory(outcome.history, outcome.prob);
  const pct = Math.min(99, Math.max(1, Math.round(outcome.prob * 100)));
  return (
    <div className={cn("relative py-3", state === "lost" && "opacity-40")}>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-body font-semibold">{fmtSideLabel(outcome.label)}</span>
            {state === "won" && <span className="shrink-0 rounded-[4px] border border-yes/60 px-1 text-micro font-semibold text-yes">WON</span>}
          </div>
          {note && <p className="mt-0.5 truncate text-label text-ink-2">{note}</p>}
          <div className="mt-1 flex h-5 items-center gap-2">
            <AvatarStack people={outcome.pickers} />
            {move && <Sparkline values={outcome.history} height={16} className="w-14" label={`${outcome.label} price history`} />}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end">
          <span className="num-lg" aria-label={`${pct} percent implied`}>
            {fmtImplied(outcome.prob)}
          </span>
          <Delta move={move} className="mt-0.5" />
        </div>
        {quoteOnly ? (
          <span
            className={cn(
              "num-md flex h-11 min-w-24 shrink-0 items-center justify-center rounded-[10px] px-3 transition-shadow duration-[var(--dur-2)]",
              selected ? "bg-surface-3 text-ink shadow-[inset_0_0_0_1.5px_var(--color-ink)]" : "text-ink-2",
            )}
            aria-label={`${fmtSideLabel(outcome.label)} at ${fmtOdds(outcome.odds)}${selected ? ", your pick" : ""}`}
          >
            {fmtOdds(outcome.odds)}
          </span>
        ) : (
          <PriceButton odds={outcome.odds} tone={tone} selected={selected} locked={locked} disabled={disabled} onClick={onPick} label={outcome.label} />
        )}
      </div>
      <div className="mt-2.5 h-0.5 w-full overflow-hidden rounded-full bg-line-strong" aria-hidden>
        <div className={cn("h-full rounded-full transition-[width] duration-[400ms]", state === "won" ? "bg-yes" : "bg-ink-3")} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
