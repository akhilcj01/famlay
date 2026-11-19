"use client";

import { CheckIcon, CopyIcon, ExportIcon, QrCodeIcon, UsersThreeIcon, XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { createGroupAndSendAction, rotateShareTokenAction } from "@/app/actions";
import { DUR, EASE_OUT } from "@/lib/motion";
import { trackClient } from "./Analytics";
import { InviteQR } from "./InviteQR";
import { Sheet } from "./market/Sheet";

type Toast = { text: string; id: number } | null;

/** One event per share, by method. Only the kind of link is sent (an invite or a bet), never the link. */
export function trackShare(url: string, method: "share" | "copy" | "sms" | "qr") {
  if (/\/join\//.test(url)) trackClient("invite_shared", { method, surface: "group" });
  else trackClient("bet_shared", { method });
}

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
 * `shareText` replaces the bet wording ("Pick a side: ...") for links that aren't a bet (an invite).
 */
export function useShareLink(url: string, title: string, imageUrl?: string, shareText?: string) {
  const [copied, setCopied] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const file = useRef<File | null>(null);
  const text = shareText ?? `Pick a side: ${title}`;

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
        trackShare(url, "copy");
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
        trackShare(url, "share");
        return;
      } catch (e) {
        if (isAbort(e)) return;
        // Some targets reject files (TypeError / NotAllowedError); try the plain link below.
      }
    }
    try {
      await navigator.share({ title, text, url });
      trackShare(url, "share");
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
          className="mt-3 text-[13px] text-ink-2"
        >
          {toast.text}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

/**
 * Copy link + Share as two buttons (no raw URL field), plus a "Show QR" circle that opens the link's
 * QR code inline for a friend standing next to you. Used by the bet share sheet and ShareBar.
 */
export function ShareActions({ url, title, imageUrl, quiet }: { url: string; title: string; imageUrl?: string; /** another ink action sits next to it: Share drops to a secondary capsule */ quiet?: boolean }) {
  const { copy, share, copied, toast } = useShareLink(url, title, imageUrl);
  const [qr, setQr] = useState(false);
  const secondary = "press flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-line bg-surface-2 text-[13px] font-medium text-ink hover:bg-surface-3";
  return (
    <div>
      <div className="flex gap-2">
        <button type="button" onClick={() => copy()} className={secondary}>
          {copied ? <CheckIcon size={16} aria-hidden /> : <CopyIcon size={16} aria-hidden />}
          {copied ? "Copied" : "Copy link"}
        </button>
        <button type="button" onClick={share} className={quiet ? secondary : "press flex h-11 flex-1 items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-medium text-bg"}>
          <ExportIcon size={16} aria-hidden />
          Share
        </button>
        <QrToggle open={qr} onToggle={() => setQr((v) => !v)} />
      </div>
      <QrReveal open={qr} url={url} label={title} hint="A friend scans this to pick a side." />
      <ShareToast toast={toast} />
    </div>
  );
}

/** The 44px "Show QR" circle next to a link's copy and share controls. */
export function QrToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      aria-label={open ? "Hide QR" : "Show QR"}
      title={open ? "Hide QR" : "Show QR"}
      data-qr-toggle
      className={open ? "press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line-strong bg-surface-3 text-ink" : "press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-ink hover:bg-surface-3"}
    >
      <QrCodeIcon size={18} aria-hidden />
    </button>
  );
}

/** The QR a QrToggle opens, in place under the row. */
export function QrReveal({ open, url, label, hint }: { open: boolean; url: string; label: string; hint: string }) {
  useEffect(() => {
    if (open) trackShare(url, "qr");
  }, [open, url]);
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div key="qr" initial={{ y: 6, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: DUR[3], ease: EASE_OUT }} className="pt-4">
          <InviteQR url={url} label={label} />
          <p className="text-[13px] text-ink-3">{hint}</p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Inline share block (group invite page). */
export function ShareBar({ url, title, imageUrl, highlight = false }: { url: string; title: string; imageUrl?: string; highlight?: boolean }) {
  return (
    <div>
      {highlight && <p className="mb-3 text-[13px] text-ink-2">Share this with the group chat.</p>}
      <ShareActions url={url} title={title} imageUrl={imageUrl} />
    </div>
  );
}

/** Creates a group for a bet and sends it there (§4.12 B): one tap, default name. */
function useSendToGroup(betId?: string) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const send = () =>
    betId &&
    start(async () => {
      const r = await createGroupAndSendAction(betId);
      if (r.error || !r.group) setNote(r.error ?? "Couldn't create the group.");
      else {
        setSentTo(r.group.name);
        router.refresh();
      }
    });
  return { send, busy, sentTo, note };
}

/**
 * Right after a bet is posted: one quiet strip at the top of the page with the share actions. It
 * sits in the page flow and never dims or blocks it, so a badge toast landing at the same moment
 * leaves nothing behind. Dismissible; the header's Share button opens the full sheet any time.
 */
