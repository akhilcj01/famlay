"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { counterLineAction, proposeLineAction, reviewLineAction, withdrawLineAction } from "@/app/actions";
import { formatAmerican, priceOutcomes } from "@/lib/odds/american";
import { cn } from "@/lib/util";

type Kind = "prop" | "total" | "moneyline";

export type PendingLine = {
  id: string;
  label: string;
  kind: string;
  line: number | null;
  proposer: string;
  /** the viewer proposed it (can withdraw while it's pending) */
  mine: boolean;
  outcomes: { label: string; odds: number; prob: number }[];
};

/**
 * Friends add their own lines to an existing bet; the creator approves, rejects or counters
 * (or it's instant in open mode). The proposer can withdraw a line until it's reviewed.
 */
export function LinePanel({
  betId,
  vig,
  open,
  isCreator,
  lineMode,
  pending,
  loggedIn,
  slug,
}: {
  betId: string;
  vig: number;
  open: boolean;
  isCreator: boolean;
  lineMode: string;
  pending: PendingLine[];
  loggedIn: boolean;
  slug: string;
}) {
  const router = useRouter();
  const [show, setShow] = useState(false);
  const [kind, setKind] = useState<Kind>("prop");
  const [label, setLabel] = useState("");
  const [line, setLine] = useState(10.5);
  const [a, setA] = useState("Yes");
  const [b, setB] = useState("No");
  const [p, setP] = useState(50);
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [counter, setCounter] = useState<PendingLine | null>(null);
  const [busy, start] = useTransition();

  const sides = kind === "total" ? [`Over ${line}`, `Under ${line}`] : [a, b];
  const priced = priceOutcomes([p / 100, 1 - p / 100], vig);
  const instant = isCreator || lineMode === "OPEN";

  function pickKind(k: Kind) {
    setKind(k);
    if (k === "prop") {
      setA("Yes");
      setB("No");
    } else if (k === "moneyline") {
      setA("");
      setB("");
    }
  }

  /** Open the add-a-line sheet prefilled with a pending line, to send back a revised version. */
  function openCounter(l: PendingLine) {
    const k: Kind = l.kind === "total" || l.kind === "moneyline" ? l.kind : "prop";
    setKind(k);
    setLabel(l.label);
    if (k === "total" && l.line != null) setLine(l.line);
    if (k !== "total") {
      setA(l.outcomes[0]?.label ?? "");
      setB(l.outcomes[1]?.label ?? "");
    }
    setP(Math.min(98, Math.max(2, Math.round((l.outcomes[0]?.prob ?? 0.5) * 100))));
    setCounter(l);
    setMsg(null);
    setShow(true);
  }

  function close() {
    setShow(false);
    setCounter(null);
  }

  function submit() {
    setMsg(null);
    start(async () => {
      const body = {
        label: label || (kind === "total" ? `Total ${line}` : ""),
        kind,
        line: kind === "total" ? line : null,
        outcomes: sides.map((s, i) => ({ label: s, prob: i === 0 ? p / 100 : 1 - p / 100 })),
      };
      const r = counter ? await counterLineAction({ marketId: counter.id, ...body }) : await proposeLineAction({ betId, ...body });
      if (r?.error) setMsg({ error: r.error });
      else {
        const live = r?.status === "ACTIVE";
        setMsg({ ok: counter ? (live ? "Countered. Your version is live." : "Counter sent.") : live ? "Line is live." : "Sent to the creator for approval." });
        setLabel("");
        close();
        router.refresh();
      }
    });
  }

  function withdraw(id: string) {
    setMsg(null);
    start(async () => {
      const r = await withdrawLineAction(id);
      if (r?.error) setMsg({ error: r.error });
      else setMsg({ ok: "Line withdrawn." });
      router.refresh();
    });
  }

  function review(id: string, approve: boolean) {
    start(async () => {
      const r = await reviewLineAction(id, approve);
      if (r?.error) setMsg({ error: r.error });
      router.refresh();
    });
  }

  if (!open && !pending.length) return null;

  return (
    <div className="mt-3 space-y-2">
      {pending.length > 0 && (
        <div className="rounded-2xl border border-gold/30 bg-gold/5 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-gold">{isCreator ? "Lines waiting on you" : "Proposed lines"}</p>
          <ul className="mt-2 space-y-2">
            {pending.map((l) => (
              <li key={l.id} className="rounded-xl border border-line bg-panel p-3">
                <p className="text-sm font-semibold">{l.label}</p>
                <p className="mt-0.5 text-[11px] text-mute">
                  by {l.proposer} · {l.outcomes.map((o) => `${o.label} ${formatAmerican(o.odds)}`).join(" / ")}
                </p>
                {isCreator && open && (
                  <div className="mt-2 flex gap-2">
                    <button disabled={busy} onClick={() => review(l.id, false)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-mute">
                      Reject
                    </button>
                    <button
                      disabled={busy}
                      onClick={() => openCounter(l)}
                      className={cn("rounded-lg border px-3 py-1.5 text-xs font-semibold", counter?.id === l.id ? "border-ink text-ink" : "border-line text-mute hover:text-ink")}
                    >
                      Counter
                    </button>
                    <button disabled={busy} onClick={() => review(l.id, true)} className="flex-1 rounded-lg bg-yes px-3 py-1.5 text-xs font-black uppercase tracking-wider text-black">
                      Approve
                    </button>
                  </div>
                )}
                {l.mine && !isCreator && open && (
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-mute">Waiting on the creator</span>
                    <button disabled={busy} onClick={() => withdraw(l.id)} className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-mute hover:text-ink disabled:opacity-40">
                      Withdraw
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {open && (
        <>
          {!show ? (
            <button
              onClick={() => (loggedIn ? setShow(true) : router.push(`/welcome?next=/b/${slug}`))}
              className="w-full rounded-xl border border-dashed border-line py-3 text-sm font-semibold text-mute hover:border-mute/50 hover:text-ink"
            >
              + Add your own line
            </button>
          ) : (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-line bg-panel p-4">
              <div className="flex items-center justify-between">
                <p className="text-sm font-bold">{counter ? `Counter ${counter.proposer}’s line` : "Add a line"}</p>
                <span className="text-[11px] text-mute">{counter ? "Replaces their line" : instant ? "Goes live instantly" : "Creator approves"}</span>
              </div>
              <div className="mt-3 flex gap-1 rounded-lg bg-black/40 p-1">
                {(
                  [
                    ["prop", "Yes / No"],
                    ["total", "Over / Under"],
                    ["moneyline", "This or that"],
                  ] as const
                ).map(([k, l]) => (
                  <button key={k} onClick={() => pickKind(k)} className={cn("flex-1 rounded-md py-1.5 text-xs font-bold", kind === k ? "bg-ink text-black" : "text-mute")}>
                    {l}
                  </button>
                ))}
              </div>
              <label className="mt-3 block">
                <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-mute">The line</span>
                <input
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  maxLength={80}
                  placeholder={kind === "total" ? "Total makes" : kind === "prop" ? "AJ airballs at least once" : "Who scores first"}
                  className="mt-1.5 w-full rounded-xl border border-line bg-black/40 px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-yes"
                />
              </label>
              {kind === "total" ? (
                <div className="mt-3 flex items-center gap-2">
                  <span className="text-xs text-mute">Line</span>
                  <button onClick={() => setLine((l) => Math.max(0.5, l - 1))} className="h-8 w-8 rounded-lg border border-line" aria-label="Lower line">
                    −
                  </button>
                  <span className="num w-14 text-center font-bold">{line}</span>
                  <button onClick={() => setLine((l) => l + 1)} className="h-8 w-8 rounded-lg border border-line" aria-label="Raise line">
                    +
                  </button>
                </div>
              ) : kind === "moneyline" ? (
                <div className="mt-3 flex gap-2">
                  <input value={a} onChange={(e) => setA(e.target.value)} maxLength={60} placeholder="Side A" className="min-w-0 flex-1 rounded-xl border border-line bg-black/40 px-3 py-2 text-sm outline-none focus:border-yes" />
                  <input value={b} onChange={(e) => setB(e.target.value)} maxLength={60} placeholder="Side B" className="min-w-0 flex-1 rounded-xl border border-line bg-black/40 px-3 py-2 text-sm outline-none focus:border-yes" />
                </div>
              ) : null}
              <div className="mt-3">
                <div className="flex justify-between text-[11px] text-mute">
                  <span>Your odds</span>
                  <span className="num">
                    {sides[0] || "A"} {formatAmerican(priced[0].odds)} · {sides[1] || "B"} {formatAmerican(priced[1].odds)}
                  </span>
                </div>
                <input type="range" min={2} max={98} value={p} onChange={(e) => setP(Number(e.target.value))} className="mt-2 w-full" aria-label={`Chance of ${sides[0] || "side A"}`} />
                <p className="num text-center text-xs text-mute">
                  {p}% {sides[0] || "A"}
                </p>
              </div>
              <AnimatePresence>{msg?.error && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-2 text-xs text-no" role="alert">{msg.error}</motion.p>}</AnimatePresence>
              <div className="mt-3 flex gap-2">
                <button onClick={close} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold text-mute">
                  Cancel
                </button>
                <button
                  disabled={busy || (!label.trim() && kind !== "total") || (kind === "moneyline" && (!a.trim() || !b.trim()))}
                  onClick={submit}
                  className="flex-1 rounded-xl bg-yes py-2.5 text-sm font-black uppercase tracking-wider text-black disabled:opacity-40"
                >
                  {counter ? (busy ? "Sending…" : "Send counter") : busy ? "Adding…" : instant ? "Add line" : "Propose line"}
                </button>
              </div>
            </motion.div>
          )}
          {msg?.ok && <p className="text-center text-xs text-yes">{msg.ok}</p>}
        </>
      )}
    </div>
  );
}
