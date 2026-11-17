import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import { ACTIVATION_NOTICE_TYPES } from "./notify";

/**
 * Per-type push toggles (settings). Default ON: a type is off only when a NotificationPref row
 * says push=false. Toggling a type off stops its pushes; the inbox row is still written and the
 * sender marks it IN_APP with reason `type_off`.
 */
export const TOGGLE_TYPES = ACTIVATION_NOTICE_TYPES;
export type ToggleType = (typeof TOGGLE_TYPES)[number];

export const TOGGLE_COPY: Record<ToggleType, { label: string; description: string }> = {
  invited_to_bet: { label: "Invited to a bet", description: "A friend opens a bet and wants you on a side." },
  friend_joined: { label: "Friend joined", description: "Someone you invited joins Famlay." },
  other_side_taken: { label: "Other side taken", description: "A friend locks the opposite side of your bet." },
};

export const pushPrefSchema = z.object({
  type: z.enum(TOGGLE_TYPES),
  // Checkbox/switch values from a form ("on"/"off") or a plain boolean.
  push: z.union([z.boolean(), z.enum(["on", "off", "true", "false"]).transform((v) => v === "on" || v === "true")]),
});

export async function pushPrefs(db: PrismaClient, userId: string): Promise<Record<ToggleType, boolean>> {
  const rows = await db.notificationPref.findMany({ where: { userId }, select: { type: true, push: true } });
  const out = Object.fromEntries(TOGGLE_TYPES.map((t) => [t, true])) as Record<ToggleType, boolean>;
  for (const r of rows) if ((TOGGLE_TYPES as readonly string[]).includes(r.type)) out[r.type as ToggleType] = r.push;
  return out;
}

export async function setPushPref(db: PrismaClient, userId: string, input: z.input<typeof pushPrefSchema>) {
  const { type, push } = pushPrefSchema.parse(input);
  await db.notificationPref.upsert({ where: { userId_type: { userId, type } }, create: { userId, type, push }, update: { push } });
  return { type, push };
}

/** Types this user turned off (for the sender). */
export async function pushOffTypes(db: PrismaClient, userId: string): Promise<Set<string>> {
  const rows = await db.notificationPref.findMany({ where: { userId, push: false }, select: { type: true } });
  return new Set(rows.map((r) => r.type));
}
