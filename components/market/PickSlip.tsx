"use client";

import { LockSimpleIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { pickAction, switchStakeToPointsAction } from "@/app/actions";
import { countStakeMismatch, fmtOdds, fmtSideLabel, slipView } from "@/lib/market-view";
import { DUR, EASE_IN, SPRING_SHEET } from "@/lib/motion";
import { IOU_DISCLAIMER, STAKES, isCustomStake, isIouStake, isStakeType } from "@/lib/stakes";
import { cn } from "@/lib/util";
import type { MarketView, OutcomeView } from "./types";

export type SlipLeg = { market: MarketView; outcome: OutcomeView; /** price when the user tapped */ seenOdds: number };

/**
 * Novig-style pick slip (§4.3). One leg at a time (one pick per market is the backend rule).
 * `variant="sheet"` is the phone bottom sheet; `variant="rail"` sits in the sticky desktop rail.
 * The slip never closes silently on an error.
 * Count stakes (meals) show whole units; if they can't match the odds, a quiet row suggests points.
 * `switchBetId` is passed on the bet page only for the creator while nobody else has picked: then the
 * row's "Switch to points" calls switchStakeToPointsAction (the server re-checks the rule atomically).
 * Everyone else, and the creator once a friend has picked, gets the row as an explanation only.
 */
export function PickSlip({
  leg,
  variant,
  stakeType,
  stakeAmount,
  stakeText,
  loggedIn,
  slug,
  onCancel,
  onLocked,
  switchBetId,
}: {
  leg: SlipLeg | null;
  variant: "sheet" | "rail";
  stakeType: string;
  /** null when the viewer can't see amounts (§4.6, canSeeAmounts): the server doesn't send it */
  stakeAmount: number | null;
  /** a custom stake's text; null for other stakes and whenever stakeAmount is null (same rule) */
  stakeText?: string | null;
  loggedIn: boolean;
  slug: string;
  onCancel: () => void;
  onLocked: (text: string) => void;
  /** the bet id when the viewing creator may still switch the stake to points (canSwitchStakeToPoints) */
  switchBetId?: string | null;
}) {
  const reduce = useReducedMotion();
  const body = leg && <SlipBody key={leg.outcome.id} leg={leg} stakeType={stakeType} stakeAmount={stakeAmount} stakeText={stakeText} loggedIn={loggedIn} slug={slug} onCancel={onCancel} onLocked={onLocked} switchBetId={switchBetId} />;
  if (variant === "rail") return body;
  return (
    <AnimatePresence>
      {leg && (
        <motion.div
          key="slip"
          role="dialog"
          aria-label="Pick slip"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, transition: { duration: DUR[2], ease: EASE_IN } }}
          transition={reduce ? { duration: DUR[3] } : SPRING_SHEET}
          // The one glass surface on the page: it floats above the bottom nav, never over it.
          className="fixed inset-x-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-[60] mx-auto max-w-md lg:hidden"
        >
          <div className="border border-line bg-surface-2/95 shadow-[inset_0_1px_0_rgb(255_255_255/0.04),0_12px_32px_-12px_rgb(0_0_0/0.7)] backdrop-blur-xl rounded-[14px] px-4 pb-3 pt-3.5">{body}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function SlipBody({
  leg,
  stakeType,
  stakeAmount,
  stakeText,
  loggedIn,
  slug,
  onCancel,
  onLocked,
  switchBetId,
}: {
  leg: SlipLeg;
  stakeType: string;
  stakeAmount: number | null;
  stakeText?: string | null;
  loggedIn: boolean;
  slug: string;
  onCancel: () => void;
  onLocked: (text: string) => void;
  switchBetId?: string | null;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const { market, outcome } = leg;
  const moved = outcome.odds !== leg.seenOdds;
  const view = slipView(stakeType, stakeAmount, outcome.odds, stakeText);
  // Custom stakes print words, not numbers: the rows wrap and drop the numeral face.
  const words = isCustomStake(stakeType);
  const already = market.myOutcomeId ? market.outcomes.find((o) => o.id === market.myOutcomeId) : null;
  const next = `/b/${slug}?pick=${outcome.id}`;

  function lock() {
    setError(null);
    start(async () => {
      const r = await pickAction({ outcomeId: outcome.id, localHour: new Date().getHours(), odds: outcome.odds });
      if (r?.error) {
        setError(r.error);
        // Most likely the line moved: bring the new price onto the slip.
        router.refresh();
        return;
      }
      if (typeof navigator !== "undefined" && navigator.vibrate) navigator.vibrate(10);
      onLocked(`${fmtSideLabel(outcome.label)} at ${fmtOdds(outcome.odds)}`);
      router.refresh();
    });
  }

  const [switchError, setSwitchError] = useState<string | null>(null);
  function switchToPoints() {
    if (!switchBetId || busy) return;
    setSwitchError(null);
    start(async () => {
      const r = await switchStakeToPointsAction(switchBetId);
      if (r?.error) setSwitchError(r.error);
      router.refresh();
    });
  }

  return (
    <div>
      <p className="truncate text-[13px] text-ink-3">{market.label}</p>
      <p className="mt-1 flex items-baseline justify-between gap-3">
        <span className="truncate text-[17px] leading-6 text-ink">{fmtSideLabel(outcome.label)}</span>
        <span className="num-lg shrink-0">{fmtOdds(outcome.odds)}</span>
      </p>

      {already && market.myOdds != null ? (
        <p className="mt-3 border-t border-line pt-3 text-[13px] text-ink">
          You&apos;re in: {fmtSideLabel(already.label)} at <span className="num">{fmtOdds(market.myOdds)}</span>
        </p>
      ) : (
        <>
          <dl className="mt-3 divide-y divide-line border-t border-line text-[13px]">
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
                  <dt className="shrink-0 text-ink-3">If you win</dt>
                  <dd className={cn("min-w-0 break-words text-right text-yes", !words && "num")}>{view.win}</dd>
                </div>
                <div className="flex items-baseline justify-between gap-3 py-2.5">
                  <dt className="shrink-0 text-ink-3">If you lose</dt>
                  <dd className={cn("min-w-0 break-words text-right text-no", !words && "num")}>{view.lose}</dd>
                </div>
              </>
            ) : (
              // §4.6: viewers outside the bet get the stake type only, never amounts, units or a win/lose line.
              <div className="py-2.5">
                <dt className="sr-only">Amounts</dt>
                <dd className="text-ink-2">{view.note}</dd>
              </div>
            )}
          </dl>
          {/* Shown whenever stakeTerms(...).suggestPoints is true for the selected price. The action is
              there only for the creator before anyone else picked; otherwise it's explanation only. */}
          {view.visible && view.suggestPoints && !switchError && <SwitchToPointsRow stakeType={stakeType} onSwitch={switchBetId ? switchToPoints : undefined} />}
          {switchError && (
            <p className="mt-2 text-[13px] text-ink-2" role="status">
              {switchError}
            </p>
          )}
          <p className="mt-1 text-[12px] leading-[1.45] text-ink-3">
            Odds lock at the current price.{isIouStake(stakeType) ? ` ${IOU_DISCLAIMER}.` : ""}
          </p>
          {moved && (
            <p className="mt-2 text-[13px] text-ink" role="status">
              Line moved to <span className="num">{fmtOdds(outcome.odds)}</span>. Lock at the new price?
            </p>
          )}
          {error && (
            <p className="mt-2 text-[13px] text-no" role="alert">
              {error === "This bet is closed" ? "This bet just closed. Your pick wasn't placed." : `${error} Try again.`}
            </p>
          )}
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={onCancel} className="press h-12 rounded-full border border-line px-5 text-[15px] text-ink-2 hover:text-ink">
              Cancel
            </button>
            {loggedIn ? (
              <button
                type="button"
                onClick={lock}
                disabled={busy}
                aria-busy={busy}
                className={cn("press flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-bg", busy && "opacity-70")}
              >
                <LockSimpleIcon size={18} aria-hidden />
                {busy ? "Locking…" : moved ? `Lock at ${fmtOdds(outcome.odds)}` : "Lock it in"}
              </button>
            ) : (
              <Link href={`/welcome?next=${encodeURIComponent(next)}`} className="press flex h-12 flex-1 items-center justify-center rounded-full bg-ink text-[15px] font-medium text-bg">
                Join to lock this pick
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Quiet row (§4.3): "Whole meals can't match these odds closely. Switch to points". The text button
 * only renders where the stake can still change: the create flow, and a posted bet's creator before
 * any friend has picked. Otherwise the row explains the rounding instead of offering a switch.
 */
export function SwitchToPointsRow({ stakeType, onSwitch, className }: { stakeType: string; onSwitch?: () => void; className?: string }) {
  const copy = countStakeMismatch(stakeType);
  if (!copy) return null;
  return (
    <p className={cn("mt-2 flex flex-wrap items-baseline gap-x-1 text-[13px] leading-[1.45] text-ink-2", className)}>
      <span>{copy}</span>
      {!onSwitch && <span>The stake is set for this bet, so it rounds to whole {isStakeType(stakeType) ? STAKES[stakeType].label.toLowerCase() : "units"}.</span>}
      {onSwitch && (
        <button type="button" onClick={onSwitch} className="min-h-11 text-ink underline decoration-line-strong underline-offset-4">
          Switch to points
        </button>
      )}
    </p>
  );
}

/** Desktop rail wrapper: sticky panel to the right of the market list. */
export function SlipRail({ children }: { children: ReactNode }) {
  return <aside className="glass sticky top-[72px] hidden self-start rounded-[14px] p-5 lg:block">{children}</aside>;
}
