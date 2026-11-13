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
    <nav data-bottom-nav className="fixed inset-x-0 bottom-0 z-40 border-t lg:hidden border-line bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md">
      <div className="mx-auto grid max-w-md grid-cols-5">
        {items.map((it) => {
          const active = isNavActive(it.href, path);
          const Glyph = it.icon;
          if (it.href === "/new")
            return (
              <Link key={it.href} href={it.href} className="grid place-items-center py-2" aria-label="Post a line">
                <motion.span whileTap={{ scale: 0.95 }} className="grid h-11 w-11 place-items-center rounded-full bg-ink text-bg">
                  <Glyph size={22} weight="bold" />
                </motion.span>
              </Link>
            );
          return (
            <Link key={it.href} href={it.href} aria-current={active ? "page" : undefined} className={cn("grid place-items-center gap-0.5 py-2 text-[10px] font-medium", active ? "text-ink" : "text-ink-3")}>
              <Glyph size={20} weight={active ? "fill" : "regular"} />
              {it.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
