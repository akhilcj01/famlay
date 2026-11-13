"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";

export function ShareBar({ path, title, highlight = false }: { path: string; title: string; highlight?: boolean }) {
  const [url, setUrl] = useState(path);
  const [copied, setCopied] = useState(false);
  useEffect(() => setUrl(window.location.origin + path), [path]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const el = document.createElement("textarea");
      el.value = url;
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      el.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title, text: `Pick a side: ${title}`, url });
        return;
      } catch {
        /* cancelled */
      }
    }
    copy();
  }

  return (
    <motion.div
      initial={highlight ? { scale: 0.96, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      className={`rounded-2xl border p-3 ${highlight ? "border-yes/50 bg-yes-dim" : "border-line bg-panel"}`}
    >
      {highlight && <p className="mb-2 text-sm font-semibold text-yes">Bet's live. Send it to the group chat 👇</p>}
      <div className="flex items-center gap-2">
        <div className="num min-w-0 flex-1 truncate rounded-lg bg-black/40 px-3 py-2 text-xs text-mute">{url}</div>
        <button onClick={copy} className="relative w-20 rounded-lg bg-ink px-3 py-2 text-xs font-bold text-black active:scale-95">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={copied ? "y" : "n"} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -6, opacity: 0 }} className="block">
              {copied ? "Copied ✓" : "Copy"}
            </motion.span>
          </AnimatePresence>
        </button>
        <button onClick={share} className="rounded-lg border border-line px-3 py-2 text-xs font-bold active:scale-95" aria-label="Share">
          ↗
        </button>
      </div>
    </motion.div>
  );
}
