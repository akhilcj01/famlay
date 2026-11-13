import {
  ArrowBendUpRightIcon,
  CheckCircleIcon,
  CrosshairIcon,
  EyeIcon,
  FlagBannerIcon,
  LightningIcon,
  LockSimpleIcon,
  MoonIcon,
  NotePencilIcon,
  PencilLineIcon,
  PlusCircleIcon,
  PlusIcon,
  PulseIcon,
  RankingIcon,
  SquaresFourIcon,
  TrendUpIcon,
  UsersIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/ssr";
import type { Icon } from "@phosphor-icons/react";
import type { Tier } from "@/lib/badges";
import { cn } from "@/lib/util";

/** Every icon a badge can name (BadgeDef.icon). The OG fallback paths live in ./badge-icon-paths.ts. */
export const BADGE_ICONS: Record<string, Icon> = {
  FlagBanner: FlagBannerIcon,
  PlusCircle: PlusCircleIcon,
  NotePencil: NotePencilIcon,
  SquaresFour: SquaresFourIcon,
  Lightning: LightningIcon,
  TrendUp: TrendUpIcon,
  Pulse: PulseIcon,
  ArrowBendUpRight: ArrowBendUpRightIcon,
  Users: UsersIcon,
  Ranking: RankingIcon,
  CheckCircle: CheckCircleIcon,
  Moon: MoonIcon,
  Crosshair: CrosshairIcon,
  UsersThree: UsersThreeIcon,
  Plus: PlusIcon,
  Eye: EyeIcon,
  PencilLine: PencilLineIcon,
};

/** Tier metal. Gold is the --gold token (badges are one of its three jobs, §2.2). */
export const TIER_COLOR: Record<Tier, string> = { bronze: "#c98a5a", silver: "#c9d1dc", gold: "var(--color-gold)" };

const SIZE = {
  32: { box: "h-8 w-8", glyph: 16, lock: 12 },
  40: { box: "h-10 w-10", glyph: 20, lock: 12 },
  48: { box: "h-12 w-12", glyph: 24, lock: 14 },
} as const;

/**
 * Badge medallion (D8): the badge's Phosphor icon in a round tile. Unlocked: fill weight in the tier
 * metal on a 12% tint with a tier ring. Locked: the same glyph in regular weight, muted, with a small
 * LockSimple tab so the shape still teaches what's left to earn. Decorative; the name sits beside it.
 */
export function BadgeIcon({ icon, tier, unlocked, size = 48, className }: { icon: string; tier: Tier | string; unlocked: boolean; size?: keyof typeof SIZE; className?: string }) {
  const Glyph = BADGE_ICONS[icon] ?? PlusCircleIcon;
  const metal = TIER_COLOR[tier as Tier] ?? TIER_COLOR.bronze;
  const s = SIZE[size];
  return (
    <span
      aria-hidden
      className={cn("relative inline-grid shrink-0 place-items-center rounded-full", s.box, className)}
      style={
        unlocked
          ? { backgroundColor: `color-mix(in srgb, ${metal} 12%, var(--color-surface-2))`, boxShadow: `inset 0 0 0 1.5px color-mix(in srgb, ${metal} 60%, transparent)` }
          : { backgroundColor: "var(--color-surface-2)", boxShadow: "inset 0 0 0 1px var(--color-line)" }
      }
    >
      <Glyph size={s.glyph} weight={unlocked ? "fill" : "regular"} style={{ color: unlocked ? metal : "var(--color-ink-3)" }} />
      {!unlocked && (
        <span className="absolute -bottom-0.5 -right-0.5 grid place-items-center rounded-full bg-surface-3 p-[3px] ring-2 ring-surface-1">
          <LockSimpleIcon size={s.lock} weight="bold" className="text-ink-3" />
        </span>
      )}
    </span>
  );
}
