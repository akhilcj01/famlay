"use client";

import { pctOf } from "@/lib/odds/american";
import { CheckIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { fmtImplied, fmtOdds, fmtSideLabel, hasMovement, moveFromHistory, outcomeTone } from "@/lib/market-view";
import { cn } from "@/lib/util";
import { Delta } from "./Delta";
import { AvatarStack, Monogram } from "./Monogram";
import { OutcomeRow } from "./OutcomeRow";
import { priceCapsule } from "./PriceButton";
import { SettleRule } from "./SettleRule";
import { Sparkline } from "./Sparkline";
import { SplitBar, Stamp } from "./SplitBar";
import type { MarketView, OutcomeView } from "./types";

type Tone = "yes" | "no" | "neutral";

/**
 * One market, drawn straight on the canvas. `hero` is the bet's lead market: a two-way market
 * becomes "the line" (both sides, implied % in hero numerals, American odds, the split bar) and a
 * settled one leads with the winner. Every other market is a label plus hairline-free outcome rows.
 * Used on the bet page (live), the invite landing (quotes), the composer (preview).
 * `children` sit under the rule (friends' prices, review controls).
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
  hero,
  hideLabel,
  flush,
  personIds,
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
  /** prices as quotes, no buttons (the logged-out invite landing picks in its action dock) */
  quoteOnly?: boolean;
  /** the bet's lead market: the one hero on the page */
  hero?: boolean;
  /** the label repeats the page title right above it: keep it for screen readers only */
  hideLabel?: boolean;
  /** no horizontal padding: the market sits on the page gutter, not inside a surface */
  flush?: boolean;
  /** lowercased username -> user id, so a side named after a person gets that person's monogram color */
  personIds?: Record<string, string>;
  children?: ReactNode;
  className?: string;
}) {
  const keys = market.outcomes.map((o) => o.key);
  const everyone = market.outcomes.flatMap((o) => o.pickers);
  const settled = market.result != null;
  const decided = settled && market.result !== "PUSH";
  const mine = market.outcomes.find((o) => o.id === market.myOutcomeId);
  const takers = mine ? market.outcomes.filter((o) => o.id !== mine.id).flatMap((o) => o.pickers).filter((p) => p.id !== meId) : [];
  const canPick = open && !settled && !market.myOutcomeId && !!onPick;
  const twoWay = market.outcomes.length === 2;
  const stateOf = (o: OutcomeView) => (decided ? (market.result === o.key ? ("won" as const) : ("lost" as const)) : null);
  const lead = market.outcomes[0];
  // Sides get circles only when the market is between people this page knows (never "Yes", "Sub-2", "Over 18.5").
  const idOf = (o: OutcomeView) => personIds?.[o.label.trim().toLowerCase()];
  const people = outcomeTone(keys, keys[0] ?? "") === "neutral" && market.outcomes.some((o) => idOf(o));
  const showSpark = hero && !settled && !!lead && lead.history.length > 2 && hasMovement(lead.history);

  return (
    <section className={cn(flush ? "" : "px-4 py-4", dimmed && "opacity-40", className)} aria-label={market.label}>
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className={hideLabel ? "sr-only" : hero ? "text-[13px] leading-5 text-ink-3" : "text-[15px] leading-5 text-ink"}>{market.label}</h3>
          {hideLabel && <p className="text-[13px] leading-5 text-ink-3">{settled ? "Result" : "The line"}</p>}
          {market.offeredBy && (
            <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-ink-3">
              <Monogram id={offeredById ?? market.offeredBy} name={market.offeredBy} size={20} />
              Offered by {market.offeredBy}
            </p>
          )}
        </div>
        {market.result === "PUSH" ? (
          <Stamp kind="push" />
        ) : everyone.length > 0 ? (
          <span className="num shrink-0 text-[13px] leading-5 text-ink-3">{everyone.length} in</span>
        ) : null}
      </header>

      {hero && decided ? (
        <ResultRows outcomes={market.outcomes} winnerKey={market.result!} personIds={personIds} person={people} />
      ) : hero && twoWay ? (
        <div className="mt-4">
          <div className="grid grid-cols-2 items-start gap-4">
            {market.outcomes.map((o, i) => (
              <DuelSide
                key={o.id}
                outcome={o}
                right={i === 1}
                tone={outcomeTone(keys, o.key)}
                selected={selectedOutcomeId === o.id}
                locked={market.myOutcomeId === o.id}
                canPick={canPick}
                quoteOnly={quoteOnly}
                note={notes?.[o.id]}
                person={people}
                personId={idOf(o)}
                onPick={canPick ? () => onPick?.(o.id) : undefined}
              />
            ))}
          </div>
          <SplitBar left={lead.prob / (lead.prob + market.outcomes[1].prob || 1)} className="mt-4" />
        </div>
      ) : (
        <div className={cn(hero ? "mt-3" : "mt-2")}>
          {market.outcomes.map((o) => (
            <OutcomeRow
              key={o.id}
              outcome={o}
              tone={outcomeTone(keys, o.key)}
              selected={selectedOutcomeId === o.id}
              locked={market.myOutcomeId === o.id}
              disabled={!canPick}
              state={stateOf(o)}
              note={notes?.[o.id]}
              onPick={canPick ? () => onPick?.(o.id) : undefined}
              quoteOnly={quoteOnly}
              share={!twoWay}
            />
          ))}
          {twoWay && !decided && <SplitBar left={lead.prob / (lead.prob + market.outcomes[1].prob || 1)} thin className="mt-2" />}
        </div>
      )}

      {showSpark && (
        <div className="mt-5">
          <Sparkline values={lead.history} height={40} className="w-full" label={`${lead.label} price history`} />
          <p className="mt-2 text-[12px] text-ink-3">{fmtSideLabel(lead.label)}, since the open</p>
        </div>
      )}

      {mine && market.myOdds != null && (
        <p className="mt-4 text-[13px] leading-[1.45] text-ink-3">
          <span className="text-ink">
            You&apos;re in: {fmtSideLabel(mine.label)} at <span className="num">{fmtOdds(market.myOdds)}</span>
          </span>
          {!settled && (
            <>
              {" · "}
              {takers.length ? (
                <span>
                  <span className="text-ink-2">{takers[0].username}</span>
                  {takers.length > 1 ? ` and ${takers.length - 1} more took` : " took"} the other side
                </span>
              ) : (
                "Waiting for someone to take the other side"
              )}
            </>
          )}
        </p>
      )}

      <div className={mine && market.myOdds != null ? "mt-1.5" : "mt-4"}>
        <SettleRule text={market.rule} prefix={hideMeta ? null : market.sourceTag} />
      </div>
      {children}
    </section>
  );
}

