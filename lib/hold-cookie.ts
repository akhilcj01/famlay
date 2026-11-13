import "server-only";
import { cookies } from "next/headers";
import { isProd } from "./env";
import { hashNonce, newHoldNonce } from "./invite";

/**
 * The browser half of an invite hold: a random httpOnly nonce. Only its sha256 is stored on the
 * PendingPick, so a hold can only be redeemed from the browser that made it.
 */
const HOLD_COOKIE = "callit_hold";
const MAX_AGE_S = 30 * 86400;

/** sha256 of this browser's hold nonce, or null if it has none. */
export async function readHoldNonceHash(): Promise<string | null> {
  const v = (await cookies()).get(HOLD_COOKIE)?.value;
  return v && /^[A-Za-z0-9_-]{20,100}$/.test(v) ? hashNonce(v) : null;
}

/** Same, minting the cookie first if needed (server actions only: cookies are writable there). */
export async function ensureHoldNonceHash(): Promise<string> {
  const existing = await readHoldNonceHash();
  if (existing) return existing;
  const nonce = newHoldNonce();
  (await cookies()).set(HOLD_COOKIE, nonce, { httpOnly: true, secure: isProd(), sameSite: "lax", path: "/", maxAge: MAX_AGE_S });
  return hashNonce(nonce);
}
