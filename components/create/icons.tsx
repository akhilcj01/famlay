import { BasketballIcon, BroomIcon, CardsIcon, ForkKnifeIcon, GameControllerIcon, GolfIcon, type Icon, LightbulbIcon, PencilSimpleLineIcon, SwordIcon } from "@phosphor-icons/react";
import type { CreatePill, CreatePillId } from "./types";

/** One Phosphor glyph per top-level pill. */
export const PILL_ICONS: Record<CreatePillId, Icon> = {
  "pickup-basketball": BasketballIcon,
  "hoops-1v1": SwordIcon,
  "fifa-fc": GameControllerIcon,
  golf: GolfIcon,
  poker: CardsIcon,
  chores: BroomIcon,
  eating: ForkKnifeIcon,
  trivia: LightbulbIcon,
  custom: PencilSimpleLineIcon,
};

/** The 9 pills from team/research/bet-types.json `pills`, in order. */
export const CREATE_PILLS: CreatePill[] = [
  { id: "pickup-basketball", label: "Pickup basketball" },
  { id: "hoops-1v1", label: "1v1 hoops" },
  { id: "fifa-fc", label: "FIFA / FC" },
  { id: "golf", label: "Golf" },
  { id: "poker", label: "Poker" },
  { id: "chores", label: "Chores" },
  { id: "eating", label: "Eating" },
  { id: "trivia", label: "Trivia" },
  { id: "custom", label: "Custom" },
];

/** Map a parser `activity` string to a pill, for the category tag on the card. */
export function pillForActivity(activity?: string | null): CreatePill | undefined {
  const a = (activity ?? "").toLowerCase();
  if (!a) return undefined;
  const id: CreatePillId =
    /1v1|one.on.one/.test(a) ? "hoops-1v1" : /basket|hoops|pickup/.test(a) ? "pickup-basketball" : /fifa|fc|soccer/.test(a) ? "fifa-fc" : /golf/.test(a) ? "golf" : /poker/.test(a) ? "poker" : /chore/.test(a) ? "chores" : /eat|food/.test(a) ? "eating" : /trivia/.test(a) ? "trivia" : "custom";
  return CREATE_PILLS.find((p) => p.id === id);
}
