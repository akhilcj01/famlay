import { identityColor, monogram } from "@/lib/market-view";
import { cn } from "@/lib/util";

const SIZES = { 20: "h-5 w-5 text-[10px] rounded-[6px]", 24: "h-6 w-6 text-[11px] rounded-[7px]", 32: "h-8 w-8 text-[13px] rounded-[9px]", 40: "h-10 w-10 text-[15px] rounded-[10px]", 64: "h-16 w-16 text-[24px] rounded-[14px]" } as const;

/**
 * Monogram avatar (§2.4): 1-2 letters in Geist Sans 600 on the player's identity color at 16%
 * tint, ink letter. Replaces emoji avatars on every screen D2 touches.
 */
export function Monogram({ id, name, size = 24, letters = 1, ring = false, className }: { id: string; name: string; size?: keyof typeof SIZES; letters?: 1 | 2; ring?: boolean; className?: string }) {
  const c = identityColor(id);
  return (
    <span
      title={name}
      aria-hidden
      className={cn("inline-grid shrink-0 select-none place-items-center font-semibold leading-none text-ink", SIZES[size], ring && "ring-2 ring-surface-1", className)}
      style={{ backgroundColor: `color-mix(in srgb, ${c} 16%, var(--color-surface-2))`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${c} 28%, transparent)` }}
    >
      {monogram(name, letters)}
    </span>
  );
}

/** Up to `max` monograms, overlapped, then "+n". */
export function AvatarStack({ people, max = 3, size = 20 }: { people: { id: string; username: string }[]; max?: number; size?: 20 | 24 }) {
  if (!people.length) return null;
  const shown = people.slice(0, max);
  return (
    <span className="inline-flex items-center" aria-label={people.map((p) => p.username).join(", ")}>
      <span className="flex -space-x-1.5">
        {shown.map((p) => (
          <Monogram key={p.id} id={p.id} name={p.username} size={size} ring />
        ))}
      </span>
      {people.length > max && <span className="num ml-1 text-micro text-ink-3">+{people.length - max}</span>}
    </span>
  );
}
