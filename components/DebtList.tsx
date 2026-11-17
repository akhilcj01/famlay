"use client";

import { CheckCircleIcon, CheckIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { markPaidAction, unmarkPaidAction } from "@/app/actions";
import { minus, shortDate, undoLeft } from "@/lib/market-view";
import { DUR, EASE_OUT } from "@/lib/motion";
import { IOU_DISCLAIMER, customStakeText, formatStake, isCustomStake, isIouStake } from "@/lib/stakes";
import { cn } from "@/lib/util";
import { Monogram } from "./market/Monogram";

export type Debt = {
  id: string;
  amount: number;
  stakeType: string;
  /** a custom stake's text ("wash the car"): only ever sent to the two people on the IOU */
  label?: string | null;
  paidAt: string | null;
  /** viewer marked it paid and is inside the 24h undo window (computed server-side) */
  canUnmark?: boolean;
  from: { id: string; username: string };
  to: { id: string; username: string };
  /** which bet it came from ("Akhil vs TJ · FC 26"), shown under the direction on the rivalry page */
  note?: string;
};

/** Re-render every `ms` so countdowns stay live. */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/**
 * "Who owes who" with Settle up (DIRECTION.md §3.4). Either side can mark an IOU paid, with an
 * explicit second tap. Only the person who marked it sees "Undo · 23h left" for 24 hours; after
 * that it reads "Paid Nov 13 · final". Callit never moves money; this only records it.
 */
export function DebtList({ debts, meId }: { debts: Debt[]; meId: string | null }) {
  return (
    <ul className="mt-1 divide-y divide-line">
      {debts.map((t) => (
        <DebtRow key={t.id} t={t} meId={meId} />
      ))}
    </ul>
  );
}

function DebtRow({ t, meId }: { t: Debt; meId: string | null }) {
  const router = useRouter();
  const now = useNow();
  const [busy, start] = useTransition();
  const [arm, setArm] = useState<"pay" | "unpay" | null>(null);
  const [msg, setMsg] = useState<{ error?: string; info?: string } | null>(null);
  const mine = meId === t.from.id || meId === t.to.id;
  const paid = !!t.paidAt;
  const settleable = isIouStake(t.stakeType);
  const custom = isCustomStake(t.stakeType);
  const other = t.from.id === meId ? t.to.username : t.from.username;
  const left = paid && t.canUnmark ? undoLeft(t.paidAt!, now) : null;
  const final = paid && !undoLeft(t.paidAt!, now);

  // The confirm state reverts after 3s: no surprise one-tap clears.
  useEffect(() => {
    if (!arm) return;
    const id = setTimeout(() => setArm(null), arm === "pay" ? 3000 : 6000);
    return () => clearTimeout(id);
  }, [arm]);

  function pay() {
    if (arm !== "pay") return setArm("pay");
    setMsg(null);
    start(async () => {
      const r = await markPaidAction([t.id]);
      setArm(null);
      if (r?.error) setMsg({ error: "Couldn't record that. Nothing changed." });
      else {
        if (r?.count === 0) setMsg({ info: `${other} already marked this settled.` });
        router.refresh();
      }
    });
  }

  function unpay() {
    setMsg(null);
    start(async () => {
      const r = await unmarkPaidAction([t.id]);
      setArm(null);
      if (r?.error) setMsg({ error: r.error });
      router.refresh();
    });
  }

  const who = t.from.id === meId ? `You owe ${t.to.username}` : t.to.id === meId ? `${t.from.username} owes you` : `${t.from.username} owes ${t.to.username}`;

  return (
    <motion.li layout transition={{ duration: DUR[3], ease: EASE_OUT }} className="py-3">
      <div className="flex items-center gap-3">
        <Monogram id={t.from.id} name={t.from.username} size={32} />
        <div className="min-w-0 flex-1">
          {custom ? (
            // A custom stake has no number: the row says what is owed, in full (two lines at most).
            <p className={cn("line-clamp-2 break-words text-[15px] leading-5", paid ? "text-ink-3" : mine ? "text-ink" : "text-ink-2")}>
              {who}: <span className={cn(paid && "line-through")}>{customStakeText(t.label)}</span>
            </p>
          ) : (
            <p className={cn("truncate text-[15px] leading-5", mine ? "text-ink" : "text-ink-2")}>{who}</p>
          )}
          {(t.note || settleable) && <p className="mt-0.5 truncate text-[13px] text-ink-3">{[t.note, settleable ? IOU_DISCLAIMER : null].filter(Boolean).join(" · ")}</p>}
        </div>
        {!custom && <span className={cn("num-md shrink-0", paid && "text-ink-3 line-through")}>{minus(formatStake(t.amount, t.stakeType))}</span>}
      </div>

      {/* The action line only exists when there's something to do or say (no empty band under a points row). */}
      {(paid || (mine && settleable)) && (
      <div className="mt-1 flex min-h-11 items-center justify-end gap-3 pl-11">
        <AnimatePresence mode="wait" initial={false}>
          {paid ? (
            <motion.div key="paid" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: DUR[2] }} className="flex flex-1 items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-[13px] text-ink-2">
                <CheckIcon size={16} className="text-ink" aria-hidden />
                <span suppressHydrationWarning>
                  Paid {shortDate(t.paidAt!)}
                  {final && " · final"}
                </span>
              </span>
              {left &&
                (arm === "unpay" ? (
                  <span className="flex items-center gap-2">
                    <button type="button" onClick={() => setArm(null)} className="h-11 px-2 text-[13px] text-ink-2 hover:text-ink">
                      Keep it
                    </button>
                    <button type="button" disabled={busy} onClick={unpay} className="press relative h-9 rounded-full border border-line bg-surface-2 px-4 text-[13px] font-medium after:absolute after:-inset-y-1 after:inset-x-0 hover:bg-surface-3 disabled:opacity-50">
                      {busy ? "Saving…" : "Mark unpaid"}
                    </button>
                  </span>
                ) : (
                  <button type="button" onClick={() => setArm("unpay")} className="h-11 text-[13px] text-ink-3 hover:text-ink">
                    Not settled?{" "}
                    <span className="num text-ink-2" suppressHydrationWarning>
                      Undo · {left}
                    </span>
                  </button>
                ))}
            </motion.div>
          ) : mine && settleable ? (
            <motion.button
              key="pay"
              type="button"
              disabled={busy}
              onClick={pay}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={cn("press relative h-9 rounded-full px-4 text-[13px] font-medium after:absolute after:-inset-y-1 after:inset-x-0", arm === "pay" ? "bg-ink text-bg" : "border border-line bg-surface-2 text-ink hover:bg-surface-3")}
            >
              {busy ? "Saving…" : arm === "pay" ? "Confirm: mark paid" : "Mark paid"}
            </motion.button>
          ) : null}
        </AnimatePresence>
      </div>
      )}
      {arm === "unpay" && <p className="mt-1 text-right text-[13px] text-ink-3">Mark this unpaid? {other} will see the IOU come back.</p>}
      {arm === "pay" && !busy && <p className="mt-1 text-right text-[13px] text-ink-3">Callit doesn&apos;t move money. This records that you two squared up. {other} will see it.</p>}
      {msg && (
        <p className={cn("mt-1 text-right text-[13px]", msg.error ? "text-no" : "text-ink-2")} role={msg.error ? "alert" : "status"}>
          {msg.error ?? msg.info}
          {msg.error && (
            <button type="button" onClick={pay} className="ml-2 text-ink underline decoration-line-strong underline-offset-4">
              Retry
            </button>
          )}
        </p>
      )}
    </motion.li>
  );
}

/** Settle every open IOU with this friend, with an explicit second tap. */
export function SettleUpAll({ ids, label }: { ids: string[]; label: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [arm, setArm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!arm) return;
    const t = setTimeout(() => setArm(false), 3000);
    return () => clearTimeout(t);
  }, [arm]);
  if (!ids.length) return null;
  return (
    <div>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          if (!arm) return setArm(true);
          start(async () => {
            const r = await markPaidAction(ids);
            setArm(false);
            if (r?.error) setError("Couldn't record that. Nothing changed.");
            else router.refresh();
          });
        }}
        className="press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-bg disabled:opacity-50"
      >
        {!busy && !arm && <CheckCircleIcon size={20} aria-hidden />}
        {busy ? "Saving…" : arm ? `Confirm: clear ${ids.length} IOU${ids.length === 1 ? "" : "s"}` : label}
      </button>
      {arm && !busy && <p className="mt-2 text-[13px] text-ink-3">Callit doesn&apos;t move money. This records that you two squared up off the app.</p>}
      {error && <p className="mt-2 text-[13px] text-no">{error}</p>}
    </div>
  );
}
