export function randomCode(len = 6): string {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  let s = "";
  // Invite codes are guessed against, so they come from the secure generator.
  const bytes = crypto.getRandomValues(new Uint8Array(len * 2));
  for (let i = 0; i < len; i++) s += chars[((bytes[i * 2] << 8) | bytes[i * 2 + 1]) % chars.length];
  return s;
}

export function timeAgo(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const s = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d`;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function safeJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

export const cn = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");
