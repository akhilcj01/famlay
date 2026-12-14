"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Live updates: while the page is on screen, ask /api/live for the topic's version every few
 * seconds and re-render the server components when it moves. Nothing is asked while the tab is
 * hidden, and a tab coming back asks at once. Each ask is one quick read, so an open tab costs
 * almost nothing on the server.
 */
export function Live({ topic, everyMs = 8000 }: { topic: string; everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    let last: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let failures = 0;
    const schedule = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = stopped || document.visibilityState !== "visible" ? null : setTimeout(ask, ms);
    };
    async function ask() {
      timer = null;
      if (stopped || document.visibilityState !== "visible") return;
      try {
        const r = await fetch(`/api/live?topic=${encodeURIComponent(topic)}`, { cache: "no-store" });
        if (r.status === 404) return; // gone, or not allowed: stop asking
        if (!r.ok) throw new Error(String(r.status));
        const { v } = (await r.json()) as { v: string };
        if (last !== null && v !== last) router.refresh();
        last = v;
        failures = 0;
      } catch {
        failures++;
      }
      // Back off after failures (a limit, a blip), up to two minutes.
      schedule(Math.min(120_000, everyMs * 2 ** Math.min(failures, 4)));
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") schedule(0);
      else if (timer) clearTimeout(timer), (timer = null);
    };
    document.addEventListener("visibilitychange", onVisible);
    schedule(0);
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [topic, everyMs, router]);
  return null;
}
