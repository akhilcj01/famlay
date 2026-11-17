"use client";

import { usePathname } from "next/navigation";
import posthog from "posthog-js";
import { useEffect } from "react";
import { ANALYTICS_HOST, ANALYTICS_KEY, analyticsEnabled, cleanProps, routeShape, safeUrl, type AnalyticsEvent, type AnalyticsProps } from "@/lib/analytics-shared";

let started = false;

function start() {
  if (started || !analyticsEnabled() || typeof window === "undefined") return;
  started = true;
  posthog.init(ANALYTICS_KEY, {
    api_host: ANALYTICS_HOST,
    defaults: "2025-05-24",
    person_profiles: "identified_only",
    persistence: "localStorage", // no tracking cookies
    respect_dnt: true,
    capture_pageview: false, // sent by hand below, with the route shape instead of the real URL
    capture_pageleave: true,
    // Taps are recorded as "a button on this route was tapped", never with the words on it.
    mask_all_text: true,
    mask_all_element_attributes: true,
    session_recording: { maskAllInputs: true, maskTextSelector: "*" },
    before_send: (event) => {
      if (!event) return event;
      const p = event.properties ?? {};
      for (const k of ["$current_url", "$referrer", "$prev_pageview_url", "$initial_current_url", "$initial_referrer"]) if (typeof p[k] === "string") p[k] = safeUrl(p[k]) || undefined;
      for (const k of ["$pathname", "$prev_pageview_pathname", "$initial_pathname"]) if (typeof p[k] === "string") p[k] = routeShape(p[k]);
      if (event.$set) for (const k of Object.keys(event.$set)) if (/url|referrer|pathname/i.test(k)) delete event.$set[k];
      if (event.$set_once) for (const k of Object.keys(event.$set_once)) if (/url|referrer|pathname/i.test(k)) delete event.$set_once[k];
      p.app = "callit";
      return event;
    },
  });
}

/** Client-side event with the same allow-list as the server. Safe to call when analytics is off. */
export function trackClient(event: AnalyticsEvent, props?: AnalyticsProps) {
  if (!analyticsEnabled()) return;
  try {
    start();
    posthog.capture(event, cleanProps(event, props));
  } catch {
    // analytics never breaks the app
  }
}

/** Mounted once in the root layout: starts PostHog, ties events to the opaque account id, sends page views. */
export function Analytics({ userId }: { userId: string | null }) {
  const pathname = usePathname();
  useEffect(() => {
    if (!analyticsEnabled()) return;
    start();
    if (userId) posthog.identify(userId);
    else if (posthog._isIdentified?.()) posthog.reset();
  }, [userId]);
  useEffect(() => {
    if (!analyticsEnabled()) return;
    start();
    posthog.capture("$pageview", { $current_url: `${window.location.origin}${routeShape(pathname)}`, route: routeShape(pathname) });
  }, [pathname]);
  return null;
}
