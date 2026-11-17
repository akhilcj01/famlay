"use client";

import { LockSimpleIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { parlayAction } from "@/app/actions";
import { fmtImplied, fmtOdds, fmtSideLabel, slipView } from "@/lib/market-view";
import { PARLAY_MAX_LEGS, PARLAY_MIN_LEGS, PARLAY_YES, legPhrase, legSetKey, parlayPrice, payoutMultiple } from "@/lib/parlay";
import { IOU_DISCLAIMER, isCustomStake, isIouStake } from "@/lib/stakes";
import { cn } from "@/lib/util";
import { SwitchToPointsRow } from "./PickSlip";
import { Sheet } from "./Sheet";
import type { MarketView } from "./types";

/**
 * Build a parlay on a posted bet. Tap one side on each of two or more lines; the slip under them
 * shows the legs, the combined American odds, the implied chance and what it pays, and the foot of
 * the sheet keeps the price and the lock in reach.
 * Locking it makes the parlay its own Yes / No line on the bet (so a friend can take the other
 * side) and locks your pick on "All legs hit" at that price.
 *
 * Amounts follow the same rule as the pick slip (lib/market-view.ts slipView): `stakeAmount` is null
 * for viewers who cannot see amounts, and then the slip prints the odds and the multiple
 * ("Pays 6.5 to 1") and never an amount.
 */
export function ParlaySheet({
  open,
  onClose,
  betId,
  slug,
  markets,
  vig,
  stakeType,
  stakeAmount,
  stakeText,
  loggedIn,
  onLocked,
}: {
  open: boolean;
  onClose: () => void;
  betId: string;
  slug: string;
  /** every live market on the bet; parlays and settled lines are not offered as legs */
  markets: MarketView[];
  vig: number;
  stakeType: string;
  /** null when the viewer can't see amounts (canSeeAmounts): the server doesn't send it */
  stakeAmount: number | null;
  stakeText?: string | null;
  loggedIn: boolean;
  onLocked: (text: string) => void;
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const lines = useMemo(() => markets.filter((m) => !m.parlay && !m.result), [markets]);

  // Resolve against fresh props, so a price that moved while the sheet is open shows in the slip.
  const legs = lines.flatMap((m) => {
    const o = m.outcomes.find((x) => x.id === picked[m.id]);
    return o ? [{ market: m, outcome: o }] : [];
  });
  const enough = legs.length >= PARLAY_MIN_LEGS;
  const full = legs.length >= PARLAY_MAX_LEGS;
  // The same legs already on the board: you lock at that line's posted price, not a fresh one.
  const sameKey = enough ? legSetKey(legs.map((l) => ({ key: l.market.key ?? l.market.id, outcome: l.outcome.key }))) : null;
  const posted = sameKey ? markets.find((m) => m.parlay?.legKey === sameKey && !m.result) : undefined;
  const postedYes = posted?.outcomes.find((o) => o.key === PARLAY_YES);
  const price = postedYes ? { prob: postedYes.prob, odds: postedYes.odds } : parlayPrice(legs.map((l) => l.outcome.prob), vig)[0];
  const alreadyIn = !!posted?.myOutcomeId;
  const view = slipView(stakeType, stakeAmount, price.odds, stakeText);
  const words = isCustomStake(stakeType);

  function toggle(marketId: string, outcomeId: string) {
    setError(null);
    setPicked((p) => {
      const next = { ...p };
      if (next[marketId] === outcomeId) delete next[marketId];
      else if (next[marketId] || Object.keys(next).length < PARLAY_MAX_LEGS) next[marketId] = outcomeId;
      return next;
    });
  }

  function lock() {
    if (!enough || busy) return;
    setError(null);
    start(async () => {
      const r = await parlayAction({ betId, legs: legs.map((l) => ({ marketId: l.market.id, outcomeId: l.outcome.id })), localHour: new Date().getHours() });
      if (r?.error) {
        setError(r.error);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(10);
      setPicked({});
      onLocked(`Parlay at ${fmtOdds(r?.odds ?? price.odds)}`);
      router.refresh();
    });
  }

  // The full slip sits in the sheet's scroll area under the lines; the foot keeps only the price and the lock.
  const slip = enough && (
    <section className="border-t border-line pt-4" aria-label="Parlay slip">
      <h3 className="text-[13px] leading-5 text-ink-3">Your parlay</h3>
      <ul className="mt-2 space-y-1 text-[13px] leading-5 text-ink-2">
        {legs.map((l) => (
          <li key={l.market.id} className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate">{fmtSideLabel(legPhrase({ marketLabel: l.market.label, outcomeLabel: l.outcome.label, kind: l.market.kind }))}</span>
            <span className="num shrink-0 text-ink-3">{fmtOdds(l.outcome.odds)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-3 divide-y divide-line border-t border-line text-[13px]">
        <div className="flex items-baseline justify-between gap-3 py-2.5">
          <dt className="shrink-0 text-ink-3">Odds</dt>
          <dd className="num">
            {fmtOdds(price.odds)} · {fmtImplied(price.prob)} chance
          </dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 py-2.5">
          <dt className="shrink-0 text-ink-3">Pays</dt>
          <dd className="num">{payoutMultiple(price.odds)} to 1</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3 py-2.5">
          <dt className="shrink-0 text-ink-3">{words && view.visible ? "Playing for" : "Stake"}</dt>
          <dd className="min-w-0 break-words text-right">{view.stake}</dd>
        </div>
        {view.visible ? (
          <>
            {view.units && (
              <div className="py-2.5">
                <dt className="sr-only">Your side</dt>
                <dd className="num-md">{view.units}</dd>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3 py-2.5">
              <dt className="shrink-0 text-ink-3">If it hits</dt>
              <dd className={cn("min-w-0 break-words text-right text-yes", !words && "num")}>{view.win}</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 py-2.5">
              <dt className="shrink-0 text-ink-3">If a leg misses</dt>
              <dd className={cn("min-w-0 break-words text-right text-no", !words && "num")}>{view.lose}</dd>
            </div>
          </>
        ) : (
          // Same rule as the pick slip: outside the bet you get the odds and the multiple, never an amount.
          <div className="py-2.5">
            <dt className="sr-only">Amounts</dt>
            <dd className="text-ink-2">{view.note}</dd>
          </div>
        )}
      </dl>
      {view.visible && view.suggestPoints && <SwitchToPointsRow stakeType={stakeType} />}
      <p className="mt-1 text-[12px] leading-[1.45] text-ink-3">
        {posted ? "This parlay is already on the board. You lock at its posted price." : "It goes up as its own line, so a friend can take the other side."}
        {isIouStake(stakeType) ? ` ${IOU_DISCLAIMER}.` : ""}
      </p>
    </section>
  );

  const foot = (
    <div>
      {enough ? (
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-[13px] text-ink-3">
            <span className="num">{legs.length}</span> legs · pays <span className="num">{payoutMultiple(price.odds)}</span> to 1
          </span>
          <span className="num-lg shrink-0" aria-label={`Parlay odds ${fmtOdds(price.odds)}`}>
            {fmtOdds(price.odds)}
          </span>
        </p>
      ) : (
        <p className="text-[13px] leading-[1.45] text-ink-3">{legs.length === 1 ? "One more. A parlay needs at least two legs." : "Tap one side on two or more lines."}</p>
      )}
      {alreadyIn && (
        <p className="mt-2 text-[13px] text-ink" role="status">
          You&apos;re already in on this parlay.
        </p>
      )}
      {error && (
        <p className="mt-2 text-[13px] text-no" role="alert">
          {error}
        </p>
      )}
      <div className="mt-3">
        {loggedIn ? (
          <button
            type="button"
            onClick={lock}
            disabled={!enough || busy || alreadyIn}
            aria-busy={busy}
            className={cn("press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-bg disabled:opacity-40", busy && "opacity-70")}
          >
            <LockSimpleIcon size={18} aria-hidden />
            {busy ? "Locking…" : enough ? `Lock parlay at ${fmtOdds(price.odds)}` : "Lock parlay"}
          </button>
        ) : (
          <Link href={`/welcome?next=${encodeURIComponent(`/b/${slug}`)}`} className="press flex h-12 w-full items-center justify-center rounded-full bg-ink text-[15px] font-medium text-bg">
            Join to lock a parlay
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <Sheet open={open} onClose={onClose} title="Build a parlay" footer={foot}>
      <p className="text-[13px] leading-[1.45] text-ink-3">One side per line. It pays more because every leg has to hit.</p>
      <div className="mt-1 divide-y divide-line">
        {lines.map((m) => (
          <div key={m.id} data-parlay-line={m.id} className="py-4">
            <p className="mb-2.5 text-[13px] text-ink-3">{m.label}</p>
            <div role="radiogroup" aria-label={m.label} className="flex flex-wrap gap-2">
              {m.outcomes.map((o) => {
                const on = picked[m.id] === o.id;
                return (
                  <button
                    key={o.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={`${o.label} at ${fmtOdds(o.odds)}`}
                    disabled={!on && !picked[m.id] && full}
                    onClick={() => toggle(m.id, o.id)}
                    className="chip press max-w-full disabled:opacity-40"
                  >
                    <span className="truncate">{fmtSideLabel(o.label)}</span>
                    <span className="num opacity-70">{fmtOdds(o.odds)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {slip}
    </Sheet>
  );
}
