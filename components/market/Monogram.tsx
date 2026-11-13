import { identityColor, monogram } from "@/lib/market-view";
import { cn } from "@/lib/util";

/** Tile box + radius per size (§2.4: 24/32/40/64/96, plus 20 for dense stacks). Shared with GroupMark. */
export const TILE = { 20: "h-5 w-5 rounded-[6px]", 24: "h-6 w-6 rounded-[7px]", 32: "h-8 w-8 rounded-[9px]", 40: "h-10 w-10 rounded-[10px]", 64: "h-16 w-16 rounded-[14px]", 96: "h-24 w-24 rounded-[20px]" } as const;
export type TileSize = keyof typeof TILE;
const LETTER: Record<TileSize, string> = { 20: "text-[10px]", 24: "text-[11px]", 32: "text-[13px]", 40: "text-[15px]", 64: "text-[24px]", 96: "text-[36px] tracking-[-0.01em]" };

/** The tonal tile both marks sit on: identity color at 16% over surface-2, a 28% inner hairline. */
export function tileStyle(color: string) {
  return { backgroundColor: `color-mix(in srgb, ${color} 16%, var(--color-surface-2))`, boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} 28%, transparent)` };
}

/**
 * Monogram avatar (§2.4): 1-2 letters in Geist Sans 600 on the player's identity color at 16%
 * tint, ink letter. The only user avatar (D8): identity comes from id + username, there is no picker.
 */
export function Monogram({ id, name, size = 24, letters = 1, ring = false, className }: { id: string; name: string; size?: TileSize; letters?: 1 | 2; ring?: boolean; className?: string }) {
  const c = identityColor(id);
  return (
    <span
      title={name}
      aria-hidden
      className={cn("inline-grid shrink-0 select-none place-items-center font-semibold leading-none text-ink", TILE[size], LETTER[size], ring && "ring-2 ring-surface-1", className)}
      style={tileStyle(c)}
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
