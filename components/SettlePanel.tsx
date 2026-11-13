"use client";

import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { clearDisputeAction, disputeAction, proposeSettlementAction, reopenAction, settleAction, voidAction, voteAction } from "@/app/actions";
import { cn } from "@/lib/util";
import type { Tally } from "@/lib/votes";

type SMarket = { id: string; label: string; outcomes: { key: string; label: string }[] };

export type ProposalView = {
  id: string;
  proposer: string;
  results: Record<string, string>;
  tally: Tally;
  myVote: "CONFIRM" | "DISPUTE" | null;
  votes: { username: string; emoji: string; vote: string; reason: string | null }[];
};

function useAct() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ error?: string } | undefined>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r?.error) setError(r.error);
      else router.refresh();
    });
  return { error, pending, run };
}

function ResultPicker({ markets, results, setResults }: { markets: SMarket[]; results: Record<string, string>; setResults: (f: (r: Record<string, string>) => Record<string, string>) => void }) {
  return (
    <div className="mt-3 space-y-4">
      {markets.map((m) => (
        <div key={m.id} data-settle-market={m.id}>
          <p className="mb-1.5 text-xs text-mute">{m.label}</p>
          <div className="flex flex-wrap gap-1.5">
            {[...m.outcomes, { key: "PUSH", label: "Push / void" }].map((o) => (
              <button
                key={o.key}
                onClick={() => setResults((r) => ({ ...r, [m.id]: o.key }))}
                className={cn(
                  "rounded-lg border px-3 py-2 text-xs font-semibold transition",
                  results[m.id] === o.key ? (o.key === "PUSH" ? "border-mute bg-white/10" : "border-yes bg-yes-dim text-yes") : "border-line text-ink/80",
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function SettlePanel({
  betId,
  mode,
  status,
  isCreator,
  isParticipant,
  disputed,
  canReopen,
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
  markets: SMarket[];
  proposal: ProposalView | null;
}) {
  const { error, pending, run } = useAct();
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [disputing, setDisputing] = useState(false);
  const ready = markets.every((m) => results[m.id]);
  const vote = mode === "VOTE";

  const err = error && (
    <p className="mt-3 text-xs text-no" role="alert">
      {error}
    </p>
  );

  // ---------- Settled: dispute flag ----------
  if (status === "SETTLED") {
    if (disputed)
      return (
        <div className="rounded-2xl border border-no/40 bg-no-dim p-4">
          <p className="text-sm font-bold text-no">⚠️ Result disputed</p>
          <p className="mt-1 text-xs text-ink/80">Someone thinks this was settled wrong. Sort it out in the group chat.</p>
          {isCreator && (
            <div className="mt-3 flex gap-2">
              <button disabled={pending} onClick={() => run(() => clearDisputeAction(betId))} className="flex-1 rounded-xl border border-line py-2.5 text-xs font-semibold">
                Stand by result
              </button>
              {canReopen && (
                <button
                  disabled={pending}
                  onClick={() => confirm("Reopen and re-settle? All results and debts from this bet are cleared.") && run(() => reopenAction(betId))}
                  className="flex-1 rounded-xl bg-no py-2.5 text-xs font-black uppercase tracking-wider text-black"
                >
                  Reopen
                </button>
              )}
            </div>
          )}
          {err}
        </div>
      );
    if (!isParticipant || isCreator) return null;
    return disputing ? (
      <div className="rounded-2xl border border-line bg-panel p-4">
        <p className="text-sm font-bold">Dispute this result?</p>
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={200}
          placeholder="What happened? (optional)"
          className="mt-2 w-full rounded-xl border border-line bg-black/40 px-3 py-2 text-sm outline-none focus:border-no"
        />
        <div className="mt-3 flex gap-2">
          <button onClick={() => setDisputing(false)} className="rounded-xl border border-line px-4 py-2.5 text-xs font-semibold text-mute">
            Cancel
          </button>
          <button disabled={pending} onClick={() => run(() => disputeAction({ betId, reason }))} className="flex-1 rounded-xl bg-no py-2.5 text-xs font-black uppercase tracking-wider text-black">
            Flag dispute
          </button>
        </div>
        {err}
      </div>
    ) : (
      <button onClick={() => setDisputing(true)} className="w-full text-center text-xs font-semibold text-mute underline-offset-2 hover:text-no hover:underline">
        Think this was settled wrong? Dispute it
      </button>
    );
  }
  if (status !== "OPEN") return null;

  const voidBtn = isCreator && (
    <button
      onClick={() => confirm("Void this bet? Nobody wins or loses.") && run(() => voidAction(betId))}
      disabled={pending}
      className="rounded-xl border border-line px-3 py-3 text-xs font-semibold text-mute"
    >
      Void bet
    </button>
  );

  // ---------- Group vote: a proposal is up ----------
  if (vote && proposal) {
    const t = proposal.tally;
    return (
      <div className={cn("rounded-2xl border p-4", disputed ? "border-no/40" : "border-gold/40", "bg-panel")}>
        <div className="flex items-center justify-between">
          <p className="text-sm font-bold text-gold">🗳 Result up for a vote</p>
          {disputed && <span className="rounded-full bg-no-dim px-2 py-0.5 text-[10px] font-bold text-no">DISPUTED</span>}
        </div>
        <p className="mt-0.5 text-xs text-mute">{proposal.proposer} says:</p>
        <ul className="mt-2 space-y-1">
          {markets.map((m) => {
            const k = proposal.results[m.id];
            const label = k === "PUSH" ? "Push / void" : m.outcomes.find((o) => o.key === k)?.label ?? "—";
            return (
              <li key={m.id} className="flex justify-between gap-3 text-sm">
                <span className="truncate text-mute">{m.label}</span>
                <span className="shrink-0 font-semibold text-yes">{label}</span>
              </li>
            );
          })}
        </ul>
        <div className="mt-3">
          <div className="flex justify-between text-[11px] text-mute">
            <span className="num">
              {t.confirms} confirm · {t.disputes} dispute
            </span>
            <span className="num">
              {t.needed} of {t.eligible} needed
            </span>
          </div>
          <div className="mt-1 flex h-1.5 overflow-hidden rounded-full bg-white/5">
            <motion.div className="bg-yes" initial={{ width: 0 }} animate={{ width: `${(t.confirms / t.eligible) * 100}%` }} />
            <motion.div className="ml-auto bg-no" initial={{ width: 0 }} animate={{ width: `${(t.disputes / t.eligible) * 100}%` }} />
          </div>
        </div>
        {proposal.votes.some((v) => v.reason) && (
          <ul className="mt-2 space-y-1 text-[11px] text-mute">
            {proposal.votes
              .filter((v) => v.reason)
              .map((v) => (
                <li key={v.username}>
                  {v.emoji} {v.username}: “{v.reason}”
                </li>
              ))}
          </ul>
        )}
        {isParticipant && (
          <>
            {proposal.myVote !== "CONFIRM" && proposal.myVote !== "DISPUTE" && (
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={200}
                placeholder="Reason if you dispute (optional)"
                className="mt-3 w-full rounded-xl border border-line bg-black/40 px-3 py-2 text-sm outline-none focus:border-yes"
              />
            )}
            <div className="mt-3 flex gap-2">
              {voidBtn}
              <button
                disabled={pending || proposal.myVote === "DISPUTE"}
                onClick={() => run(() => voteAction({ proposalId: proposal.id, vote: "DISPUTE", reason }))}
                className="flex-1 rounded-xl border border-no/50 py-3 text-xs font-black uppercase tracking-wider text-no disabled:opacity-40"
              >
                {proposal.myVote === "DISPUTE" ? "Disputed" : "Dispute"}
              </button>
              <button
                disabled={pending || proposal.myVote === "CONFIRM"}
                onClick={() => run(() => voteAction({ proposalId: proposal.id, vote: "CONFIRM" }))}
                className="flex-1 rounded-xl bg-yes py-3 text-xs font-black uppercase tracking-wider text-black disabled:opacity-40"
              >
                {proposal.myVote === "CONFIRM" ? "Confirmed ✓" : "Confirm"}
              </button>
            </div>
          </>
        )}
        {err}
      </div>
    );
  }

  const canAct = vote ? isParticipant : isCreator;
  if (!canAct)
    return (
      <p className="text-center text-xs text-mute">
        {vote ? "Settles by group vote: anyone with a pick can propose the result." : "The creator settles this one."}
        {disputed && <span className="ml-1 font-semibold text-no">· Last vote was disputed</span>}
      </p>
    );

  if (!open)
    return (
      <div className="space-y-2">
        {disputed && <p className="text-center text-xs font-semibold text-no">⚠️ The last proposed result was voted down. Propose again.</p>}
        <button onClick={() => setOpen(true)} className="w-full rounded-xl border border-gold/40 bg-gold/10 py-3 text-sm font-bold text-gold active:scale-[0.99]">
          {vote ? "🗳 Propose the result" : "⚖️ Settle this bet"}
        </button>
      </div>
    );

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-gold/40 bg-panel p-4">
      <p className="text-sm font-bold text-gold">What happened?</p>
      {vote && <p className="mt-0.5 text-xs text-mute">A majority of everyone with a pick has to confirm before it pays out.</p>}
      <ResultPicker markets={markets} results={results} setResults={setResults} />
      {err}
      <div className="mt-4 flex gap-2">
        {voidBtn}
        <button
          onClick={() => run(() => (vote ? proposeSettlementAction(betId, results) : settleAction(betId, results)))}
          disabled={!ready || pending}
          className="flex-1 rounded-xl bg-gold py-3 text-sm font-black uppercase tracking-wider text-black disabled:opacity-40"
        >
          {pending ? "Sending…" : vote ? "Put it to a vote" : "Settle & pay out"}
        </button>
      </div>
    </motion.div>
  );
}
