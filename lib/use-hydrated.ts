"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * False during SSR and the hydration render, true afterwards. Use it to skip Framer Motion
 * entrance states (`initial={hydrated ? {...} : false}`) so server HTML paints visible content
 * before JS loads; elements mounted later still animate in.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
