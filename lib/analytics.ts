import "server-only";
import { PostHog } from "posthog-node";
import { ANALYTICS_HOST, ANALYTICS_KEY, analyticsEnabled, cleanProps, type AnalyticsEvent, type AnalyticsProps } from "./analytics-shared";

let client: PostHog | null = null;
function posthog(): PostHog {
  // flushAt 1 / flushInterval 0: a serverless function may freeze right after it responds.
  client ??= new PostHog(ANALYTICS_KEY, { host: ANALYTICS_HOST, flushAt: 1, flushInterval: 0 });
  return client;
}

/**
 * Record one product event for a signed-in user. Never throws and never blocks the action for long:
 * analytics must not be able to break a bet. `userId` is the opaque account id; see
 * lib/analytics-shared.ts for what may be sent.
 */
export async function track(event: AnalyticsEvent, userId: string | null | undefined, props?: AnalyticsProps): Promise<void> {
  if (!analyticsEnabled() || !userId) return;
  try {
    const ph = posthog();
    ph.capture({ distinctId: userId, event, properties: { ...cleanProps(event, props), $process_person_profile: true } });
    await Promise.race([ph.flush(), new Promise((r) => setTimeout(r, 1500))]);
  } catch (e) {
    console.warn("[analytics] dropped", event, e instanceof Error ? e.message : "");
  }
}
