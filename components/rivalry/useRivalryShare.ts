"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const isAbort = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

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

export type ShareOutcome = "shared" | "copied" | "failed" | "cancelled";

/**
 * Share the public rivalry page (/vs/a/b). Web Share with the 1:1 card attached when the browser
 * can share files (the PNG is prefetched so the tap keeps its user activation), else a plain
 * link share, else copy link. A dismissed share sheet (AbortError) is silent.
 */
export function useRivalryShare({ url, title, text, imageUrl }: { url: string; title: string; text: string; imageUrl?: string }) {
  const file = useRef<File | null>(null);
  const [status, setStatus] = useState<string>("");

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

  const copy = useCallback(async (): Promise<ShareOutcome> => {
    const ok = await writeClipboard(url);
    setStatus(ok ? "Link copied" : "Couldn't copy the link");
    return ok ? "copied" : "failed";
  }, [url]);

  const share = useCallback(async (): Promise<ShareOutcome> => {
    if (typeof navigator.share !== "function") return copy();
    const f = file.current;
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
      return copy();
    }
  }, [copy, title, text, url]);

  return { share, copy, status };
}
