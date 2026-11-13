import { fmtImplied, fmtSideLabel, leadingIndex, moveFromHistory } from "@/lib/market-view";
import { Delta } from "./Delta";
import { Sparkline } from "./Sparkline";
import type { MarketView } from "./types";

/**
 * Kalshi-style header for the primary market (§4.2 item 3): the leading outcome's implied % in
 * num-xl with its move since open, and a full-width sparkline from real price history. With no
 * history it says "Opening line" and draws nothing.
 */
export function LeadMarket({ market }: { market: MarketView }) {
  if (!market.outcomes.length) return null;
  const lead = market.outcomes[leadingIndex(market.outcomes.map((o) => o.prob))];
  const move = moveFromHistory(lead.history, lead.prob);
  return (
    <section className="mt-6" aria-label="Lead market">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-label text-ink-2">{market.label}</p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="num-xl">{fmtImplied(lead.prob)}</span>
            <Delta move={move} />
          </p>
          <p className="mt-1 truncate text-body font-semibold">{fmtSideLabel(lead.label)}</p>
        </div>
        {!move && <span className="shrink-0 text-micro text-ink-3">Opening line</span>}
      </div>
      {move && (
        <>
          <Sparkline values={lead.history} height={48} className="mt-3 w-full lg:hidden" label={`${lead.label} price history`} />
          <Sparkline values={lead.history} height={96} className="mt-3 hidden w-full lg:block" label={`${lead.label} price history`} />
        </>
      )}
    </section>
  );
}
