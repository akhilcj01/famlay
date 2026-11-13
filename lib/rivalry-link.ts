/**
 * Revocable rivalry share links (DIRECTION §4.15 item 3, B5b). A link is created only when someone
 * taps Share; the token is 128 random bits (base64url), so the public page can't be guessed from two
 * usernames. Either player can revoke every live link between them; a revoked token 404s on the page
 * and on its cards. Share again mints a fresh token.
 */
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "@prisma/client";
import { BetError } from "./bets";

export const RIVALRY_TOKEN_RE = /^[A-Za-z0-9_-]{22}$/;
export const newRivalryToken = () => randomBytes(16).toString("base64url");
export const rivalryLinkPath = (token: string) => `/r/${token}`;
/** Card URL; `v` only busts caches when the record changes. */
export const rivalryCardPath = (token: string, size: "og" | "square" | "story", v: { wins: number; losses: number; pushes: number }) =>
  `${rivalryLinkPath(token)}/card?size=${size}&v=${v.wins}-${v.losses}-${v.pushes}`;

const pair = (a: string, b: string) => ({
  OR: [
    { ownerId: a, friendId: b },
    { ownerId: b, friendId: a },
  ],
});

/** The sharer's live link to `friendId`, if any. */
export const activeRivalryLink = (db: PrismaClient, ownerId: string, friendId: string) =>
  db.rivalryShare.findFirst({ where: { ownerId, friendId, revokedAt: null }, orderBy: { createdAt: "desc" }, select: { token: true, createdAt: true } });

/** How many live links exist between two people, in either direction (the rivalry page's Revoke row). */
export const liveRivalryLinks = (db: PrismaClient, a: string, b: string) => db.rivalryShare.count({ where: { ...pair(a, b), revokedAt: null } });

/** Reuse the sharer's live link or mint one. Only someone with at least one game against the friend can share. */
export async function ensureRivalryLink(db: PrismaClient, ownerId: string, friendId: string): Promise<string> {
  if (ownerId === friendId) throw new BetError("Pick a friend to share with");
  const friend = await db.user.findUnique({ where: { id: friendId }, select: { id: true } });
  if (!friend) throw new BetError("That player doesn't exist");
  const live = await activeRivalryLink(db, ownerId, friendId);
  if (live) return live.token;
  const shared = await db.pick.count({ where: { userId: ownerId, market: { picks: { some: { userId: friendId } } } } });
  if (!shared) throw new BetError("Play a bet against them first");
  const token = newRivalryToken();
  await db.rivalryShare.create({ data: { token, ownerId, friendId } });
  return token;
}

/** Either player revokes every live link between the two of them. Returns how many were revoked. */
export async function revokeRivalryLinks(db: PrismaClient, userId: string, friendId: string, now = new Date()): Promise<number> {
  if (userId === friendId) return 0;
  const r = await db.rivalryShare.updateMany({ where: { ...pair(userId, friendId), revokedAt: null }, data: { revokedAt: now, revokedById: userId } });
  return r.count;
}

/** Live share for a token, or null (unknown, malformed or revoked). */
export async function rivalryShareByToken(db: PrismaClient, token: string) {
  if (!RIVALRY_TOKEN_RE.test(token)) return null;
  const s = await db.rivalryShare.findUnique({
    where: { token },
    select: { token: true, revokedAt: true, owner: { select: { id: true, username: true } }, friend: { select: { id: true, username: true } } },
  });
  return s && !s.revokedAt ? s : null;
}
