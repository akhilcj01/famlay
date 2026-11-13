import { cn } from "@/lib/util";

/**
 * Where a price came from: "Live", "AI line", "Model line", "Set by TJ". One quiet style for all
 * four (12px, muted ink); never warning-styled.
 */
export function SourceTag({ label, className }: { label: string; className?: string }) {
  return <span className={cn("text-[12px] leading-4 text-ink-3", className)}>{label}</span>;
}