/** One end of the line: side name with its circle, implied % in hero numerals, the price capsule. */
function DuelSide({
  outcome,
  right,
  tone,
  selected,
  locked,
  canPick,
  quoteOnly,
  note,
  person,
  personId,
  onPick,
}: {
  outcome: OutcomeView;
  right?: boolean;
  tone: Tone;
  selected?: boolean;
  locked?: boolean;
  canPick: boolean;
  quoteOnly?: boolean;
  note?: string | null;
  person?: boolean;
  personId?: string;
  onPick?: () => void;
}) {
  const label = fmtSideLabel(outcome.label);
  const pct = pctOf(outcome.prob);
  const move = moveFromHistory(outcome.history, outcome.prob);
  const idle = !canPick && !selected && !locked;
  const body = (
    <>
      <span className={cn("flex min-w-0 max-w-full items-center gap-2", right && "flex-row-reverse")}>
        {person && <Monogram id={personId ?? outcome.label} name={outcome.label} size={24} />}
        <span className="truncate text-[15px] leading-6 text-ink">{label}</span>
      </span>
      <span className={cn("mt-2 flex items-baseline gap-2", right && "flex-row-reverse")}>
        <span className="num-hero text-ink">
          {pct}
          <span className="ml-0.5 align-top text-[24px] leading-[1.3] text-ink-3">%</span>
        </span>
        <Delta move={move} />
      </span>
      <span className={cn("mt-3 flex items-center gap-2", right && "flex-row-reverse")}>
        <span className={priceCapsule({ tone, selected, locked, quiet: idle })}>
          {locked && <CheckIcon size={13} className="-ml-1" aria-hidden />}
          {fmtOdds(outcome.odds)}
        </span>
        <AvatarStack people={outcome.pickers} />
      </span>
      {note && <span className="mt-2 block max-w-full truncate text-[13px] text-ink-3">{note}</span>}
    </>
  );
  const cls = cn("flex min-w-0 flex-col rounded-[10px]", right ? "items-end text-right" : "items-start text-left");
  if (quoteOnly)
    return (
      <div className={cls} aria-label={`${label} at ${fmtOdds(outcome.odds)}${selected ? ", your pick" : ""}`}>
        {body}
      </div>
    );
  return (
    <button
      type="button"
      onClick={canPick ? onPick : undefined}
      aria-disabled={!canPick || undefined}
      aria-pressed={selected || locked || false}
      aria-label={`${outcome.label} at ${fmtOdds(outcome.odds)}`}
      className={cn(cls, "press outline-offset-4", canPick ? "cursor-pointer" : "cursor-default")}
    >
      {body}
    </button>
  );
}

/** Settled lead market: the winner is the hero, everyone else drops to 40%. */
function ResultRows({ outcomes, winnerKey, personIds, person }: { outcomes: OutcomeView[]; winnerKey: string; personIds?: Record<string, string>; person: boolean }) {
  const winner = outcomes.find((o) => o.key === winnerKey);
  const rest = outcomes.filter((o) => o.key !== winnerKey);
  return (
    <div className="mt-3">
      {winner && (
        <div className="flex items-center gap-3">
          {person && <Monogram id={personIds?.[winner.label.trim().toLowerCase()] ?? winner.label} name={winner.label} size={40} />}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2.5">
              <span className="truncate text-[28px] leading-[1.15] tracking-[-0.02em] text-ink">{fmtSideLabel(winner.label)}</span>
              <Stamp kind="won" />
            </p>
            <p className="num mt-1 flex items-center gap-2 text-[13px] text-ink-3">
              Closed at {fmtImplied(winner.prob)} · {fmtOdds(winner.odds)}
            </p>
          </div>
        </div>
      )}
      <ul className="mt-4 space-y-2 opacity-40">
        {rest.map((o) => (
          <li key={o.id} className="flex items-center gap-2 text-[15px] text-ink">
            {person && <Monogram id={personIds?.[o.label.trim().toLowerCase()] ?? o.label} name={o.label} size={24} />}
            <span className="min-w-0 flex-1 truncate">{fmtSideLabel(o.label)}</span>
            <span className="num text-[13px] text-ink-2">
              {fmtImplied(o.prob)} · {fmtOdds(o.odds)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
