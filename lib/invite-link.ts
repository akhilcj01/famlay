// Pure helpers for the invite surfaces (/invite, the group invite row, the QR). No Next or Prisma
// imports: unit-tested in tests/invite-link.test.ts and safe in client components.
import { APP } from "./config";

/** What the native share sheet and the prefilled text say. No names, no amounts: the link does the rest. */
export const INVITE_TEXT = `Join my group on ${APP.name}`;

/** Group names cap at 40 characters (lib/validation.ts groupSchema). */
export function inviteGroupName(username: string): string {
  return `${username.slice(0, 30)}'s friends`;
}

/** The part of a URL worth printing under a QR: the path, no origin, no query, no hash. */
export function shortPath(url: string): string {
  const path = url.replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "").replace(/[?#].*$/, "");
  return path || "/";
}

export function isAppleMessages(userAgent: string): boolean {
  return /iPhone|iPad|iPod|Macintosh/i.test(userAgent);
}

/**
 * An `sms:` link that opens the messages app with the body filled in and no recipient. iOS (and
 * Messages on a Mac) wants `sms:&body=`, Android and everything else the RFC 5724 `sms:?body=`.
 * The body is percent-encoded, so spaces are %20 (a "+" would show up as a literal plus).
 */
export function smsHref(body: string, userAgent = ""): string {
  return `sms:${isAppleMessages(userAgent) ? "&" : "?"}body=${encodeURIComponent(body)}`;
}

/** Body for the prefilled text: one line, the link last so the messages app unfurls it. */
export function inviteMessage(url: string, text: string = INVITE_TEXT): string {
  return `${text} ${url}`;
}
