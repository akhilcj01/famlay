"use client";

import { ScalesIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { clearDisputeAction, disputeAction, proposeSettlementAction, reopenAction, settleAction, voidAction, voteAction } from "@/app/actions";
import { parlayResult, type ParlayLeg } from "@/lib/parlay";
import { cn } from "@/lib/util";
import type { Tally } from "@/lib/votes";
import { Monogram } from "./market/Monogram";
import { Sheet } from "./market/Sheet";

/** `legs` is set on a parlay: its result is never entered, it follows its legs (lib/parlay.ts parlayResult). */
type SMarket = { id: string; key?: string; label: string; legs?: ParlayLeg[] | null; outcomes: { key: string; label: string }[] };

const isParlay = (m: SMarket) => !!m.legs?.length;

/**
 * What a parlay comes to under the results entered so far for its legs: an outcome key or "PUSH",
 * or null while a leg is still open and none has lost. The server derives the same thing at settle.
 */
function parlayOutcome(m: SMarket, markets: SMarket[], results: Record<string, string>): string | null {
  const byKey: Record<string, string> = {};
  for (const x of markets) if (!isParlay(x) && x.key && results[x.id]) byKey[x.key] = results[x.id];
  const legs = m.legs ?? [];
  if (legs.some((l) => byKey[l.key] && byKey[l.key] !== "PUSH" && byKey[l.key] !== l.outcome)) return "no";
  if (legs.some((l) => !byKey[l.key])) return null;
  return parlayResult(legs, byKey);
}

const resultLabel = (m: SMarket, k: string | null | undefined) => (k === "PUSH" ? "Push" : (m.outcomes.find((o) => o.key === k)?.label ?? "–"));

export type ProposalView = {
  id: string;
  proposer: string;
  results: Record<string, string>;
  tally: Tally;
  myVote: "CONFIRM" | "DISPUTE" | null;
  votes: { username: string; userId?: string; vote: string; reason: string | null }[];
};

function useAct() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string } | undefined>, after?: () => void) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r?.error) setError(r.error);
      else {
        after?.();
        router.refresh();
      }
    });
  return { error, pending, run };
}

const btnPrimary = "press h-12 rounded-full bg-ink px-5 text-[15px] font-medium text-bg disabled:opacity-40";
const btnSecondary = "press h-12 rounded-full border border-line bg-surface-2 px-5 text-[15px] font-medium text-ink hover:bg-surface-3 disabled:opacity-40";
const btnText = "h-11 text-[13px] text-ink-3 underline-offset-4 hover:text-ink hover:underline disabled:opacity-40 disabled:no-underline";
const input = "h-11 w-full rounded-full border border-line bg-surface-2 px-4 text-[15px] outline-none placeholder:text-ink-3 focus:border-line-strong";

