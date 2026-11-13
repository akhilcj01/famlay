"use client";

import { LinkBreakIcon, LinkIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { revokeRivalryLinksAction } from "@/app/actions";
import { cn } from "@/lib/util";

/**
 * The public-link row on the rivalry page (DIRECTION §4.15 item 3). Shown only while a live
 * /r/{token} link exists between the two players (either of them shared). A quiet settings-style
 * row (icon, title, one line of what the link shows) plus a two-tap Revoke: the first tap arms it
 * ("Revoke for both?", with Keep), the second kills every live link between you, after which the
 * page and its cards 404. Share again mints a new link. Esc or Keep disarms and returns focus to
 * Revoke. Motion is the shared `press` color/scale transition only, which reduced motion flattens.
 */
export function RevokeRivalryLink({ friendId, friendName, className }: { friendId: string; friendName: string; className?: string }) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const revokeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descId = useId();

  const disarm = () => {
    setArmed(false);
    setStatus("");
    revokeRef.current?.focus();
  };

  const onClick = () => {
    if (!armed) {
      setError("");
      setStatus(`Revoke for you and ${friendName}? Tap Revoke again to confirm.`);
      setArmed(true);
      return;
    }
    start(async () => {
      const r = await revokeRivalryLinksAction(friendId);
      if (r?.error) {
        setError(r.error);
        setStatus(r.error);
        setArmed(false);
        return;
      }
      setStatus("Link revoked");
      router.refresh();
    });
  };

  const title = pending ? "Revoking link" : armed ? "Revoke for both of you?" : "Public link is on";
  const desc = armed || pending ? `It stops working for you and ${friendName}.` : "Anyone with it sees your record, never amounts.";

  return (
    <div
      role="group"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onKeyDown={(e) => {
        if (e.key === "Escape" && armed && !pending) {
          e.stopPropagation();
          disarm();
        }
      }}
      className={cn("flex min-h-14 items-center gap-3 rounded-[14px] border border-line bg-surface-1 py-1.5 pl-4 pr-1.5", className)}
    >
      {armed || pending ? (
        <LinkBreakIcon size={20} className="shrink-0 text-no" aria-hidden />
      ) : (
        <LinkIcon size={20} className="shrink-0 text-ink-2" aria-hidden />
      )}
      <div className="min-w-0 flex-1 py-1">
        <p id={titleId} className="break-words text-label font-semibold text-ink">
          {title}
        </p>
        <p id={descId} className={cn("mt-0.5 break-words text-label", error ? "text-no" : "text-ink-2")}>
          {error || desc}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {armed && !pending && (
          <button
            type="button"
            onClick={disarm}
            className="press inline-flex h-11 items-center rounded-[10px] px-3 text-label font-semibold text-ink-2 hover:bg-surface-2 hover:text-ink"
          >
            Keep
          </button>
        )}
        <button
          ref={revokeRef}
          type="button"
          onClick={onClick}
          disabled={pending}
          aria-busy={pending || undefined}
          aria-describedby={descId}
          className={cn(
            "press inline-flex h-11 items-center whitespace-nowrap rounded-[10px] px-3 text-label font-semibold disabled:opacity-60",
            armed || pending ? "bg-no-tint text-no" : "text-ink-2 hover:bg-surface-2 hover:text-ink",
          )}
        >
          {armed || pending ? "Revoke" : "Revoke link"}
        </button>
      </div>
      <span className="sr-only" aria-live="polite">
        {status}
      </span>
    </div>
  );
}