export function JustPosted({ url, title, imageUrl, betId, offerGroup = false, defaultGroupName = "" }: { url: string; title: string; imageUrl?: string; betId?: string; offerGroup?: boolean; defaultGroupName?: string }) {
  const [shown, setShown] = useState(true);
  const group = useSendToGroup(betId);
  useEffect(() => {
    // Drop ?new=1 so a reload doesn't show it again.
    const u = new URL(window.location.href);
    if (u.searchParams.has("new")) {
      u.searchParams.delete("new");
      window.history.replaceState(window.history.state, "", u.pathname + (u.search ? u.search : "") + u.hash);
    }
  }, []);
  return (
    <AnimatePresence initial={false}>
      {shown && (
        <motion.section
          key="posted"
          aria-label="Your line is up"
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: { duration: DUR[2] } }}
          transition={{ duration: DUR[3], ease: EASE_OUT }}
          className="mt-3 rounded-[14px] border border-line bg-surface-1 p-4"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[15px] font-medium text-ink">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink text-bg">
                  <CheckIcon size={12} aria-hidden />
                </span>
                Your line is up
              </p>
              <p className="mt-1 text-[13px] leading-[1.45] text-ink-3">Send it to the group. Friends pick a side from the link.</p>
            </div>
            <button type="button" onClick={() => setShown(false)} className="press -mr-2 -mt-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink-3 hover:text-ink" aria-label="Dismiss">
              <XIcon size={18} aria-hidden />
            </button>
          </div>
          {offerGroup && betId && (
            <div className="mt-3" aria-live="polite">
              {group.sentTo ? (
                <p className="flex items-center gap-2 text-[13px] text-ink">
                  <CheckIcon size={16} aria-hidden />
                  Sent to {group.sentTo}. Add friends with the link.
                </p>
              ) : (
                <button type="button" onClick={group.send} disabled={group.busy} className="press flex h-11 w-full items-center justify-center gap-2 rounded-full bg-ink text-[13px] font-medium text-bg disabled:opacity-60">
                  <UsersThreeIcon size={16} aria-hidden />
                  {group.busy ? "Creating…" : `Create “${defaultGroupName}” and send`}
                </button>
              )}
              {group.note && <p className="mt-2 text-[13px] text-no">{group.note}</p>}
            </div>
          )}
          <div className="mt-3">
            <ShareActions url={url} title={title} imageUrl={imageUrl} quiet={offerGroup && !group.sentTo && !!betId} />
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}

/** Bet page share: a button in the header that opens a sheet with the card preview, Copy link and native Share. */
export function ShareButton({
  url: initialUrl,
  title,
  imageUrl,
  betId,
  canReset = false,
  offerGroup = false,
  defaultGroupName = "",
}: {
  url: string;
  title: string;
  imageUrl?: string;
  betId?: string;
  /** creator: "Reset link" rotates the invite token (old links close, held picks clear) */
  canReset?: boolean;
  /** creator with no group yet: "Create group and send" (§4.12 B), one confirm, default name */
  offerGroup?: boolean;
  defaultGroupName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState(initialUrl);
  useEffect(() => setUrl(initialUrl), [initialUrl]);
  const [busy, start] = useTransition();
  const group = useSendToGroup(betId);
  const sentTo = group.sentTo;
  const sendToGroup = group.send;
  const [confirmReset, setConfirmReset] = useState(false);
  const [note, setNote] = useState<string | null>(null);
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
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="press mr-2 flex h-11 items-center" aria-label="Share this bet">
        <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface-2 px-3.5 text-[13px] font-medium text-ink hover:bg-surface-3">
          <ExportIcon size={16} aria-hidden />
          Share
        </span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Share this bet">
        <p className="text-[13px] leading-[1.45] text-ink-3">Friends pick a side from the link.</p>
        {imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={imageUrl} alt={`Share card: ${title}`} className="mt-4 aspect-[1200/630] w-full rounded-[14px] border border-line bg-surface-2 object-cover" />
        )}
        {(offerGroup || sentTo) && betId && (
          <div className="mt-4" aria-live="polite">
            {sentTo ? (
              <p className="flex items-center gap-2 text-[13px] text-ink">
                <CheckIcon size={16} aria-hidden />
                Sent to {sentTo}. Add friends with the link.
              </p>
            ) : (
              <button
                type="button"
                onClick={sendToGroup}
                disabled={group.busy}
                className="press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-bg disabled:opacity-60"
              >
                <UsersThreeIcon size={18} aria-hidden />
                {group.busy ? "Creating…" : "Create group and send"}
              </button>
            )}
            {!sentTo && <p className="mt-2 text-[13px] text-ink-3">Starts “{defaultGroupName}”. Rename it any time.</p>}
          </div>
        )}
        <div className="mt-4">
          <ShareActions url={url} title={title} imageUrl={imageUrl} quiet={offerGroup && !sentTo && !!betId} />
        </div>
        {canReset && betId && (
          <div className="mt-4 border-t border-line pt-2 text-[13px] text-ink-3">
            {confirmReset ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>Old links stop working and held picks are cleared.</span>
                <button type="button" onClick={reset} disabled={busy} className="min-h-11 text-no">
                  {busy ? "Resetting…" : "Reset link"}
                </button>
                <button type="button" onClick={() => setConfirmReset(false)} className="min-h-11 text-ink-2 hover:text-ink">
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
        {(note ?? group.note) && (
          <p className="mt-2 text-[13px] text-ink-2" role="status">
            {note ?? group.note}
          </p>
        )}
      </Sheet>
    </>
  );
}