function ResultPicker({ markets, results, setResults }: { markets: SMarket[]; results: Record<string, string>; setResults: (f: (r: Record<string, string>) => Record<string, string>) => void }) {
  return (
    <div className="divide-y divide-line">
      {markets.map((m) =>
        isParlay(m) ? (
          // A parlay is not asked for: it follows its legs.
          <div key={m.id} data-settle-parlay={m.id} className="py-4 first:pt-1">
            <p className="mb-1.5 text-[13px] text-ink-3">{m.label}</p>
            <p className="text-[13px] leading-[1.45] text-ink-2">
              Follows its legs
              {parlayOutcome(m, markets, results) != null ? (
                <>
                  : <span className="text-ink">{resultLabel(m, parlayOutcome(m, markets, results))}</span>
                </>
              ) : (
                ". Nothing to pick here."
              )}
            </p>
          </div>
        ) : (
          <div key={m.id} data-settle-market={m.id} className="py-4 first:pt-1">
            <p className="mb-2.5 text-[13px] text-ink-3">{m.label}</p>
            <div role="radiogroup" aria-label={m.label} className="flex flex-wrap gap-2">
              {[...m.outcomes, { key: "PUSH", label: "Push" }].map((o) => (
                <button
                  key={o.key}
                  type="button"
                  role="radio"
                  aria-checked={results[m.id] === o.key}
                  onClick={() => setResults((r) => ({ ...r, [m.id]: o.key }))}
                  className="chip"
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ),
      )}
    </div>
  );
}

/**
 * Creator tools and settlement: settle sheet (creator mode), propose + vote card (group vote),
 * dispute flag, and the creator-only Reopen (disabled with its reason once anything is paid).
 */
export function SettlePanel({
  betId,
  mode,
  status,
  isCreator,
  isParticipant,
  disputed,
  canReopen,
  reopenBlockedReason,
  markets,
  proposal,
}: {
  betId: string;
  mode: string;
  status: string;
  isCreator: boolean;
  isParticipant: boolean;
  disputed: boolean;
  canReopen: boolean;
  /** "Can't reopen: TJ already marked 1 meal paid. …" when a debt was marked paid */
  reopenBlockedReason?: string | null;
  markets: SMarket[];
  proposal: ProposalView | null;
}) {
  const { error, pending, run } = useAct();
  const [sheet, setSheet] = useState(false);
  const [confirmVoid, setConfirmVoid] = useState(false);
  const [confirmReopen, setConfirmReopen] = useState(false);
  const [results, setResults] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [disputing, setDisputing] = useState(false);
  // Only hand-settled lines need an answer; parlays are derived from them.
  const byHand = markets.filter((m) => !isParlay(m));
  const ready = byHand.every((m) => results[m.id]);
  const entered = Object.fromEntries(byHand.filter((m) => results[m.id]).map((m) => [m.id, results[m.id]]));
  const vote = mode === "VOTE";

  const err = error && (
    <p className="mt-2 text-[13px] text-no" role="alert">
      {error}
    </p>
  );

  // ---------- Settled ----------
  if (status === "SETTLED") {
    const reopen = isCreator && (
      <div>
        {canReopen ? (
          <button type="button" disabled={pending} onClick={() => setConfirmReopen(true)} className={btnText}>
            Reopen bet
          </button>
        ) : (
          <div>
            <button type="button" disabled className={btnText} aria-describedby="reopen-why">
              Reopen bet
            </button>
            <p id="reopen-why" className="text-[13px] leading-[1.45] text-ink-3">
              {reopenBlockedReason ?? "Can't reopen: a debt from this bet was already marked paid."}
            </p>
          </div>
        )}
        <Sheet
          open={confirmReopen}
          onClose={() => setConfirmReopen(false)}
          title="Reopen this bet?"
          footer={
            <div className="flex gap-2">
              <button type="button" onClick={() => setConfirmReopen(false)} className={cn(btnSecondary, "flex-1")}>
                Keep it settled
              </button>
              <button type="button" disabled={pending} onClick={() => run(() => reopenAction(betId), () => setConfirmReopen(false))} className={cn(btnPrimary, "flex-1")}>
                {pending ? "Saving…" : "Reopen"}
              </button>
            </div>
          }
        >
          <p className="text-[15px] leading-[1.5] text-ink-2">The result and the IOUs from it are cleared.</p>
          {err}
        </Sheet>
      </div>
    );
    if (disputed)
      return (
        <div>
          <p className="flex items-center gap-2 text-[15px] text-ink">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
            <span className="sr-only">DISPUTED</span>
            Someone thinks this was settled wrong
          </p>
          <p className="mt-1 text-[13px] text-ink-3">Sort it out in the group chat.</p>
          {isCreator && (
            <div className="mt-3 flex items-center gap-4">
              <button type="button" disabled={pending} onClick={() => run(() => clearDisputeAction(betId))} className={btnSecondary}>
                Stand by result
              </button>
              {reopen}
            </div>
          )}
          {!confirmReopen && err}
        </div>
      );
    if (isCreator) return reopen;
    if (!isParticipant) return null;
    return disputing ? (
      <div>
        <p className="text-[15px] text-ink">Dispute this result?</p>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          placeholder="What happened? (optional)"
          className={cn(input, "mt-3")}
        />
        <div className="mt-3 flex gap-2">
          <button type="button" onClick={() => setDisputing(false)} className={btnSecondary}>
            Cancel
          </button>
          <button type="button" disabled={pending} onClick={() => run(() => disputeAction({ betId, reason }))} className={cn(btnPrimary, "flex-1")}>
            Flag dispute
          </button>
        </div>
        {err}
      </div>
    ) : (
      <button type="button" onClick={() => setDisputing(true)} className={btnText}>
        Think this was settled wrong? Dispute it
      </button>
    );
  }
  if (status !== "OPEN") return null;

  const voidSheet = isCreator && (
    <Sheet
      open={confirmVoid}
      onClose={() => setConfirmVoid(false)}
      title="Void this bet?"
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={() => setConfirmVoid(false)} className={cn(btnSecondary, "flex-1")}>
            Keep it
          </button>
          <button type="button" disabled={pending} onClick={() => run(() => voidAction(betId), () => setConfirmVoid(false))} className="press h-12 flex-1 rounded-full bg-no text-[15px] font-medium text-no-ink disabled:opacity-40">
            {pending ? "Saving…" : "Void bet"}
          </button>
        </div>
      }
    >
      <p className="text-[15px] leading-[1.5] text-ink-2">Nobody wins or loses. Everyone in the bet will see it was voided.</p>
      {err}
    </Sheet>
  );

  // ---------- Group vote: a proposal is up ----------
  if (vote && proposal) {
    const t = proposal.tally;
    const segments = [...Array(t.confirms).fill("c"), ...Array(t.disputes).fill("d"), ...Array(Math.max(0, t.eligible - t.confirms - t.disputes)).fill("p")] as ("c" | "d" | "p")[];
    return (
      <div>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[15px] text-ink">{proposal.proposer} says:</p>
          {disputed && (
            <span className="flex items-center gap-1.5 text-[13px] text-gold">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden />
              Disputed
            </span>
          )}
        </div>
        <ul className="mt-1 divide-y divide-line">
          {markets.map((m) => {
            const k = isParlay(m) ? (parlayOutcome(m, markets, proposal.results) ?? proposal.results[m.id]) : proposal.results[m.id];
            const label = resultLabel(m, k);
            return (
              <li key={m.id} className="flex justify-between gap-3 py-2.5 text-[13px]">
                <span className="truncate text-ink-3">{m.label}</span>
                <span className="shrink-0 text-ink">{label}</span>
              </li>
            );
          })}
        </ul>
        <div className="mt-3">
          <div className="flex items-baseline justify-between text-[13px] text-ink-3">
            <span className="text-ink-2">
              <span className="num-lg mr-1.5 text-ink">
                {t.confirms} of {t.eligible}
              </span>
              confirmed
            </span>
            <span className="num">majority needed: {t.needed}</span>
          </div>
          <div className="mt-2.5 flex gap-[3px]" aria-hidden>
            {segments.map((s, i) => (
              <span key={i} className={cn("h-2 flex-1 rounded-full", s === "c" ? "bg-ink" : s === "d" ? "bg-no" : "bg-surface-3")} />
            ))}
          </div>
        </div>
        {proposal.votes.some((v) => v.reason) && (
          <ul className="mt-3 space-y-1.5 text-[13px] text-ink-2">
            {proposal.votes
              .filter((v) => v.reason)
              .map((v) => (
                <li key={v.username} className="flex items-center gap-2">
                  <Monogram id={v.userId ?? v.username} name={v.username} size={20} />
                  {v.username}: &ldquo;{v.reason}&rdquo;
                </li>
              ))}
          </ul>
        )}
        {isParticipant && (
          <>
            {proposal.myVote == null && (
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={200}
                placeholder="Reason if you dispute (optional)"
                className={cn(input, "mt-4")}
              />
            )}
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={pending || proposal.myVote === "DISPUTE"} onClick={() => run(() => voteAction({ proposalId: proposal.id, vote: "DISPUTE", reason }))} className={cn(btnSecondary, "flex-1")}>
                {proposal.myVote === "DISPUTE" ? "Disputed" : "Dispute"}
              </button>
              <button type="button" disabled={pending || proposal.myVote === "CONFIRM"} onClick={() => run(() => voteAction({ proposalId: proposal.id, vote: "CONFIRM" }))} className={cn(btnPrimary, "flex-1")}>
                {proposal.myVote === "CONFIRM" ? "Confirmed" : "Confirm"}
              </button>
            </div>
          </>
        )}
        {isCreator && (
          <button type="button" onClick={() => setConfirmVoid(true)} className={cn(btnText, "mt-2")}>
            Void bet
          </button>
        )}
        {error && <p className="mt-2 text-[13px] text-no">Vote didn&apos;t save. {error}</p>}
        {voidSheet}
      </div>
    );
  }

  const canAct = vote ? isParticipant : isCreator;
  if (!canAct)
    return (
      <p className="text-[13px] leading-[1.45] text-ink-3">
        {vote ? "Settles by group vote. Anyone with a pick can propose the result." : "The creator settles this one."}
        {disputed && <span className="ml-1 text-gold">Last vote didn&apos;t pass.</span>}
      </p>
    );

  return (
    <div>
      {disputed && <p className="mb-3 text-[13px] text-ink-2">Vote didn&apos;t pass · propose again.</p>}
      <div className="flex items-center gap-4">
        <button type="button" onClick={() => setSheet(true)} className={cn(btnSecondary, "flex items-center justify-center gap-2")}>
          <ScalesIcon size={18} aria-hidden />
          {vote ? "Propose result" : "Settle bet"}
        </button>
        {isCreator && (
          <button type="button" onClick={() => setConfirmVoid(true)} className={btnText}>
            Void bet
          </button>
        )}
      </div>
      <Sheet
        open={sheet}
        onClose={() => setSheet(false)}
        title={vote ? "Propose the result" : "Settle this bet"}
        footer={
          <div>
            {ready && (
              <p className="mb-3 text-[13px] text-ink-3">
                {vote ? "A majority of everyone with a pick has to confirm." : "Everyone in the bet will see this."}
              </p>
            )}
            {err}
            <button
              type="button"
              onClick={() => run(() => (vote ? proposeSettlementAction(betId, entered) : settleAction(betId, entered)), () => setSheet(false))}
              disabled={!ready || pending}
              className={cn(btnPrimary, "mt-1 w-full")}
            >
              {pending ? "Saving…" : vote ? "Propose" : "Confirm result"}
            </button>
          </div>
        }
      >
        <ResultPicker markets={markets} results={results} setResults={setResults} />
      </Sheet>
      {voidSheet}
    </div>
  );
}
