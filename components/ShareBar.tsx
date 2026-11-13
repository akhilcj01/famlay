"use client";

import { CheckIcon, CopyIcon, ExportIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";
import { DUR, EASE_OUT } from "@/lib/motion";
import { Sheet } from "./market/Sheet";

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
export function useShareLink(url: string, title: string, imageUrl?: string) {
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const file = useRef<File | null>(null);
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

  const copy = useCallback(
    async (viaFallback = false) => {
      const ok = await writeClipboard(url);
      if (ok) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      }
      if (viaFallback || !ok) setToast({ text: ok ? "Link copied. Paste it in the group chat." : "Couldn't copy. Long-press the link to copy it.", id: Date.now() });
    },
    [url],
  );

  const share = useCallback(async () => {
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
  }, [copy, title, text, url]);

  return { copy, share, copied, toast };
}

function ShareToast({ toast }: { toast: Toast }) {
  return (
    <AnimatePresence>
      {toast && (
        <motion.p
          key={toast.id}
          role="status"
          initial={{ y: 6, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 6, opacity: 0 }}
          transition={{ duration: DUR[2], ease: EASE_OUT }}
          className="mt-3 rounded-[10px] bg-surface-3 px-3 py-2 text-center text-label"
        >
          {toast.text}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

/** Copy link + Share as two buttons (no raw URL field). Used by the group invite and the bet share sheet. */
export function ShareActions({ url, title, imageUrl }: { url: string; title: string; imageUrl?: string }) {
  const { copy, share, copied, toast } = useShareLink(url, title, imageUrl);
  return (
    <div>
      <div className="flex gap-2">
        <button type="button" onClick={() => copy()} className="press flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] border border-line-strong text-label font-semibold hover:bg-surface-3">
          {copied ? <CheckIcon size={18} weight="bold" aria-hidden /> : <CopyIcon size={18} aria-hidden />}
          {copied ? "Copied" : "Copy link"}
        </button>
        <button type="button" onClick={share} className="press flex h-11 flex-1 items-center justify-center gap-2 rounded-[10px] bg-ink text-label font-semibold text-bg">
          <ExportIcon size={18} weight="bold" aria-hidden />
          Share
        </button>
      </div>
      <ShareToast toast={toast} />
    </div>
  );
}

/** Inline share block (group invite page). */
export function ShareBar({ url, title, imageUrl, highlight = false }: { url: string; title: string; imageUrl?: string; highlight?: boolean }) {
  return (
    <div className="rounded-[14px] border border-line bg-surface-1 p-3">
      {highlight && <p className="mb-2 text-label text-ink">Share this with the group chat.</p>}
      <ShareActions url={url} title={title} imageUrl={imageUrl} />
    </div>
  );
}

/**
 * Bet page share: an icon button in the header that opens a sheet with the card preview,
 * Copy link and native Share. `defaultOpen` right after a bet is posted from the composer.
 */
export function ShareButton({ url, title, imageUrl, defaultOpen = false }: { url: string; title: string; imageUrl?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    // Drop ?new=1 so a reload doesn't reopen the sheet.
    if (!defaultOpen) return;
    const u = new URL(window.location.href);
    if (u.searchParams.has("new")) {
      u.searchParams.delete("new");
      window.history.replaceState(window.history.state, "", u.pathname + (u.search ? u.search : "") + u.hash);
    }
  }, [defaultOpen]);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="press grid h-11 w-11 place-items-center rounded-[10px] text-ink-2 hover:bg-surface-2 hover:text-ink" aria-label="Share this bet">
        <ExportIcon size={20} />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={defaultOpen ? "Your line is up" : "Share this bet"}>
        <p className="text-label text-ink-2">{defaultOpen ? "Get it in front of the group. Friends pick a side from the link." : "Friends pick a side from the link."}</p>
        {imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt={`Share card: ${title}`} className="mt-4 aspect-[1200/630] w-full rounded-[10px] border border-line bg-surface-2 object-cover" />
        )}
        <div className="mt-4">
          <ShareActions url={url} title={title} imageUrl={imageUrl} />
        </div>
      </Sheet>
    </>
  );
}
