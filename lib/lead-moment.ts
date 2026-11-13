/**
 * Serializable props for the one-time lead moment (components/lead/LeadMoment.tsx), built on the
 * server from a LeadChangeEvent. Pure. No amounts: the moment shows records and a streak only.
 */
import { isCelebration, leadMomentCopy, type LeadChangeEvent } from "./lead-change";
import { identityColor, monogram } from "./market-view";
import { rivalryPath } from "./rivalry-share";
import { streakLabel } from "./stats";

export type MomentSide = { id: string; name: string; initial: string; color: string };
export type LeadMomentData = {
  id: string;
  kind: "took_lead" | "tied" | "streak_milestone";
  kicker: string;
  headline: string;
  subline: string;
  me: MomentSide;
  them: MomentSide;
  before: { w: number; l: number };
  after: { w: number; l: number };
  pushes: number;
  streak: { text: string; label: string } | null;
  settledAt: string;
  share: { url: string; title: string; text: string; imageUrl: string };
};

const KICKER = { took_lead: "New leader", tied: "All square", streak_milestone: "Win streak" } as const;

const side = (id: string, name: string): MomentSide => ({ id, name, initial: monogram(name, 1), color: identityColor(id) });

export function leadMomentData(e: LeadChangeEvent, viewer: { id: string; username: string }, base: string): LeadMomentData | null {
  if (!isCelebration(e.kind)) return null;
  const kind = e.kind as LeadMomentData["kind"];
  const copy = leadMomentCopy(e);
  const path = rivalryPath(viewer.username, e.friendName);
  const s = e.streak && e.streak.kind === "W" && e.streak.count >= 2 ? { text: `W-${e.streak.count}`, label: streakLabel(e.streak) } : null;
  const shareTitle = `${viewer.username} vs ${e.friendName} on Callit`;
  return {
    id: e.id,
    kind,
    kicker: KICKER[kind],
    headline: copy.headline,
    subline: copy.subline,
    me: side(viewer.id, viewer.username),
    them: side(e.friendId, e.friendName),
    before: { w: e.recordBefore.w, l: e.recordBefore.l },
    after: { w: e.recordAfter.w, l: e.recordAfter.l },
    pushes: e.recordAfter.t,
    streak: s,
    settledAt: e.settledAt.toISOString(),
    share: {
      url: `${base}${path}`,
      title: shareTitle,
      text: `${viewer.username} ${e.recordAfter.w}–${e.recordAfter.l} ${e.friendName}. Run it back on Callit.`,
      imageUrl: `${path}/card?size=square&v=${e.recordAfter.w}-${e.recordAfter.l}-${e.recordAfter.t}`,
    },
  };
}
