import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/util";
import { Monogram, type TileSize } from "./market/Monogram";

/**
 * D9 primitives (DIRECTION §D9). Cards are solid `surface` (14px), buttons 10px, choices/filters are
 * full pills (`chip`), icon buttons and avatars are circles. Glass is only for floating chrome. Weights stop at 500.
 */

/**
 * A person's avatar: always their monogram on their identity color (D8). Identity is automatic from
 * id + username; there is no picker and no uploaded image yet.
 */
export function Avatar({ id, name, size = 32, ring, className }: { id: string; name: string; size?: TileSize; ring?: boolean; className?: string }) {
  return <Monogram id={id} name={name} size={size} ring={ring} className={className} />;
}

/** Solid card, 14px. `floating` makes it glass (sheets, a floating create card). Never nest cards. */
export function Card({ children, className, floating }: { children: ReactNode; className?: string; floating?: boolean }) {
  return <div className={cn("rounded-[14px]", floating ? "glass" : "surface", className)}>{children}</div>;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-center justify-between">
      {/* Sentence-case section head, 13px ink-2: quiet, never shouting. */}
      <h2 className="text-[13px] font-medium leading-5 tracking-[-0.005em] text-ink-2">{children}</h2>
      {action}
    </div>
  );
}

/** Status pill (read-only). */
export function Pill({ children, tone = "mute", className }: { children: ReactNode; tone?: "mute" | "yes" | "no" | "gold"; className?: string }) {
  const t = {
    mute: "border-line bg-surface-2 text-ink-2",
    yes: "border-yes/25 text-yes bg-yes-tint",
    no: "border-no/25 text-no bg-no-tint",
    gold: "border-gold/25 text-gold bg-gold/10",
  }[tone];
  return <span className={cn("inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium num", t, className)}>{children}</span>;
}

/** Selectable glass pill (h-9, 13px). Selected = ink on light. */
export function Chip({ selected, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return (
    <button type="button" aria-pressed={selected ?? undefined} className={cn("chip", className)} {...rest}>
      {children}
    </button>
  );
}

/** Segmented control: a pill track, the active segment is a raised light pill. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  options: { value: T; label: ReactNode }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex h-10 items-center gap-0.5 rounded-full border border-line bg-surface-1 p-1", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "press h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors",
            o.value === value ? "bg-ink text-bg" : "text-ink-2 hover:text-ink",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Circular icon button, 44px. `label` is the accessible name. */
export function IconButton({ label, children, className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={cn("press grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface-2 text-ink hover:bg-surface-3", className)} {...rest}>
      {children}
    </button>
  );
}

const BTN = {
  primary: "bg-ink text-bg hover:bg-ink/90",
  secondary: "border border-line bg-surface-2 text-ink hover:bg-surface-3",
  ghost: "text-ink-2 hover:text-ink",
} as const;

/** Button, 10px radius. Primary is ink fill with #0A0B0D text (never green); secondary is surface-2. */
export function Button({ variant = "primary", className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof BTN }) {
  return (
    <button type="button" className={cn("press inline-flex h-11 items-center justify-center gap-2 rounded-[10px] px-5 text-[14px] font-medium disabled:opacity-40", BTN[variant], className)} {...rest}>
      {children}
    </button>
  );
}

export function ButtonLink({ href, children, variant = "primary", className }: { href: string; children: ReactNode; variant?: "primary" | "ghost"; className?: string }) {
  return (
    <Link href={href} className={cn("press inline-flex h-11 items-center justify-center gap-2 rounded-[10px] px-5 text-[14px] font-medium", variant === "primary" ? BTN.primary : BTN.secondary, className)}>
      {children}
    </Link>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-[14px] border border-dashed border-line-strong px-6 py-8 text-center text-[14px] text-ink-2">{children}</div>;
}

export function ResultDots({ results }: { results: ("W" | "L" | "P")[] }) {
  return (
    <div className="flex gap-1">
      {results.map((r, i) => (
        <span
          key={i}
          className={cn(
            "grid h-5 w-5 place-items-center rounded-full text-[10px] font-medium",
            r === "W" ? "bg-yes-tint text-yes" : r === "L" ? "bg-no-tint text-no" : "bg-surface-2 text-ink-3",
          )}
        >
          {r}
        </span>
      ))}
    </div>
  );
}
