import "server-only";
import { cookies } from "next/headers";
import { prisma } from "./db";
import { APP } from "./config";

export async function getCurrentUser() {
  const jar = await cookies();
  const id = jar.get(APP.cookieName)?.value;
  if (!id) return null;
  return prisma.user.findUnique({ where: { id } });
}

export async function setCurrentUser(id: string) {
  const jar = await cookies();
  jar.set(APP.cookieName, id, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

export async function clearCurrentUser() {
  const jar = await cookies();
  jar.delete(APP.cookieName);
}
