"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { sweepGamesAction } from "@/app/actions";

/**
 * While someone signed in has the app open, ask the server now and then to bring bets on real games
 * up to date, so lines move and finished games settle without anyone being on that bet's page. The
 * server runs one sweep at a time for the whole app; this only knocks. Renders nothing.
 */
const EVERY = 75_000;

export function GameSweep() {
  const router = useRouter();
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      if (stop || document.visibilityState !== "visible") return;
      const changed = await sweepGamesAction().catch(() => 0);
      if (!stop && changed > 0) router.refresh();
    };
    const first = setTimeout(tick, 8_000);
    const id = setInterval(tick, EVERY);
    return () => {
      stop = true;
      clearTimeout(first);
      clearInterval(id);
    };
  }, [router]);
  return null;
}
