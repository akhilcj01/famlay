import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/util";
import { Monogram, type TileSize } from "./market/Monogram";

/**
 * A person's avatar: always their monogram on their identity color (D8). Identity is automatic from
 * id + username; there is no picker and no uploaded image yet.
 */
export function Avatar({ id, name, size = 32, ring, className }: { id: string; name: string; size?: TileSize; ring?: boolean; className?: string }) {
  return <Monogram id={id} name={name} size={size} ring={ring} className={className} />;
}

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("rounded-2xl border border-line bg-panel/90 backdrop-blur", className)}>{children}</div>;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-7 flex items-center justify-between">
      {/* Sentence-case section head (§2.1); no uppercase tracked labels. */}
      <h2 className="text-[15px] font-semibold leading-5 text-ink">{children}</h2>
      {action}
    </div>
  );
}

export function Pill({ children, tone = "mute", className }: { children: ReactNode; tone?: "mute" | "yes" | "no" | "gold"; className?: string }) {
  const t = {
    mute: "border-line text-mute",
    yes: "border-yes/40 text-yes bg-yes-dim",
    no: "border-no/40 text-no bg-no-dim",
    gold: "border-gold/40 text-gold bg-gold/10",
  }[tone];
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium", t, className)}>{children}</span>;
}

export function ButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "ghost"; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition active:scale-[0.98]",
        variant === "primary" ? "bg-yes text-black hover:brightness-110" : "border border-line bg-panel-2 text-ink hover:border-mute/50",
        className,
      )}
    >
      {children}
    </Link>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-mute">{children}</div>;
}

export function ResultDots({ results }: { results: ("W" | "L" | "P")[] }) {
  return (
    <div className="flex gap-1">
      {results.map((r, i) => (
        <span
          key={i}
          className={cn(
            "grid h-5 w-5 place-items-center rounded text-[10px] font-bold",
            r === "W" ? "bg-yes/15 text-yes" : r === "L" ? "bg-no/15 text-no" : "bg-line text-mute",
          )}
        >
          {r}
        </span>
      ))}
    </div>
  );
}
