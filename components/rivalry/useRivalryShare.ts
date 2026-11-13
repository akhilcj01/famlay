"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { shareRivalryAction } from "@/app/actions";

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";
const isNotAllowed = (e: unknown) => e instanceof DOMException && e.name === "NotAllowedError";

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

export type ShareOutcome = "shared" | "copied" | "failed" | "cancelled" | "ready";
export type RivalryLink = { url: string; imageUrl: string };

/**
 * Share a rivalry's public link (/r/{token}). The link is unguessable and revocable, and is minted
 * by the server only on the first Share tap (`friendId`); pass `link` when one already exists.
 * Web Share with the 1:1 card attached when the browser can share files (prefetched so the tap keeps
 * its user activation), else a plain link share, else copy link. A dismissed sheet is silent.
 *
 * Minting needs a round trip, and some browsers (Safari) drop the tap's user activation across it.
 * Then the sheet can't open: we keep the fresh link, say "Link ready", and the next tap shares
 * instantly.
 */
export function useRivalryShare({ friendId, link: initial, title, text }: { friendId?: string; link?: RivalryLink | null; title: string; text: string }) {
  const file = useRef<File | null>(null);
  const [link, setLink] = useState<RivalryLink | null>(initial ?? null);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);

  useEffect(() => setLink(initial ?? null), [initial?.url, initial?.imageUrl]); // eslint-disable-line react-hooks/exhaustive-deps

  const imageUrl = link?.imageUrl;
  useEffect(() => {
    file.current = null;
    if (!imageUrl || typeof navigator === "undefined" || typeof navigator.canShare !== "function") return;
    const ctl = new AbortController();
    const t = setTimeout(() => {
      fetch(imageUrl, { signal: ctl.signal })
        .then((r) => (r.ok && r.headers.get("content-type")?.startsWith("image/") ? r.blob() : null))
        .then((b) => {
          if (!b) return;
          const f = new File([b], "callit-rivalry.png", { type: b.type || "image/png" });
          if (navigator.canShare({ files: [f] })) file.current = f;
        })
        .catch(() => {});
    }, 300);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [imageUrl]);

  useEffect(() => {
    if (!status) return;
    const t = window.setTimeout(() => setStatus(""), 2400);
    return () => window.clearTimeout(t);
  }, [status]);

  const copyUrl = useCallback(async (url: string): Promise<ShareOutcome> => {
    const ok = await writeClipboard(url);
    setStatus(ok ? "Link copied" : "Couldn't copy the link");
    return ok ? "copied" : "failed";
  }, []);

  const ensure = useCallback(async (): Promise<{ link: RivalryLink; fresh: boolean } | null> => {
    if (link) return { link, fresh: false };
    if (!friendId) return null;
    setBusy(true);
    try {
      const r = await shareRivalryAction(friendId);
      if (!r.url || !r.imageUrl) {
        setStatus(r.error ?? "Couldn't make a link");
        return null;
      }
      const next = { url: r.url, imageUrl: r.imageUrl };
      setLink(next);
      return { link: next, fresh: true };
    } finally {
      setBusy(false);
    }
  }, [friendId, link]);

  const share = useCallback(async (): Promise<ShareOutcome> => {
    const got = await ensure();
    if (!got) return "failed";
    const { url } = got.link;
    if (typeof navigator.share !== "function") return copyUrl(url);
    const f = got.fresh ? null : file.current;
    if (f) {
      try {
        await navigator.share({ title, text, url, files: [f] });
        return "shared";
      } catch (e) {
        if (isAbort(e)) return "cancelled";
      }
    }
    try {
      await navigator.share({ title, text, url });
      return "shared";
    } catch (e) {
      if (isAbort(e)) return "cancelled";
      if (got.fresh && isNotAllowed(e)) {
        setStatus("Link ready. Tap Share again");
        return "ready";
      }
      return copyUrl(url);
    }
  }, [copyUrl, ensure, title, text]);

  const copy = useCallback(async (): Promise<ShareOutcome> => {
    const got = await ensure();
    return got ? copyUrl(got.link.url) : "failed";
  }, [copyUrl, ensure]);

  return { share, copy, status, busy, link };
}
