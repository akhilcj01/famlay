"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { syncGameAction } from "@/app/actions";

/**
 * A bet that follows a real game: while its page is open and on screen, ask the server every half
 * minute whether the score moved. The server does the reading and the re-pricing (and looks at most
 * once every few seconds per bet, however many people have the page open); this only refreshes the
 * page when something changed. Renders nothing. Stops at the final whistle.
 */
export function GameSync({ betId }: { betId: string }) {
  const router = useRouter();
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (stop) return;
      // During a game: every ten seconds, which is as fresh as the free score and price feeds get.
      let wait = 10_000;
      if (document.visibilityState === "visible") {
        try {
          const r = await syncGameAction(betId);
          if (stop) return;
          if (r.changed) router.refresh();
          if (r.state === "post" || r.state === "none") return;
          if (r.state === "pre") wait = 60_000;
        } catch {
          wait = 60_000;
        }
      }
      timer = setTimeout(tick, wait);
    };
    void tick();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [betId, router]);
  return null;
}
