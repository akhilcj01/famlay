"use client";

import { CheckIcon, ExportIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/util";
import { useRivalryShare } from "./useRivalryShare";

/**
 * Quiet secondary "Share rivalry" (ghost, 44px). Shares the public /vs page; falls back to copy
 * link with "Link copied" announced politely. Never shares amounts (the page has none).
 */
export function ShareRivalryButton({ url, title, text, imageUrl, label = "Share rivalry", className }: { url: string; title: string; text: string; imageUrl?: string; label?: string; className?: string }) {
  const { share, status } = useRivalryShare({ url, title, text, imageUrl });
  const copied = status === "Link copied";
  return (
    <span className={cn("inline-flex items-center", className)}>
      <button
        type="button"
        onClick={() => void share()}
        className="press -mr-2 inline-flex h-11 items-center gap-1.5 rounded-[10px] px-2 text-label font-semibold text-ink-2 hover:bg-surface-2 hover:text-ink"
      >
        {copied ? <CheckIcon size={16} weight="bold" aria-hidden /> : <ExportIcon size={16} aria-hidden />}
        {copied ? "Link copied" : label}
      </button>
      <span className="sr-only" aria-live="polite">
        {status}
      </span>
    </span>
  );
}
