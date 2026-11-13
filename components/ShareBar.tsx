"use client";

import { CheckIcon, CopyIcon, ExportIcon, UsersThreeIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createGroupAndSendAction, rotateShareTokenAction } from "@/app/actions";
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
export function ShareButton({
  url: initialUrl,
  title,
  imageUrl,
  defaultOpen = false,
  betId,
  canReset = false,
  offerGroup = false,
  defaultGroupName = "",
}: {
  url: string;
  title: string;
  imageUrl?: string;
  defaultOpen?: boolean;
  betId?: string;
  /** creator: "Reset link" rotates the invite token (old links close, held picks clear) */
  canReset?: boolean;
  /** creator with no group yet: "Create group and send" (§4.12 B), one confirm, default name */
  offerGroup?: boolean;
  defaultGroupName?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [url, setUrl] = useState(initialUrl);
  useEffect(() => setUrl(initialUrl), [initialUrl]);
  const router = useRouter();
  const [busy, start] = useTransition();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const sendToGroup = () =>
    betId &&
    start(async () => {
      const r = await createGroupAndSendAction(betId);
      if (r.error || !r.group) setNote(r.error ?? "Couldn't create the group.");
      else {
        setSentTo(r.group.name);
        router.refresh();
      }
    });
  const reset = () =>
    betId &&
    start(async () => {
      const r = await rotateShareTokenAction(betId);
      setConfirmReset(false);
      if (r.error || !r.url) setNote(r.error ?? "Couldn't reset the link.");
      else {
        setUrl(r.url);
        setNote("New link ready. Old links now show “This link is closed.”");
      }
    });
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
        {(offerGroup || sentTo) && betId && (
          <div className="mt-4" aria-live="polite">
            {sentTo ? (
              <p className="flex items-center gap-2 text-label text-ink">
                <CheckIcon size={16} weight="bold" aria-hidden />
                Sent to {sentTo}. Add friends with the link.
              </p>
            ) : (
              <button
                type="button"
                onClick={sendToGroup}
                disabled={busy}
                className="press flex h-[52px] w-full items-center justify-center gap-2 rounded-[10px] bg-ink text-body font-semibold text-bg disabled:opacity-60"
              >
                <UsersThreeIcon size={18} weight="bold" aria-hidden />
                {busy ? "Creating…" : "Create group and send"}
              </button>
            )}
            {!sentTo && <p className="mt-1.5 text-center text-label text-ink-3">Starts “{defaultGroupName}”. Rename it any time.</p>}
          </div>
        )}
        <div className="mt-4">
          <ShareActions url={url} title={title} imageUrl={imageUrl} />
        </div>
        {canReset && betId && (
          <div className="mt-4 border-t border-line pt-3 text-label text-ink-2">
            {confirmReset ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Old links stop working and held picks are cleared.</span>
                <button type="button" onClick={reset} disabled={busy} className="min-h-11 font-semibold text-no">
                  {busy ? "Resetting…" : "Reset link"}
                </button>
                <button type="button" onClick={() => setConfirmReset(false)} className="min-h-11 font-semibold text-ink-2 hover:text-ink">
                  Keep it
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirmReset(true)} className="min-h-11 hover:text-ink">
                Reset link
              </button>
            )}
          </div>
        )}
        {note && (
          <p className="mt-2 text-label text-ink-2" role="status">
            {note}
          </p>
        )}
      </Sheet>
    </>
  );
}
