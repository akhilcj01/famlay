"use client";

import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

/** /b/{slug} loading: a share-token visit (?s=) gets the invite landing skeleton, everyone else the D2 one. */
export function BetLoadingSwitch({ bet, invite }: { bet: ReactNode; invite: ReactNode }) {
  return useSearchParams().get("s") ? invite : bet;
}
