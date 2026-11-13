"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Polls the server component tree for a live feel. */
export function LiveRefresh({ interval = 5000 }: { interval?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, interval);
    return () => clearInterval(id);
  }, [router, interval]);
  return null;
}
