"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Live updates over Server-Sent Events (/api/live). When the topic's version changes we
 * re-render the server components. Falls back to polling if SSE isn't available or keeps failing.
 */
export function Live({ topic, fallbackMs = 6000 }: { topic: string; fallbackMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    let es: EventSource | null = null;
    let poll: ReturnType<typeof setInterval> | null = null;
    let last: string | null = null;
    let errors = 0;
    const startPolling = () => {
      if (poll) return;
      poll = setInterval(() => {
        if (document.visibilityState === "visible") router.refresh();
      }, fallbackMs);
    };
    if (typeof EventSource === "undefined") startPolling();
    else {
      es = new EventSource(`/api/live?topic=${encodeURIComponent(topic)}`);
      const onVersion = (e: MessageEvent<string>) => {
        errors = 0;
        if (last !== null && e.data !== last) router.refresh();
        last = e.data;
      };
      es.addEventListener("hello", onVersion as EventListener);
      es.addEventListener("change", onVersion as EventListener);
      es.onerror = () => {
        // Streams end every ~55s by design and reconnect; only give up after repeated failures.
        if (++errors >= 4) {
          es?.close();
          startPolling();
        }
      };
    }
    return () => {
      es?.close();
      if (poll) clearInterval(poll);
    };
  }, [topic, fallbackMs, router]);
  return null;
}
