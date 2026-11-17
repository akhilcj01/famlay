/**
 * Product analytics (PostHog), shared by the browser and the server.
 *
 * Rules, enforced here so no caller can get them wrong:
 *  - Off unless NEXT_PUBLIC_POSTHOG_KEY is set. Local dev and tests send nothing.
 *  - A person is their opaque account id. Never an email, username, date of birth or IP-derived trait.
 *  - Events carry only the properties allow-listed below: counts, enums and booleans. Never bet text,
 *    side names, stake amounts or labels, share tokens or invite codes.
 *  - URLs are reduced to their route shape and lose their query string (share tokens live there).
 */
export const ANALYTICS_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";
export const ANALYTICS_HOST = process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com";
export const analyticsEnabled = () => ANALYTICS_KEY.startsWith("phc_");

/** Every event the app sends, with the only properties each may carry. */
export const EVENTS = {
  signed_up: ["via"], // via: direct | group_invite | bet_invite
  signed_in: [],
  group_created: ["via"], // via: groups_page | invite_page | cold_start
  group_joined: ["via"], // via: signup | button
  invite_opened: ["surface"], // surface: page | group | bet
  invite_shared: ["method", "surface"], // method: share | copy | sms | qr
  voice_started: ["method"], // method: browser | recording | typed
  voice_parsed: ["behavior", "chance_source", "sides", "lines", "words", "had_followup", "ms"],
  bet_created: ["source", "stake_type", "markets", "has_group", "settle_mode", "chance_source", "parlay"],
  bet_shared: ["method"],
  pick_locked: ["stake_type", "first_pick"],
  parlay_built: ["legs", "stake_type", "reused"], // counts and enums only, never a leg's text
  line_update_posted: ["source", "markets_moved"], // source: ai | math; never the update's text
  bet_settled: ["mode", "pickers"],
  settle_disputed: [],
  iou_marked_paid: ["stake_type"],
} as const;

export type AnalyticsEvent = keyof typeof EVENTS;
export type AnalyticsProps = Record<string, string | number | boolean | null | undefined>;

/** Keep only allow-listed, primitive, short values. */
export function cleanProps(event: AnalyticsEvent, props: AnalyticsProps = {}): Record<string, string | number | boolean> {
  const allowed = EVENTS[event] as readonly string[];
  const out: Record<string, string | number | boolean> = { app: "callit" };
  for (const k of allowed) {
    const v = props[k];
    if (v == null) continue;
    if (typeof v === "string") out[k] = v.slice(0, 40);
    else if (typeof v === "number" ? Number.isFinite(v) : typeof v === "boolean") out[k] = v;
  }
  return out;
}

const SHAPES: [RegExp, string][] = [
  [/^\/b\/[^/]+/, "/b/:slug"],
  [/^\/u\/[^/]+/, "/u/:user"],
  [/^\/join\/[^/]+/, "/join/:code"],
  [/^\/groups\/[^/]+/, "/groups/:id"],
  [/^\/rivals\/[^/]+/, "/rivals/:id"],
  [/^\/r\/[^/]+/, "/r/:token"],
  [/^\/wrapped\/(u|g)\/[^/]+/, "/wrapped/$1/:id"],
  [/^\/inbox\/open\/[^/]+/, "/inbox/open/:id"],
];

/** "/b/abc123?s=token" -> "/b/:slug". Names, slugs, codes and tokens never leave the browser. */
export function routeShape(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] || "/";
  for (const [re, shape] of SHAPES) if (re.test(path)) return path.replace(re, shape);
  return path;
}

/** Same for a full URL: origin plus route shape, no query, no hash. */
export function safeUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${routeShape(u.pathname)}`;
  } catch {
    return "";
  }
}
