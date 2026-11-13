import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { prisma } from "@/lib/db";
import { leadMomentsFor } from "@/lib/rivalry-load";
import { appUrl } from "@/lib/url";
import { LeadMomentGate } from "./LeadMoment";

/**
 * Home's lead moment (DIRECTION §4.15): the newest fresh (7 days) celebration across friends that
 * this user hasn't seen on any device (server flag); the gate opens it and marks it seen.
 * Streams on its own and renders nothing on failure: Home never waits on or breaks for it.
 */
async function Load({ user }: { user: { id: string; username: string } }) {
  try {
    const data = await leadMomentsFor(prisma, user, { base: await appUrl(), limit: 1 });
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
