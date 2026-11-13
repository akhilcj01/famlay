"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useHydrated } from "@/lib/use-hydrated";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { pickAction } from "@/app/actions";
import { formatAmerican, profitMultiplier } from "@/lib/odds/american";
import { formatStake } from "@/lib/stakes";
import { OddsTile, toneFor } from "./OddsTile";
import { Avatar } from "./ui";

export type BoardMarket = {
  id: string;
  label: string;
  result: string | null;
  /** username of the friend who added this line, if it wasn't the creator */
  addedBy?: string | null;
  /** where the odds came from: live | ai | math | user (Market.oddsSource) */
  oddsSource: string;
  /** who set the line when oddsSource is "user" */
  setBy: string | null;
  /** "AI odds", "Math model", "Live reference", "Set by TJ" */
  oddsLabel: string;
  outcomes: {
    id: string;
    key: string;
    label: string;
    prob: number;
    odds: number;
    /** probability history, oldest first (for the sparkline) */
    history: number[];
    pickers: { id: string; emoji: string; username: string }[];
  }[];
  myOutcomeId: string | null;
};

export function BetBoard({
  markets,
  open,
  loggedIn,
  stakeType,
  stakeAmount,
  slug,
}: {
  markets: BoardMarket[];
  open: boolean;
  loggedIn: boolean;
  stakeType: string;
  stakeAmount: number;
  slug: string;
}) {
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, setPending] = useState<{ marketId: string; outcomeId: string } | null>(null);
  const [lockedFlash, setLockedFlash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, start] = useTransition();

  const sel = pending
    ? (() => {
        const m = markets.find((x) => x.id === pending.marketId)!;
        const o = m.outcomes.find((x) => x.id === pending.outcomeId)!;
        return { m, o, idx: m.outcomes.indexOf(o) };
      })()
    : null;

  function tap(m: BoardMarket, outcomeId: string) {
    if (!open || m.myOutcomeId || m.result) return;
    if (!loggedIn) {
      router.push(`/welcome?next=/b/${slug}`);
      return;
    }
    setError(null);
    setPending((p) => (p?.outcomeId === outcomeId ? null : { marketId: m.id, outcomeId }));
  }

  function lock() {
    if (!pending) return;
    const label = sel ? `${sel.o.label} ${formatAmerican(sel.o.odds)}` : "";
    start(async () => {
      const r = await pickAction({ outcomeId: pending.outcomeId, localHour: new Date().getHours() });
      if (r?.error) {
        setError(r.error);
        return;
      }
      setPending(null);
      setLockedFlash(label);
      if (navigator.vibrate) navigator.vibrate([20, 40, 30]);
      router.refresh();
      setTimeout(() => setLockedFlash(null), 1500);
    });
  }

  return (
    <div className="space-y-3">
      {markets.map((m, mi) => (
        <motion.div
          key={m.id}
          initial={hydrated ? { opacity: 0, y: 12 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: mi * 0.06 }}
          className="rounded-2xl border border-line bg-panel p-3"
        >
          <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
            <h3 className="truncate text-[13px] font-semibold">
              {m.label}
              <span className="ml-1.5 text-[11px] font-normal text-mute">· {m.oddsLabel}</span>
            </h3>
            {m.result === "PUSH" ? (
              <span className="text-[11px] font-semibold text-mute">PUSH</span>
            ) : m.myOutcomeId ? (
              <span className="text-[11px] font-semibold text-mute">You&apos;re in</span>
            ) : open && !m.result ? (
              <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-mute">
                <span className="h-1 w-1 animate-pulse rounded-full bg-yes" /> live
              </span>
            ) : null}
          </div>
          <div className={m.outcomes.length > 3 ? "grid grid-cols-2 gap-2" : "flex gap-2"}>
            {m.outcomes.map((o, i) => (
              <OddsTile
                key={o.id}
                label={o.label}
                odds={o.odds}
                prob={o.prob}
                history={o.history}
                tone={toneFor(i, m.outcomes.length, o.key)}
                selected={pending?.outcomeId === o.id}
                locked={m.myOutcomeId === o.id}
                winner={m.result && m.result !== "PUSH" ? m.result === o.key : null}
                disabled={!open || !!m.myOutcomeId || !!m.result}
                onClick={() => tap(m, o.id)}
              >
                {o.pickers.length > 0 && (
                  <span className="mt-2 flex -space-x-1.5">
                    <AnimatePresence>
                      {o.pickers.slice(0, 6).map((p) => (
                        <motion.span key={p.id} initial={hydrated ? { scale: 0 } : false} animate={{ scale: 1 }} title={p.username}>
                          <Avatar emoji={p.emoji} size="sm" className="!h-6 !w-6 !text-xs ring-2 ring-panel-2" />
                        </motion.span>
                      ))}
                    </AnimatePresence>
                    {o.pickers.length > 6 && <span className="num pl-2.5 text-[10px] text-mute">+{o.pickers.length - 6}</span>}
                  </span>
                )}
              </OddsTile>
            ))}
          </div>
        </motion.div>
      ))}

      {/* Lock-in sheet */}
      <AnimatePresence>
        {sel && (
          <motion.div
            initial={{ y: 140, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 140, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 32 }}
            className="fixed inset-x-0 bottom-[68px] z-50 mx-auto max-w-md px-3"
          >
            <div className="rounded-2xl border border-line bg-panel-2/95 p-4 shadow-2xl backdrop-blur-xl">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-[11px] uppercase tracking-widest text-mute">{sel.m.label}</p>
                  <p className="mt-0.5 truncate text-lg font-bold">
                    {sel.o.label}{" "}
                    <span className={`num ${toneFor(sel.idx, sel.m.outcomes.length, sel.o.key) === "no" ? "text-no" : toneFor(sel.idx, sel.m.outcomes.length, sel.o.key) === "draw" ? "text-draw" : "text-yes"}`}>
                      {formatAmerican(sel.o.odds)}
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-mute">Risk → To win</p>
                  <p className="num text-sm font-semibold">
                    {formatStake(stakeAmount, stakeType)} → <span className="text-yes">{formatStake(stakeAmount * profitMultiplier(sel.o.odds), stakeType)}</span>
                  </p>
                </div>
              </div>
              <p className="mt-1.5 text-[11px] text-mute">You lock the price you see. Odds move as friends pick.</p>
              {error && <p className="mt-2 text-xs text-no" role="alert">{error}</p>}
              <div className="mt-3 flex gap-2">
                <button onClick={() => setPending(null)} className="rounded-xl border border-line px-4 py-3 text-sm font-semibold text-mute">
                  Cancel
                </button>
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  disabled={isPending}
                  onClick={lock}
                  className="flex-1 rounded-xl bg-yes py-3 text-sm font-black uppercase tracking-wider text-black disabled:opacity-60"
                >
                  {isPending ? "Locking…" : "🔒 Lock it in"}
                </motion.button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Lock-in celebration */}
      <AnimatePresence>
        {lockedFlash && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="pointer-events-none fixed inset-0 z-[60] grid place-items-center bg-black/60 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.4, rotate: -12 }}
              animate={{ scale: 1, rotate: 0 }}
              exit={{ scale: 1.3, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 16 }}
              className="text-center"
            >
              <motion.div
                className="mx-auto grid h-24 w-24 place-items-center rounded-3xl bg-yes text-5xl shadow-[0_0_80px_-10px_#00f08a]"
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 0.5, delay: 0.2 }}
              >
                🔒
              </motion.div>
              <p className="mt-4 text-2xl font-black uppercase tracking-widest text-yes">Locked</p>
              <p className="num mt-1 text-sm text-ink/80">{lockedFlash}</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
