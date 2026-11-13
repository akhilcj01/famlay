"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { cn } from "@/lib/util";

const items = [
  { href: "/", label: "Home", icon: "◉" },
  { href: "/feed", label: "Feed", icon: "≋" },
  { href: "/new", label: "Call it", icon: "+" },
  { href: "/rivals", label: "Rivals", icon: "⚔" },
  { href: "/groups", label: "Groups", icon: "◆" },
];

export function BottomNav() {
  const path = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
      <div className="mx-auto grid max-w-md grid-cols-5">
        {items.map((it) => {
          const active = it.href === "/" ? path === "/" : path.startsWith(it.href);
          if (it.href === "/new")
            return (
              <Link key={it.href} href={it.href} className="grid place-items-center py-2">
                <motion.span
                  whileTap={{ scale: 0.9 }}
                  className="grid h-11 w-11 place-items-center rounded-2xl bg-yes text-2xl font-bold text-black shadow-[0_0_24px_-4px_#00f08a]"
                >
                  +
                </motion.span>
              </Link>
            );
          return (
            <Link key={it.href} href={it.href} className={cn("relative grid place-items-center gap-0.5 py-2.5 text-[10px] font-medium", active ? "text-ink" : "text-mute")}>
              <span className="text-base leading-none">{it.icon}</span>
              {it.label}
              {active && <motion.span layoutId="nav-dot" className="absolute top-0 h-0.5 w-6 rounded-full bg-yes" />}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
