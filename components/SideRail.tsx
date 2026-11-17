"use client";

import { ChartLineUpIcon, ChatCircleDotsIcon, HouseIcon, PlusIcon, UsersThreeIcon, type Icon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { APP } from "@/lib/config";
import { cn } from "@/lib/util";

export const NAV_ITEMS: { href: string; label: string; icon: Icon; /** Other paths that belong to this tab. */ also?: string[] }[] = [
  { href: "/", label: "Home", icon: HouseIcon },
  { href: "/lines", label: "Lines", icon: ChartLineUpIcon, also: ["/props"] },
  { href: "/new", label: "Call it", icon: PlusIcon },
  { href: "/advisor", label: "Fam", icon: ChatCircleDotsIcon },
  { href: "/friends", label: "Friends", icon: UsersThreeIcon, also: ["/rivals", "/groups"] },
];

export const isNavActive = (href: string, path: string) => {
  if (href === "/") return path === "/";
  const under = (h: string) => path === h || path.startsWith(`${h}/`);
  return under(href) || (NAV_ITEMS.find((i) => i.href === href)?.also ?? []).some(under);
};

/**
 * Desktop shell (DIRECTION §3.1, §4.13): a slim fixed left rail at lg and up, replacing the bottom
 * bar. The wordmark row is 52px with the header's hairline, so the two read as one top edge.
 * Same five destinations as BottomNav; "Call it" is the one primary ink button. 44px rows, active
 * state is fill weight plus ink, never color alone.
 */
export function SideRail() {
  const path = usePathname();
  return (
    <aside data-side-rail className="fixed inset-y-0 left-0 z-40 hidden w-[var(--rail-w)] flex-col border-r border-line bg-bg lg:flex">
      <div className="flex h-[52px] shrink-0 items-center border-b border-line px-6">
        <Link href="/" className="flex h-11 items-center text-[17px] font-medium tracking-[-0.02em]" aria-label={`${APP.name} home`}>
          {APP.name}
        </Link>
      </div>
      <nav aria-label="Main" className="flex flex-col gap-1 px-3 pt-4">
        {NAV_ITEMS.map((it) => {
          const active = isNavActive(it.href, path);
          const Glyph = it.icon;
          if (it.href === "/new")
            return (
              <Link
                key={it.href}
                href={it.href}
                aria-current={active ? "page" : undefined}
                className="press my-2 flex h-10 items-center gap-2.5 rounded-[10px] bg-ink px-4 text-label font-medium text-bg hover:bg-ink/90"
              >
                <Glyph size={20} weight="bold" aria-hidden />
                {it.label}
              </Link>
            );
          return (
            <Link
              key={it.href}
              href={it.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "press flex h-10 items-center gap-3 rounded-full px-4 text-[14px] transition-colors duration-[var(--dur-1)]",
                active ? "border border-line bg-surface-2 font-medium text-ink" : "border border-transparent font-normal text-ink-2 hover:bg-surface-1 hover:text-ink",
              )}
            >
              <Glyph size={18} weight={active ? "fill" : "regular"} aria-hidden />
              {it.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}
