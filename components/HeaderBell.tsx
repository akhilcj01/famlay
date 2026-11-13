"use client";

import { BellIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { unreadBadge } from "@/lib/ledger-view";
import { cn } from "@/lib/util";

/**
 * Header bell (§4.13). Phosphor Bell, regular at 20px, fill on /inbox. 44px target. Unread shows
 * as a compact count in tabular mono on a --yes tint ("9+" cap), not a red notification blob; the
 * count is in the accessible name, never color alone.
 */
export function HeaderBell({ unread }: { unread: number }) {
  const path = usePathname();
  const here = path === "/inbox" || path.startsWith("/inbox/");
  // On /inbox the rows carry their own unread dots, so the bell shows no count there.
  const badge = here ? null : unreadBadge(unread);
  return (
    <Link
      href="/inbox"
      aria-current={here ? "page" : undefined}
      aria-label={badge ? `Inbox, ${unread} unread` : "Inbox"}
      className={cn("press relative grid h-11 w-11 place-items-center rounded-[10px] hover:bg-surface-2 hover:text-ink", here ? "text-ink" : "text-ink-2")}
    >
      <BellIcon size={20} weight={here ? "fill" : "regular"} aria-hidden />
      {badge && (
        <span
          aria-hidden
          className="num-mono absolute left-[23px] top-[7px] flex h-4 min-w-4 items-center justify-center rounded-[5px] bg-yes px-1 text-[10px] font-semibold leading-none text-yes-ink ring-2 ring-bg"
        >
          {badge}
        </span>
      )}
    </Link>
  );
}
