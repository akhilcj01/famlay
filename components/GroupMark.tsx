import {
  BarbellIcon,
  BasketballIcon,
  BicycleIcon,
  CardsIcon,
  CoffeeIcon,
  DiceFiveIcon,
  FlagBannerIcon,
  FootballIcon,
  ForkKnifeIcon,
  GameControllerIcon,
  LightningIcon,
  MapTrifoldIcon,
  MusicNotesIcon,
  SoccerBallIcon,
  TargetIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react/ssr";
import type { Icon } from "@phosphor-icons/react";
import { groupIconKey, type GroupIconKey } from "@/lib/group-icons";
import { identityColor } from "@/lib/market-view";
import { cn } from "@/lib/util";
import { TILE, tileStyle, type TileSize } from "./market/Monogram";

/** The curated set (lib/group-icons.ts) as Phosphor components. SSR entry: no context, works on both sides. */
export const GROUP_ICON_COMPONENTS: Record<GroupIconKey, Icon> = {
  UsersThree: UsersThreeIcon,
  Basketball: BasketballIcon,
  SoccerBall: SoccerBallIcon,
  Football: FootballIcon,
  GameController: GameControllerIcon,
  DiceFive: DiceFiveIcon,
  Cards: CardsIcon,
  Target: TargetIcon,
  FlagBanner: FlagBannerIcon,
  ForkKnife: ForkKnifeIcon,
  Barbell: BarbellIcon,
  Bicycle: BicycleIcon,
  MusicNotes: MusicNotesIcon,
  MapTrifold: MapTrifoldIcon,
  Lightning: LightningIcon,
  Coffee: CoffeeIcon,
};

const GLYPH: Record<TileSize, number> = { 20: 12, 24: 14, 32: 18, 40: 20, 64: 32, 96: 44 };

/**
 * Group mark (D8, §4.16): the group's Phosphor icon on its tonal identity tile. Same tile, sizes and
 * radii as the player Monogram so a group and a person read as siblings; the glyph (not letters) is
 * what tells them apart. Decorative: the group name is always printed next to it.
 */
export function GroupMark({ id, iconKey, size = 40, className }: { id: string; iconKey: string | null | undefined; size?: TileSize; className?: string }) {
  const c = identityColor(id);
  const Glyph = GROUP_ICON_COMPONENTS[groupIconKey(iconKey)];
  return (
    <span aria-hidden className={cn("inline-grid shrink-0 select-none place-items-center", TILE[size], className)} style={tileStyle(c)}>
      <Glyph size={GLYPH[size]} weight={size <= 24 ? "bold" : "regular"} style={{ color: `color-mix(in srgb, ${c} 45%, var(--color-ink))` }} />
    </span>
  );
}
