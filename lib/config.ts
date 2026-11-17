/**
 * Single source of truth for branding. Rename the app by changing `name` here.
 */
export const APP_NAME = "Famlay";

export const APP = {
  name: APP_NAME,
  tagline: "Know the line. Run it with the fam.",
  description: "Bets with your friends, every line in one place, and Fam to talk it through.",
  // The cookie keeps its first name so renaming the app never signs anyone out.
  sessionCookie: "callit_session",
  disclaimer: `${APP_NAME} is not a gambling service. No real money is held, moved or processed: stakes are IOUs between friends, tracked for fun.`,
} as const;
