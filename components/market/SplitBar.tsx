import { cn } from "@/lib/util";

/**
 * "The line": one 8px full-radius track, ink on the left, surface-3 on the right, 3px gap.
 * `left` is the left side's share (0-1). Decorative; the numbers next to it carry the meaning.
 */
export function SplitBar({ left, className, thin }: { left: number; className?: string; thin?: boolean }) {
  const pct = Math.min(97, Math.max(3, Math.round((Number.isFinite(left) ? left : 0.5) * 100)));
  return (
    <span className={cn("flex w-full gap-[3px]", thin ? "h-1" : "h-2", className)} aria-hidden>
      <span className="h-full rounded-full bg-ink transition-[width] duration-[var(--dur-4)] ease-[var(--ease-out)]" style={{ width: `${pct}%` }} />
      <span className="h-full min-w-0 flex-1 rounded-full bg-surface-3" />
    </span>
  );
}

/** WON / PUSH stamp: the one place an uppercase tracked label is allowed. */
export function Stamp({ kind, className }: { kind: "won" | "push"; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[10px] font-medium leading-none tracking-[0.08em]",
        kind === "won" ? "border-yes/50 text-yes" : "border-line-strong text-flat",
        className,
      )}
    >
      {kind === "won" ? "WON" : "PUSH"}
    </span>
  );
}
