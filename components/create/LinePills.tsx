import type { VoiceLine } from "./types";

/** "O/U 21.5", "−2.5", "to 11": the number a line hangs on, or null. */
export function lineValueText(l: VoiceLine): string | null {
  if (l.line == null) return null;
  if (l.market_type === "over_under" || l.market_type === "prop") return `O/U ${l.line}`;
  if (l.market_type === "spread") return l.line > 0 ? `+${l.line}` : `−${Math.abs(l.line)}`;
  if (l.market_type === "first_to") return `to ${l.line}`;
  return String(l.line);
}
