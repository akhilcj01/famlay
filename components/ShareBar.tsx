"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

type Toast = { text: string; id: number } | null;

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const el = document.createElement("textarea");
      el.value = text;
      el.setAttribute("readonly", "");
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      const ok = document.execCommand("copy");
      el.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/**
 * Copy link + native share for an absolute public URL (built server-side with lib/url.ts).
 *
 * `imageUrl` (optional, same-origin card PNG): fetched ahead of time when the browser can share
 * files, so the tap goes straight to navigator.share with the card attached. Fetching inside the
 * tap handler would spend the user activation Safari requires. Falls back to URL-only share,
 * then to copying the link with a toast. A cancelled share sheet (AbortError) is silent.
 */
export function ShareBar({ url, title, imageUrl, highlight = false }: { url: string; title: string; imageUrl?: string; highlight?: boolean }) {
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const file = useRef<File | null>(null);
  const display = url.replace(/^https?:\/\//, "");
  const text = `Pick a side: ${title}`;

  useEffect(() => {
    file.current = null;
    if (!imageUrl || typeof navigator.canShare !== "function") return;
    const ctl = new AbortController();
    const load = () =>
      fetch(imageUrl, { signal: ctl.signal })
        .then((r) => (r.ok && r.headers.get("content-type")?.startsWith("image/") ? r.blob() : null))
        .then((b) => {
          if (!b) return;
          const f = new File([b], "callit-bet.png", { type: b.type || "image/png" });
          if (navigator.canShare({ files: [f] })) file.current = f;
        })
        .catch(() => {});
    const t = setTimeout(load, 400);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [imageUrl]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  async function copy(viaFallback = false) {
    const ok = await writeClipboard(url);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
    if (viaFallback || !ok) setToast({ text: ok ? "Link copied. Paste it in the group chat." : "Couldn't copy. Long-press the link to copy it.", id: Date.now() });
  }

  async function share() {
    if (typeof navigator.share !== "function") return copy(true);
    const f = file.current;
    if (f) {
      try {
        await navigator.share({ title, text, url, files: [f] });
        return;
      } catch (e) {
        if (isAbort(e)) return;
        // Some targets reject files (TypeError / NotAllowedError); try the plain link below.
      }
    }
    try {
      await navigator.share({ title, text, url });
    } catch (e) {
      if (isAbort(e)) return;
      await copy(true);
    }
  }

  return (
    <motion.div
      initial={false}
      animate={{ scale: 1, opacity: 1 }}
      className={`relative rounded-2xl border p-3 ${highlight ? "border-yes/50 bg-yes-dim" : "border-line bg-panel"}`}
    >
      {highlight && <p className="mb-2 text-sm font-semibold text-yes">Bet&apos;s live. Send it to the group chat.</p>}
      <div className="flex items-center gap-2">
        <div className="num min-w-0 flex-1 select-all truncate rounded-lg bg-black/40 px-3 py-2 text-xs text-mute">{display}</div>
        <button onClick={() => copy()} className="relative w-24 rounded-lg bg-ink px-3 py-2 text-xs font-bold text-black active:scale-95">
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={copied ? "y" : "n"} initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -6, opacity: 0 }} className="block">
              {copied ? "Copied ✓" : "Copy link"}
            </motion.span>
          </AnimatePresence>
        </button>
        <button onClick={share} className="rounded-lg border border-line px-3 py-2 text-xs font-bold active:scale-95" aria-label="Share">
          Share
        </button>
      </div>
      <AnimatePresence>
        {toast && (
          <motion.p
            key={toast.id}
            role="status"
            initial={{ y: 6, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 6, opacity: 0 }}
            className="absolute inset-x-3 -bottom-10 z-10 rounded-lg bg-ink px-3 py-2 text-center text-xs font-semibold text-black shadow-lg"
          >
            {toast.text}
          </motion.p>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
