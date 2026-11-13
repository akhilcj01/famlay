/**
 * Single source of truth for branding. Rename the app by changing `name` here.
 */
export const APP_NAME = "Callit";

export const APP = {
  name: APP_NAME,
  tagline: "Call it. Lock it. Collect.",
  description: "Make any bet with your friends. AI sets the line, the ledger keeps score.",
  sessionCookie: `${APP_NAME.toLowerCase()}_session`,
  disclaimer: `${APP_NAME} is not a gambling service. No real money is held, moved or processed: stakes are IOUs between friends, tracked for fun.`,
} as const;
