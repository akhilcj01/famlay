/**
 * Single source of truth for branding. Rename the app by changing `name` here.
 */
export const APP_NAME = "Callit";

export const APP = {
  name: APP_NAME,
  tagline: "Call it. Lock it. Collect.",
  description: "Make any bet with your friends. AI sets the line, the ledger keeps score.",
  cookieName: `${APP_NAME.toLowerCase()}_uid`,
} as const;
