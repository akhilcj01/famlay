"use client";

import type { ReactNode } from "react";
import { fmtOdds, fmtSideLabel, outcomeTone } from "@/lib/market-view";
import { cn } from "@/lib/util";
import { AvatarStack, Monogram } from "./Monogram";
import { OutcomeRow } from "./OutcomeRow";
import { SettleRule } from "./SettleRule";
import { SourceTag } from "./SourceTag";
import type { MarketView } from "./types";

/**
 * One market (§4.2 item 4): title row, outcome rows with hairlines, source tag, settlement rule.
 * Used on the bet page (live), in the composer (preview) and for proposed lines (pending).
 * `children` sit under the rule (the friends ladder, review buttons).
 */
export function MarketTile({
  market,
  open = true,
  selectedOutcomeId,
  onPick,
  dimmed,
  meId,
  offeredById,
  notes,
  hideMeta,
  quoteOnly,
  children,
  className,
}: {
  market: MarketView;
  open?: boolean;
  selectedOutcomeId?: string | null;
  onPick?: (outcomeId: string) => void;
  dimmed?: boolean;
  meId?: string | null;
  offeredById?: string | null;
  /** per-outcome note under the label (invite landing: "TJ took this side") */
  notes?: Record<string, string>;
  /** hide the source tag (invite landing keeps only the settle rule) */
  hideMeta?: boolean;
  /** prices as quotes, no buttons (the logged-out invite landing picks in its action card) */
  quoteOnly?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const keys = market.outcomes.map((o) => o.key);
  const everyone = market.outcomes.flatMap((o) => o.pickers);
  const settled = market.result != null;
  const mine = market.outcomes.find((o) => o.id === market.myOutcomeId);
  const takers = mine ? market.outcomes.filter((o) => o.id !== mine.id).flatMap((o) => o.pickers).filter((p) => p.id !== meId) : [];
  const canPick = open && !settled && !market.myOutcomeId && !!onPick;

  return (
    <section className={cn("px-4 py-4", dimmed && "opacity-40", className)} aria-label={market.label}>
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="title-md">{market.label}</h3>
          {market.offeredBy && (
            <p className="mt-1 flex items-center gap-1.5 text-micro text-ink-2">
              <Monogram id={offeredById ?? market.offeredBy} name={market.offeredBy} size={20} />
              Offered by {market.offeredBy}
            </p>
          )}
        </div>
        {market.result === "PUSH" ? (
          <span className="mt-1 shrink-0 rounded-[4px] border border-line-strong px-1.5 text-micro font-semibold text-flat">PUSH</span>
        ) : everyone.length > 0 ? (
          <span className="mt-1 flex shrink-0 items-center gap-2 text-label text-ink-2">
            <span className="num">{everyone.length} in</span>
            <AvatarStack people={everyone} />
          </span>
        ) : null}
      </header>

      {mine && market.myOdds != null && (
        <p className="mt-2 text-label text-ink-2">
          <span className="text-ink">
            You&apos;re in: {fmtSideLabel(mine.label)} at <span className="num">{fmtOdds(market.myOdds)}</span>
          </span>
          {!settled && (
            <>
              {" · "}
              {takers.length ? (
                <span>
                  <span className="font-semibold text-ink">{takers[0].username}</span>
                  {takers.length > 1 ? ` and ${takers.length - 1} more took` : " took"} the other side
                </span>
              ) : (
                "Waiting for someone to take the other side"
              )}
            </>
          )}
        </p>
      )}

      <div className="mt-1 divide-y divide-line">
        {market.outcomes.map((o) => (
          <OutcomeRow
            key={o.id}
            outcome={o}
            tone={outcomeTone(keys, o.key)}
            selected={selectedOutcomeId === o.id}
            locked={market.myOutcomeId === o.id}
            disabled={!canPick}
            state={settled && market.result !== "PUSH" ? (market.result === o.key ? "won" : "lost") : null}
            note={notes?.[o.id]}
            onPick={canPick ? () => onPick?.(o.id) : undefined}
            quoteOnly={quoteOnly}
          />
        ))}
      </div>

      <div className="mt-2 space-y-1.5">
        {!hideMeta && <SourceTag label={market.sourceTag} />}
        <SettleRule text={market.rule} />
      </div>
      {children}
    </section>
  );
}
