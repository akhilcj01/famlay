/**
 * Group marks (D8, DIRECTION §4.16): a Phosphor icon from one curated set of 16, on a tonal tile
 * from the group's id. Plain data so the server action, the picker, the seed and tests share it.
 * Keys are Phosphor component names; components/GroupMark.tsx maps them to components.
 */
export const GROUP_ICONS = [
  { key: "UsersThree", label: "Friends" },
  { key: "Basketball", label: "Basketball" },
  { key: "SoccerBall", label: "Soccer" },
  { key: "Football", label: "Football" },
  { key: "GameController", label: "Video games" },
  { key: "DiceFive", label: "Board games" },
  { key: "Cards", label: "Cards" },
  { key: "Target", label: "Target" },
  { key: "FlagBanner", label: "Flag" },
  { key: "ForkKnife", label: "Food" },
  { key: "Barbell", label: "Gym" },
  { key: "Bicycle", label: "Cycling" },
  { key: "MusicNotes", label: "Music" },
  { key: "MapTrifold", label: "Travel" },
  { key: "Lightning", label: "Lightning" },
  { key: "Coffee", label: "Coffee" },
] as const;

export type GroupIconKey = (typeof GROUP_ICONS)[number]["key"];

export const DEFAULT_GROUP_ICON: GroupIconKey = "UsersThree";

export const GROUP_ICON_KEYS = GROUP_ICONS.map((i) => i.key) as [GroupIconKey, ...GroupIconKey[]];

export function isGroupIconKey(k: unknown): k is GroupIconKey {
  return typeof k === "string" && (GROUP_ICON_KEYS as readonly string[]).includes(k);
}

/** Any stored value -> a key we can render (unknown or missing -> UsersThree). */
export function groupIconKey(k: string | null | undefined): GroupIconKey {
  return isGroupIconKey(k) ? k : DEFAULT_GROUP_ICON;
}

export function groupIconLabel(k: string | null | undefined): string {
  const key = groupIconKey(k);
  return GROUP_ICONS.find((i) => i.key === key)!.label;
}
