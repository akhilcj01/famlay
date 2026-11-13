import { cn } from "@/lib/util";

/**
 * Where a price came from: "Live", "AI line", "Model line", "Set by TJ". One quiet style for all
 * four (Geist Mono, muted ink); never warning-styled.
 */
export function SourceTag({ label, className }: { label: string; className?: string }) {
  return <span className={cn("font-mono text-[11px] leading-4 tracking-normal text-ink-3", className)}>{label}</span>;
}
