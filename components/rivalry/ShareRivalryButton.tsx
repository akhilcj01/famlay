"use client";

import { CheckIcon, ExportIcon } from "@phosphor-icons/react";
import { cn } from "@/lib/util";
import { useRivalryShare, type RivalryLink } from "./useRivalryShare";

/**
 * Quiet secondary "Share rivalry" (ghost, 44px). Shares the public /r/{token} page, minting the
 * link on the first tap when there isn't one; falls back to copy link with "Link copied" announced
 * politely. States: idle (label), busy while the link is minted ("Getting link", aria-busy),
 * "Link copied" (Check), "Link ready" (the sheet couldn't open after minting; the next tap shares).
 * Never shares amounts (the page has none).
 */
export function ShareRivalryButton({
  friendId,
  link,
  title,
  text,
  label = "Share rivalry",
  className,
}: {
  friendId?: string;
  link?: RivalryLink | null;
  title: string;
  text: string;
  label?: string;
  className?: string;
}) {
  const { share, status, busy } = useRivalryShare({ friendId, link, title, text });
  const copied = status === "Link copied";
  const ready = status === "Link ready. Tap Share again";
  // Visible text stays short on the back row; the live region below carries the full status.
  const visible = busy ? "Getting link" : copied ? "Link copied" : ready ? "Link ready" : label;
  return (
    <span className={cn("inline-flex items-center", className)}>
      <button
        type="button"
        onClick={() => void share()}
        disabled={busy}
        aria-busy={busy || undefined}
        aria-label={ready ? `Link ready. ${label}` : undefined}
        className={cn(
          "press -mr-2 inline-flex h-11 min-w-11 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-2 text-label font-semibold hover:bg-surface-2 hover:text-ink disabled:opacity-60",
          copied || ready ? "text-ink" : "text-ink-2",
        )}
      >
        {copied ? <CheckIcon size={16} weight="bold" aria-hidden /> : <ExportIcon size={16} aria-hidden />}
        {visible}
      </button>
      <span className="sr-only" aria-live="polite">
        {status}
      </span>
    </span>
  );
}
