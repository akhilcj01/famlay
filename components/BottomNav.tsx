"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { cn } from "@/lib/util";
import { NAV_ITEMS as items, isNavActive } from "./SideRail";

/** Phone tab bar. Hidden at lg and up, where SideRail takes over (§4.13). */
export function BottomNav() {
  const path = usePathname();
  return (
    <nav data-bottom-nav className="pointer-events-none fixed inset-x-0 bottom-0 z-40 bg-gradient-to-t from-bg from-40% to-transparent px-3 pb-[calc(10px+env(safe-area-inset-bottom))] pt-6 lg:hidden">
      <div className="glass-bar pointer-events-auto mx-auto grid h-16 max-w-md grid-cols-5 items-center rounded-full px-1">
        {items.map((it) => {
          const active = isNavActive(it.href, path);
          const Glyph = it.icon;
          if (it.href === "/new")
            return (
              <Link key={it.href} href={it.href} className="grid place-items-center" aria-label="Post a line">
                <motion.span whileTap={{ scale: 0.95 }} className="grid h-11 w-11 place-items-center rounded-full bg-ink text-bg shadow-[inset_0_-1px_0_rgb(0_0_0/0.12)]">
                  <Glyph size={20} weight="regular" />
                </motion.span>
              </Link>
            );
          return (
            <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined} className={cn("relative flex h-14 flex-col items-center justify-center gap-0.5 text-[10px] font-medium tracking-[0.01em] transition-colors", active ? "text-ink" : "text-ink-3 hover:text-ink-2")}>
              <span className={cn("grid h-7 w-7 place-items-center rounded-full transition-colors", active && "bg-surface-3")}>
                <Glyph size={18} weight={active ? "fill" : "regular"} />
              </span>
              {it.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
