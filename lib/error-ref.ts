/**
 * The only detail an error page may show: Next's digest (a hash that matches the server log), and
 * only when it looks like one. Never the message or stack. Client-safe (no server imports).
 */
export function safeDigest(error: unknown): string | null {
  const d = error && typeof error === "object" && "digest" in error ? (error as { digest?: unknown }).digest : null;
  return typeof d === "string" && /^[\w-]{1,64}$/.test(d) ? d : null;
}
