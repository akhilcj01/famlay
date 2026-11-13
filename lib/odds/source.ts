import { MARKET_ODDS_SOURCES, type MarketOddsSource } from "./types";

/**
 * Subtle provenance label for a market's odds (bet page, composer):
 * "Live reference", "AI odds", "Math model", "Set by TJ".
 */
export function oddsSourceLabel(source: string | null | undefined, setBy?: string | null): string {
  const s = (MARKET_ODDS_SOURCES as readonly string[]).includes(source ?? "") ? (source as MarketOddsSource) : "math";
  switch (s) {
    case "live":
      return "Live reference";
    case "ai":
      return "AI odds";
    case "user":
      return setBy ? `Set by ${setBy}` : "Set by a friend";
    default:
      return "Math model";
  }
}

/**
 * Effective source for a stored market. Lines proposed before oddsSource existed default to
 * "math" in the DB but were set by their proposer.
 */
export function storedOddsSource(m: { oddsSource: string; proposerId: string | null; setBy?: { username: string } | null; proposer?: { username: string } | null }) {
  if (m.oddsSource === "math" && m.proposerId) return { source: "user" as const, setBy: m.proposer?.username ?? null };
  return { source: m.oddsSource, setBy: m.setBy?.username ?? (m.oddsSource === "user" ? (m.proposer?.username ?? null) : null) };
}
