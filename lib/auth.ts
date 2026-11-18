import { booksAccess } from "./age";
import { bookKeys } from "@/lib/books/odds";
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { APP } from "./config";
import { prisma } from "./db";
import { isProd } from "./env";

/**
 * Email + password auth with server-side sessions.
 * - Passwords: bcrypt (cost 12).
 * - Session cookie: 256-bit random token, httpOnly, SameSite=Lax, Secure in production.
 *   Only its sha256 is stored, so a DB leak doesn't leak live sessions.
 */
// Long enough that a phone stays signed in: signing out, or a new password, is what ends it.
const SESSION_DAYS = 180;
/** Set on a device that has signed in, so the welcome page opens on Sign in next time. Holds nothing about who. */
export const KNOWN_DEVICE_COOKIE = "famlay_known";
const BCRYPT_COST = 12;

export const hashPassword = (pw: string) => bcrypt.hash(pw, BCRYPT_COST);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);
/** Burn similar time when the user doesn't exist, so sign-in can't be used to enumerate emails. */
let dummyHash: Promise<string> | null = null;
export async function burnPasswordCheck(pw: string) {
  dummyHash ??= bcrypt.hash("not-a-real-password", BCRYPT_COST);
  await bcrypt.compare(pw, await dummyHash).catch(() => false);
  return false;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

export const publicUserSelect = { id: true, username: true, email: true, isDemo: true, createdAt: true } as const;
export type SessionUser = { id: string; username: string; email: string | null; isDemo: boolean; createdAt: Date };

/**
 * The state a user has saved (Settings), or null. Read by name where it is needed rather than
 * carried on the session user, so it never rides along to a page or a client component by accident.
 */
/** The books a user says they have, or null for all of them (also when signed out). */
export async function booksOf(userId: string | null | undefined): Promise<Set<string> | null> {
  if (!userId) return null;
  return bookKeys((await prisma.user.findUnique({ where: { id: userId }, select: { books: true } }))?.books);
}

export async function regionOf(userId: string | null | undefined): Promise<string | null> {
  if (!userId) return null;
  return (await prisma.user.findUnique({ where: { id: userId }, select: { region: true } }))?.region ?? null;
}

/** Whether a user may see sportsbook content (21+): see lib/age.ts booksAccess. Signed out is "no". */
export async function booksAccessOf(userId: string | null | undefined): Promise<"yes" | "confirm" | "no"> {
  if (!userId) return "no";
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { dateOfBirth: true, booksAgeAt: true } });
  return u ? booksAccess(u, new Date()) : "no";
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400_000);
  const ua = (await headers()).get("user-agent")?.slice(0, 200) ?? null;
  await prisma.session.create({ data: { tokenHash: sha256(token), userId, expiresAt, userAgent: ua } });
  const jar = await cookies();
  jar.set(APP.sessionCookie, token, { httpOnly: true, secure: isProd(), sameSite: "lax", path: "/", expires: expiresAt });
  jar.set(KNOWN_DEVICE_COOKIE, "1", { httpOnly: true, secure: isProd(), sameSite: "lax", path: "/", maxAge: 400 * 86400 });
}

/** Current user for this request (memoized per request). */
export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(APP.sessionCookie)?.value;
  if (!token || token.length > 100) return null;
  const s = await prisma.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { select: publicUserSelect } } });
  if (!s || s.expiresAt < new Date()) return null;
  return s.user;
});

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(APP.sessionCookie)?.value;
  if (token) await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  jar.delete(APP.sessionCookie);
}
