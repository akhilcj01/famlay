"use client";

import { CheckIcon, CopyIcon, ExportIcon, LinkSimpleIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { INVITE_TEXT } from "@/lib/invite-link";
import { cn } from "@/lib/util";
import { QrReveal, QrToggle, useShareLink } from "./ShareBar";

/**
 * Group invite as one capsule row: the link, Copy link, a share circle and a "Show QR" circle that
 * opens the invite's QR inline (a friend next to you scans it, picks a username, is in). Same
 * clipboard and native share behavior as ShareBar (its useShareLink hook), without the card around it.
 */
export function GroupInvite({ url, title, highlight = false, className }: { url: string; title: string; highlight?: boolean; className?: string }) {
  const { copy, share, copied, toast } = useShareLink(url, title, undefined, INVITE_TEXT);
  const [qr, setQr] = useState(false);
  const shown = url.replace(/^https?:\/\/[^/]+/, "");
  return (
    <div className={className}>
      {highlight && <p className="mb-2 text-[13px] text-ink">Share this with the group chat.</p>}
      <div className="flex items-center gap-2">
        <div className={cn("flex h-11 min-w-0 flex-1 items-center gap-2 rounded-full border bg-surface-2 pl-4 pr-1", highlight ? "border-line-strong" : "border-line")}>
          <LinkSimpleIcon size={16} className="shrink-0 text-ink-3" aria-hidden />
          <span className="shrink-0 text-[13px] text-ink">Invite</span>
          <span className="num min-w-0 flex-1 truncate text-[13px] text-ink-3" aria-hidden>
            {shown}
          </span>
          <button type="button" onClick={() => copy()} className="press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[13px] font-medium text-bg">
            {copied ? <CheckIcon size={14} aria-hidden /> : <CopyIcon size={14} aria-hidden />}
            {copied ? "Copied" : "Copy link"}
          </button>
        </div>
        <button type="button" onClick={share} aria-label="Share" title="Share" className="press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-ink hover:bg-surface-3">
          <ExportIcon size={18} aria-hidden />
        </button>
        <QrToggle open={qr} onToggle={() => setQr((v) => !v)} />
      </div>
      <QrReveal open={qr} url={url} label={title} hint="They scan it, pick a username and land in this group." />
      <p role="status" className={cn("text-[13px] text-ink-2", toast ? "mt-2" : "sr-only")}>
        {toast?.text ?? ""}
      </p>
    </div>
  );
}
