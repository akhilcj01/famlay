"use client";

import { CaretRightIcon, ChatCircleIcon, CheckIcon, CopyIcon, ExportIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { APP } from "@/lib/config";
import { INVITE_TEXT, inviteMessage, smsHref } from "@/lib/invite-link";
import { cn } from "@/lib/util";
import { GroupMark } from "./GroupMark";
import { InviteQR } from "./InviteQR";
import { trackShare, useShareLink } from "./ShareBar";

export type InviteGroup = { id: string; name: string; iconKey: string; /** absolute /join/[code] URL */ url: string };

/**
 * /invite for a user with at least one group: the group's QR as the object on screen, then Share
 * invite (native sheet, falls back to copy), Copy link and Text it (an sms: link with the body filled
 * in). Several groups: a chip row picks whose invite is up. Names and links only, never a roster.
 */
export function InvitePanel({ groups, initialId }: { groups: InviteGroup[]; initialId?: string }) {
  const [id, setId] = useState(() => (groups.some((g) => g.id === initialId) ? initialId! : groups[0].id));
  const group = groups.find((g) => g.id === id) ?? groups[0];
  const { copy, share, copied, toast } = useShareLink(group.url, `Join ${group.name} on ${APP.name}`, undefined, INVITE_TEXT);
  // The separator differs by platform and the user agent is only known in the browser: start with
  // the standard form (same markup as the server), switch after hydration on iOS.
  const [ua, setUa] = useState("");
  useEffect(() => setUa(navigator.userAgent), []);
  const secondary = "press flex h-11 flex-1 items-center justify-center gap-2 rounded-full border border-line bg-surface-2 text-[13px] font-medium text-ink hover:bg-surface-3";

  return (
    <div data-invite-panel>
      <p className="mt-1 text-[15px] leading-[1.45] text-ink-2">Show the code, or send the link.</p>

      {groups.length > 1 && (
        <div role="radiogroup" aria-label="Group" className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0">
          {groups.map((g) => (
            <button key={g.id} type="button" role="radio" aria-checked={g.id === group.id} onClick={() => setId(g.id)} className="chip shrink-0">
              <span className="max-w-[180px] truncate">{g.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 lg:grid lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start lg:gap-x-10">
        <InviteQR url={group.url} label={`Join ${group.name}`} className="max-w-[358px] lg:max-w-[320px]" />

        <div className="mt-1 lg:mt-0">
          <button type="button" onClick={share} className="press flex h-12 w-full items-center justify-center gap-2 rounded-full bg-ink text-[15px] font-medium text-bg">
            <ExportIcon size={18} aria-hidden />
            Share invite
          </button>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={() => copy()} className={secondary}>
              {copied ? <CheckIcon size={16} aria-hidden /> : <CopyIcon size={16} aria-hidden />}
              {copied ? "Copied" : "Copy link"}
            </button>
            <a href={smsHref(inviteMessage(group.url), ua)} className={secondary} data-invite-sms onClick={() => trackShare(group.url, "sms")}>
              <ChatCircleIcon size={16} aria-hidden />
              Text it
            </a>
          </div>
          <p role="status" className={cn("text-[13px] text-ink-2", toast ? "mt-3" : "sr-only")}>
            {toast?.text ?? ""}
          </p>

          {/* Where the friend ends up. Name only: no roster, no counts. */}
          <Link href={`/groups/${group.id}`} className="press mt-5 flex min-h-[60px] items-center gap-3 border-y border-line py-3">
            <GroupMark id={group.id} iconKey={group.iconKey} size={32} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] text-ink">{group.name}</span>
              <span className="block text-[13px] leading-[1.5] text-ink-3">They pick a username and land in your group.</span>
            </span>
            <CaretRightIcon size={14} className="shrink-0 text-ink-3" aria-hidden />
          </Link>
        </div>
      </div>
    </div>
  );
}
