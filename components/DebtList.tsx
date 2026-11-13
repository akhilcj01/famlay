"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { markPaidAction, unmarkPaidAction } from "@/app/actions";
import { formatStake } from "@/lib/stakes";
import { cn } from "@/lib/util";

export type Debt = {
  id: string;
  amount: number;
  stakeType: string;
  paidAt: string | null;
  /** viewer marked it paid and is inside the 24h undo window (computed server-side) */
  canUnmark?: boolean;
  from: { id: string; username: string; emoji: string };
  to: { id: string; username: string; emoji: string };
};

/**
 * Who owes whom, with "mark paid / settled up" for anyone on either side of the debt, and a
 * 24h "Not settled?" undo for whoever marked it.
 */
export function DebtList({ debts, meId }: { debts: Debt[]; meId: string | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [justPaid, setJustPaid] = useState<string | null>(null);

  function unpay(id: string) {
    start(async () => {
      setError(null);
      const r = await unmarkPaidAction([id]);
      if (r?.error) setError(r.error);
      else {
        setJustPaid(null);
        router.refresh();
      }
    });
  }

  function pay(ids: string[]) {
    start(async () => {
      setError(null);
      const r = await markPaidAction(ids);
      if (r?.error) setError(r.error);
      else {
        setJustPaid(ids[0]);
        if (navigator.vibrate) navigator.vibrate(20);
        router.refresh();
      }
    });
  }

  return (
    <div className="space-y-1.5">
      {debts.map((t) => {
        const mine = meId === t.from.id || meId === t.to.id;
        const paid = !!t.paidAt;
        const settleable = t.stakeType === "MONEY" || t.stakeType === "MEALS" || t.stakeType === "CENTS";
        return (
          <motion.div
            key={t.id}
            layout
            className={cn("flex items-center gap-2 rounded-xl border border-line bg-panel px-3.5 py-2.5 text-sm", paid && "opacity-60")}
          >
            <span>{t.from.emoji}</span>
            <span className="font-semibold">{t.from.id === meId ? "You" : t.from.username}</span>
            <span className="text-mute">{paid ? "paid" : t.from.id === meId ? "owe" : "owes"}</span>
            <span>{t.to.emoji}</span>
            <span className="min-w-0 truncate font-semibold">{t.to.id === meId ? "you" : t.to.username}</span>
            <span className={cn("num ml-auto shrink-0 font-bold", paid ? "text-mute line-through" : "text-gold")}>{formatStake(t.amount, t.stakeType)}</span>
            <AnimatePresence mode="wait" initial={false}>
              {paid ? (
                <motion.span key="paid" initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="flex shrink-0 items-center gap-2">
                  <span className="rounded-md bg-yes-dim px-1.5 py-0.5 text-[10px] font-black text-yes">{justPaid === t.id ? "✓ PAID" : "PAID"}</span>
                  {t.canUnmark && (
                    <button
                      disabled={busy}
                      onClick={() => unpay(t.id)}
                      title="Undo mark paid (available for 24 hours)"
                      className="text-[11px] font-semibold text-mute underline decoration-line underline-offset-2 hover:text-ink disabled:opacity-40"
                    >
                      Not settled?
                    </button>
                  )}
                </motion.span>
              ) : mine && settleable ? (
                <motion.button
                  key="btn"
                  whileTap={{ scale: 0.92 }}
                  disabled={busy}
                  onClick={() => pay([t.id])}
                  className="shrink-0 rounded-lg border border-yes/40 px-2 py-1 text-[11px] font-bold text-yes hover:bg-yes-dim"
                >
                  Mark paid
                </motion.button>
              ) : null}
            </AnimatePresence>
          </motion.div>
        );
      })}
      {error && (
        <p className="text-xs text-no" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** One tap: mark every open money/meal debt with this friend as settled. */
export function SettleUpAll({ ids, label }: { ids: string[]; label: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!ids.length) return null;
  return (
    <div>
      <motion.button
        whileTap={{ scale: 0.98 }}
        disabled={busy}
        onClick={() =>
          start(async () => {
            const r = await markPaidAction(ids);
            if (r?.error) setError(r.error);
            else router.refresh();
          })
        }
        className="w-full rounded-xl bg-yes py-3 text-sm font-black uppercase tracking-wider text-black disabled:opacity-50"
      >
        {busy ? "Settling…" : label}
      </motion.button>
      {error && <p className="mt-2 text-xs text-no">{error}</p>}
    </div>
  );
}
