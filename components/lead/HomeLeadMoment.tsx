import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { prisma } from "@/lib/db";
import { isCelebration, isFresh } from "@/lib/lead-change";
import { leadMomentData, type LeadMomentData } from "@/lib/lead-moment";
import { leadEventsFor } from "@/lib/rivalry-load";
import { appUrl } from "@/lib/url";
import { LeadMomentGate } from "./LeadMoment";

/**
 * Home's lead moment (DIRECTION §4.15): the newest fresh (7 days) celebration across friends;
 * the client gate opens the first one this device hasn't seen, so at most one per visit.
 * Streams on its own and renders nothing on failure: Home never waits on or breaks for it.
 */
async function Load({ user }: { user: { id: string; username: string } }) {
  try {
    const now = new Date();
    const [events, base] = await Promise.all([leadEventsFor(prisma, user.id, { now }), appUrl()]);
    const data = events
      .filter((e) => isCelebration(e.kind) && isFresh(e, now))
      .sort((a, b) => b.settledAt.getTime() - a.settledAt.getTime())
      .slice(0, 5)
      .map((e) => leadMomentData(e, user, base))
      .filter((d): d is LeadMomentData => !!d);
    return data.length ? <LeadMomentGate events={data} /> : null;
  } catch (e) {
    unstable_rethrow(e);
    return null;
  }
}

export function HomeLeadMoment({ user }: { user: { id: string; username: string } }) {
  return (
    <Suspense fallback={null}>
      <Load user={user} />
    </Suspense>
  );
}
