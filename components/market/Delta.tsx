import { ArrowDownIcon, ArrowUpIcon } from "@phosphor-icons/react/ssr";
import type { Move } from "@/lib/market-view";
import { cn } from "@/lib/util";

/** Movement since the opening price: colored arrow plus points, never color alone. */
export function Delta({ move, className }: { move: Move | null; className?: string }) {
  if (!move) return null;
  if (move.dir === "flat")
    return (
      <span className={cn("num inline-flex items-center text-[12px] font-semibold text-flat", className)} aria-label="Unchanged since open">
        –
      </span>
    );
  const up = move.dir === "up";
  const Icon = up ? ArrowUpIcon : ArrowDownIcon;
  return (
    <span className={cn("num inline-flex items-center gap-0.5 text-[12px] font-semibold", up ? "text-yes" : "text-no", className)} aria-label={`${up ? "Up" : "Down"} ${move.points} points since open`}>
      <Icon size={12} weight="bold" aria-hidden />
      {move.points}
    </span>
  );
}
