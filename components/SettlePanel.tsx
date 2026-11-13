"use client";

import { motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { settleAction, voidAction } from "@/app/actions";
import { cn } from "@/lib/util";

export function SettlePanel({
  betId,
  markets,
}: {
  betId: string;
  markets: { id: string; label: string; outcomes: { key: string; label: string }[] }[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const ready = markets.every((m) => results[m.id]);

  function submit() {
    start(async () => {
      const r = await settleAction(betId, results);
      if (r?.error) setError(r.error);
      else router.refresh();
    });
  }
  function voidIt() {
    if (!confirm("Void this bet? Nobody wins or loses.")) return;
    start(async () => {
      const r = await voidAction(betId);
      if (r?.error) setError(r.error);
      else router.refresh();
    });
  }

  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="w-full rounded-xl border border-gold/40 bg-gold/10 py-3 text-sm font-bold text-gold active:scale-[0.99]">
        ⚖️ Settle this bet
      </button>
    );

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl border border-gold/40 bg-panel p-4">
      <p className="text-sm font-bold text-gold">What happened?</p>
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
      {error && <p className="mt-3 text-xs text-no">{error}</p>}
      <div className="mt-4 flex gap-2">
        <button onClick={voidIt} disabled={pending} className="rounded-xl border border-line px-3 py-3 text-xs font-semibold text-mute">
          Void bet
        </button>
        <button
          onClick={submit}
          disabled={!ready || pending}
          className="flex-1 rounded-xl bg-gold py-3 text-sm font-black uppercase tracking-wider text-black disabled:opacity-40"
        >
          {pending ? "Settling…" : "Settle & pay out"}
        </button>
      </div>
    </motion.div>
  );
}
