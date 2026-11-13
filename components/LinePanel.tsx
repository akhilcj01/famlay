"use client";

import { MinusIcon, PlusIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { counterLineAction, proposeLineAction, reviewLineAction, withdrawLineAction } from "@/app/actions";
import { americanToProb, probToAmerican } from "@/lib/odds/american";
import { fmtImplied, fmtOdds, snapHalf, stepAmerican } from "@/lib/market-view";
import { DUR, EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/util";
import { Monogram } from "./market/Monogram";
import { Sheet } from "./market/Sheet";

export type PendingLine = {
  id: string;
  label: string;
  kind: string;
  line: number | null;
  proposer: string;
  proposerId: string | null;
  /** the viewer proposed it (can withdraw while it's pending) */
  mine: boolean;
  outcomes: { label: string; odds: number; prob: number }[];
};

export type LineType = "total" | "moneyline" | "yesno" | "custom";
export type LineDraft = { type: LineType; label: string; line: number; sideA: string; sideB: string; oddsA: number; modelProb?: number | null };

export const BLANK_LINE: LineDraft = { type: "yesno", label: "", line: 10.5, sideA: "Yes", sideB: "No", oddsA: 100 };

const clampP = (p: number) => Math.min(0.98, Math.max(0.02, p));

/** Prefill the sheet from an existing market or a pending line. */
export function draftFrom(m: { label: string; kind: string; line: number | null; outcomes: { key?: string; label: string; odds: number; prob: number }[] }): LineDraft {
  // 3-way markets (1X2): a two-sided line takes the first and last sides (skips the draw).
  const a = m.outcomes[0];
  const b = m.outcomes.length > 2 ? m.outcomes[m.outcomes.length - 1] : m.outcomes[1];
  const pA = a && b ? a.prob / (a.prob + b.prob || 1) : (a?.prob ?? 0.5);
  const labels = m.outcomes.map((o) => o.label.trim().toLowerCase());
  const type: LineType = m.outcomes.length > 2 ? "moneyline" : m.kind === "total" || (labels[0]?.startsWith("over") && labels[1]?.startsWith("under")) ? "total" : labels[0] === "yes" && labels[1] === "no" ? "yesno" : m.kind === "moneyline" || m.kind === "winner" ? "moneyline" : "custom";
  return {
    type,
    label: m.label,
    line: m.line != null ? snapHalf(m.line) : 10.5,
    sideA: a?.label ?? "",
    sideB: b?.label ?? "",
    oddsA: a ? probToAmerican(clampP(pA)) : 100,
    modelProb: a ? pA : null,
  };
}

const TYPES: [LineType, string][] = [
  ["total", "Over/Under"],
  ["moneyline", "Who wins"],
  ["yesno", "Yes/No"],
  ["custom", "Custom"],
];

/**
 * Make a line (§4.2b). Posts through cbet's proposeLineAction, or counterLineAction when
 * `counter` is set (creator only: declines their line and posts this one in its place).
 */
export function LineSheet({
  open,
  onClose,
  draft,
  counter,
  betId,
  isCreator,
  lineMode,
  creatorName,
  audience,
  onPosted,
}: {
  open: boolean;
  onClose: () => void;
  draft: LineDraft;
  counter: PendingLine | null;
  betId: string;
  isCreator: boolean;
  lineMode: string;
  creatorName: string;
  audience: string;
  onPosted: (msg: string) => void;
}) {
  const router = useRouter();
  const [d, setD] = useState<LineDraft>(draft);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, start] = useTransition();
  useEffect(() => {
    if (open) {
      setD(draft);
      setError(null);
      setTried(false);
    }
  }, [open, draft]);

  const pA = clampP(americanToProb(d.oddsA));
  const oddsB = probToAmerican(1 - pA);
  const sides = d.type === "total" ? [`Over ${d.line}`, `Under ${d.line}`] : d.type === "yesno" ? ["Yes", "No"] : [d.sideA, d.sideB];
  const instant = isCreator || lineMode === "OPEN";
  const far = d.modelProb != null && Math.abs(pA - d.modelProb) >= 0.1;
  const labelMissing = d.type !== "total" && !d.label.trim();
  const sidesMissing = (d.type === "moneyline" || d.type === "custom") && (!d.sideA.trim() || !d.sideB.trim());
  const sameSides = !sidesMissing && sides[0].trim().toLowerCase() === sides[1].trim().toLowerCase();
  const set = (patch: Partial<LineDraft>) => setD((x) => ({ ...x, ...patch }));

  function pickType(t: LineType) {
    if (t === "yesno") set({ type: t, sideA: "Yes", sideB: "No" });
    else if (t === "total") set({ type: t });
    else set({ type: t, sideA: d.type === "yesno" ? "" : d.sideA, sideB: d.type === "yesno" ? "" : d.sideB });
  }

  function submit() {
    setTried(true);
    if (labelMissing || sidesMissing || sameSides) return;
    setError(null);
    start(async () => {
      const body = {
        label: d.label.trim() || `Total ${d.line}`,
        kind: d.type === "total" ? ("total" as const) : d.type === "moneyline" ? ("moneyline" as const) : ("prop" as const),
        line: d.type === "total" ? d.line : null,
        outcomes: sides.map((s, i) => ({ label: s.trim(), prob: i === 0 ? pA : 1 - pA })),
      };
      const r = counter ? await counterLineAction({ marketId: counter.id, ...body }) : await proposeLineAction({ betId, ...body });
      if (r?.error) {
        setError(r.error === "This bet is closed" ? "This bet just settled. Your line wasn't posted." : `Couldn't post your line. ${r.error}`);
        return;
      }
      const live = r?.status === "ACTIVE";
      onPosted(live ? "Line's live." : `Sent to ${creatorName}.`);
      onClose();
      router.refresh();
    });
  }

  const primary = counter ? "Decline theirs and send mine" : instant ? "Post line" : `Send to ${creatorName}`;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={counter ? `Counter ${counter.proposer}'s line` : "Make a line"}
      footer={
        <div>
          {counter && (
            <p className="mb-3 text-label text-ink-2">
              Sending this declines {counter.proposer}&apos;s line and posts yours in its place. It goes live now. {counter.proposer} will see both in the feed.
            </p>
          )}
          {error && (
            <p className="mb-3 text-label text-no" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="press h-[52px] rounded-[10px] border border-line-strong px-4 text-body font-semibold text-ink-2 hover:text-ink">
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={busy}
              aria-busy={busy}
              className="press relative h-[52px] flex-1 overflow-hidden rounded-[10px] bg-ink text-body font-semibold text-bg disabled:opacity-40"
            >
              {busy ? "Posting…" : error ? "Retry" : primary}
              {busy && <span className="absolute inset-x-0 bottom-0 h-0.5 origin-left animate-pulse bg-bg/40" aria-hidden />}
            </button>
          </div>
        </div>
      }
    >
      <div role="radiogroup" aria-label="Line type" className="grid grid-cols-4 gap-1 rounded-[10px] bg-surface-2 p-1">
        {TYPES.map(([t, l]) => (
          <button key={t} type="button" role="radio" aria-checked={d.type === t} onClick={() => pickType(t)} className={cn("press h-9 rounded-[6px] text-[12px] font-semibold", d.type === t ? "bg-ink text-bg" : "text-ink-2 hover:text-ink")}>
            {l}
          </button>
        ))}
      </div>

      <label className="mt-4 block">
        <span className="text-label text-ink-2">The line</span>
        <input
          value={d.label}
          onChange={(e) => set({ label: e.target.value })}
          maxLength={80}
          placeholder={d.type === "total" ? "Total threes" : d.type === "yesno" ? "AJ makes more than 9.5" : "Who scores first"}
          className="mt-1.5 h-11 w-full rounded-[6px] border border-line bg-surface-2 px-3 text-body outline-none placeholder:text-ink-3 focus:border-line-strong"
        />
        {tried && labelMissing && <span className="mt-1 block text-label text-no">Name the line.</span>}
      </label>

      {d.type === "total" && (
        <div className="mt-4 flex items-center justify-between">
          <span className="text-label text-ink-2">Line</span>
          <Stepper value={String(d.line)} onDown={() => set({ line: Math.max(0.5, d.line - 1) })} onUp={() => set({ line: d.line + 1 })} label="line" />
        </div>
      )}
      {(d.type === "moneyline" || d.type === "custom") && (
        <div className="mt-4 grid grid-cols-2 gap-2">
          <input value={d.sideA} onChange={(e) => set({ sideA: e.target.value })} maxLength={60} placeholder="Side A" aria-label="Side A" className="h-11 min-w-0 rounded-[6px] border border-line bg-surface-2 px-3 text-body outline-none placeholder:text-ink-3 focus:border-line-strong" />
          <input value={d.sideB} onChange={(e) => set({ sideB: e.target.value })} maxLength={60} placeholder="Side B" aria-label="Side B" className="h-11 min-w-0 rounded-[6px] border border-line bg-surface-2 px-3 text-body outline-none placeholder:text-ink-3 focus:border-line-strong" />
          {tried && sidesMissing && <span className="col-span-2 text-label text-no">Name both sides.</span>}
          {sameSides && <span className="col-span-2 text-label text-no">Sides need different names.</span>}
        </div>
      )}

      <div className="mt-5 divide-y divide-line rounded-[10px] bg-surface-2">
        <div className="flex items-center gap-3 px-3 py-3">
          <span className="min-w-0 flex-1 truncate text-body font-semibold">{sides[0] || "Side A"}</span>
          <span className="num-lg w-14 text-right">{fmtImplied(pA)}</span>
          <Stepper value={fmtOdds(d.oddsA)} onDown={() => set({ oddsA: stepAmerican(d.oddsA, -10) })} onUp={() => set({ oddsA: stepAmerican(d.oddsA, 10) })} label={`${sides[0] || "side A"} odds`} />
        </div>
        <div className="flex items-center gap-3 px-3 py-3 text-ink-2">
          <span className="min-w-0 flex-1 truncate text-body font-semibold">{sides[1] || "Side B"}</span>
          <span className="num-lg w-14 text-right">{fmtImplied(1 - pA)}</span>
          <span className="num-md w-[148px] text-center" aria-label={`${sides[1] || "side B"} odds, mirrored to a fair price`}>
            {fmtOdds(oddsB)}
          </span>
        </div>
      </div>
      <p className="mt-2 text-micro text-ink-3">The other side mirrors to a fair price.</p>
      {far && d.modelProb != null && (
        <p className="mt-2 flex items-center justify-between gap-3 text-label text-ink-2">
          <span>Model has this near {fmtImplied(d.modelProb)}.</span>
          <button type="button" onClick={() => set({ oddsA: probToAmerican(clampP(d.modelProb!)) })} className="font-semibold text-ink hover:text-ink-2">
            Use model price
          </button>
        </p>
      )}

      <div className="mt-5 space-y-1 border-t border-line pt-4 text-label">
        <p className="text-ink-2">
          <span className="text-ink">{audience}</span> will see this on the bet.
        </p>
        <p className="text-ink-2">{counter || instant ? "Goes live now." : `${creatorName} approves before it goes live.`}</p>
      </div>
    </Sheet>
  );
}

function Stepper({ value, onDown, onUp, label }: { value: string; onDown: () => void; onUp: () => void; label: string }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={onDown} className="press grid h-11 w-10 place-items-center rounded-[6px] border border-line-strong text-ink-2 hover:text-ink" aria-label={`Lower ${label}`}>
        <MinusIcon size={16} weight="bold" />
      </button>
      <span className="num-md w-[60px] text-center" aria-live="polite">
        {value}
      </span>
      <button type="button" onClick={onUp} className="press grid h-11 w-10 place-items-center rounded-[6px] border border-line-strong text-ink-2 hover:text-ink" aria-label={`Raise ${label}`}>
        <PlusIcon size={16} weight="bold" />
      </button>
    </div>
  );
}

/**
 * Proposed lines (§4.2b "What friends see"). Creator: dashed tile with Accept / Counter / Decline.
 * Proposer: the same tile at 60% with "Waiting on {creator}" and Withdraw (only while pending).
 * Everyone else: one quiet line. On a closed bet the controls go and the tile reads "Expired".
 */
export function PendingLines({
  lines,
  isCreator,
  open,
  creatorName,
  onCounter,
  onToast,
}: {
  lines: PendingLine[];
  isCreator: boolean;
  open: boolean;
  creatorName: string;
  onCounter: (l: PendingLine) => void;
  onToast: (msg: string) => void;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ kind: "decline" | "withdraw"; line: PendingLine } | null>(null);
  const visible = lines.filter((l) => isCreator || l.mine);
  const others = lines.length - visible.length;

  function run(fn: () => Promise<{ error?: string } | undefined>, ok?: string) {
    setError(null);
    start(async () => {
      const r = await fn();
      if (r?.error) setError(r.error);
      else if (ok) onToast(ok);
      setConfirm(null);
      router.refresh();
    });
  }

  if (!lines.length) return null;
  return (
    <div className="space-y-2">
      <AnimatePresence initial={false}>
        {visible.map((l) => (
          <motion.div
            key={l.id}
            layout
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: DUR[3], ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className={cn("rounded-[14px] border border-dashed border-line-strong p-4", !isCreator && "opacity-60")}>
              <p className="flex items-center gap-1.5 text-micro text-ink-2">
                <Monogram id={l.proposerId ?? l.proposer} name={l.proposer} size={20} />
                {l.mine ? "Your line" : `Proposed by ${l.proposer}`}
                {!open && <span className="ml-auto rounded-[4px] border border-line-strong px-1.5 font-semibold text-flat">EXPIRED</span>}
              </p>
              <p className="mt-2 title-md">{l.label}</p>
              <ul className="mt-2 divide-y divide-line">
                {l.outcomes.map((o) => (
                  <li key={o.label} className="flex items-center gap-3 py-2">
                    <span className="min-w-0 flex-1 truncate text-body font-semibold">{o.label}</span>
                    <span className="num text-[15px] text-ink-2">{fmtImplied(o.prob)}</span>
                    <span className="num-md w-16 text-right">{fmtOdds(o.odds)}</span>
                  </li>
                ))}
              </ul>
              {open && isCreator && (
                <div className="mt-3 flex gap-2">
                  <button type="button" disabled={busy} onClick={() => run(() => reviewLineAction(l.id, true), "Line's live.")} className="press h-11 flex-1 rounded-[10px] bg-ink text-label font-semibold text-bg disabled:opacity-50">
                    Accept
                  </button>
                  <button type="button" disabled={busy} onClick={() => onCounter(l)} className="press h-11 flex-1 rounded-[10px] border border-line-strong text-label font-semibold hover:bg-surface-3 disabled:opacity-50">
                    Counter
                  </button>
                  <button type="button" disabled={busy} onClick={() => setConfirm({ kind: "decline", line: l })} className="press h-11 rounded-[10px] px-3 text-label font-semibold text-ink-2 hover:text-ink disabled:opacity-50">
                    Decline
                  </button>
                </div>
              )}
              {open && !isCreator && l.mine && (
                <div className="mt-3 flex items-center justify-between gap-3 text-label">
                  <span className="text-ink-2">Waiting on {creatorName}</span>
                  <button type="button" disabled={busy} onClick={() => setConfirm({ kind: "withdraw", line: l })} className="h-11 px-1 font-semibold text-ink hover:text-ink-2 disabled:opacity-50">
                    Withdraw
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
      {others > 0 && open && (
        <p className="text-micro text-ink-3">
          {others} line{others === 1 ? "" : "s"} waiting on {creatorName}
        </p>
      )}
      {error && (
        <p className="text-label text-no" role="alert">
          {error}
        </p>
      )}
      <Sheet
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={confirm?.kind === "withdraw" ? "Withdraw your line?" : `Decline ${confirm?.line.proposer ?? ""}'s line?`}
        footer={
          <div className="flex gap-2">
            <button type="button" onClick={() => setConfirm(null)} className="press h-[52px] flex-1 rounded-[10px] border border-line-strong text-body font-semibold">
              Keep it
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                confirm && (confirm.kind === "withdraw" ? run(() => withdrawLineAction(confirm.line.id), "Line withdrawn.") : run(() => reviewLineAction(confirm.line.id, false), "Line declined."))
              }
              className="press h-[52px] flex-1 rounded-[10px] bg-no text-body font-semibold text-no-ink disabled:opacity-50"
            >
              {busy ? "Saving…" : confirm?.kind === "withdraw" ? "Withdraw" : "Decline"}
            </button>
          </div>
        }
      >
        <p className="text-body text-ink-2">
          {confirm?.kind === "withdraw" ? "Nobody can take it after this." : `${confirm?.line.proposer ?? "They"} will see that you passed on it.`}
        </p>
      </Sheet>
    </div>
  );
}
