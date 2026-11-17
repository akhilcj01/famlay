/**
 * Deciding a bet's lines from a real game's final score. Pure. Only lines the score settles beyond
 * argument are decided: who won (or a draw), the game total against its number, and a spread between
 * the two sides. If the bet has any other open line (a prop someone added, a second "winner" line),
 * nothing is decided at all and the bet is left for people to settle, so a bet is never half settled.
 */
export type ScoreMarket = { id: string; kind: string; label: string; line: number | null; parlay: boolean; outcomes: { key: string; label: string }[] };

const isDraw = (label: string) => /^(draw|tie)$/i.test(label.trim());
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** The handicap written at the end of a spread side: "Spurs −6.5" is -6.5, "Warriors +6.5" is 6.5. */
const handicap = (label: string): number | null => {
  const m = /([+\-−])\s?(\d{1,3}(?:\.\d)?)\s*$/.exec(label.trim());
  return m ? (m[1] === "+" ? 1 : -1) * Number(m[2]) : null;
};

/**
 * marketId -> winning outcome key or "PUSH", or null when the score cannot settle every open line.
 * `bySide` is the final score with the bet's first side first.
 */
export function resultsFromScore(markets: ScoreMarket[], bySide: [number, number]): Record<string, string> | null {
  const [a, b] = bySide;
  if (![a, b].every((n) => Number.isFinite(n) && n >= 0)) return null;
  const open = markets.filter((m) => !m.parlay);
  // The game's winner line: the first line with no number whose sides are the two teams (and maybe a draw).
  const main = open.find((m) => m.line == null && (m.kind === "moneyline" || m.kind === "winner") && [2, 3].includes(m.outcomes.length) && m.outcomes.filter((o) => !isDraw(o.label)).length === 2);
  if (!main) return null;
  const sides = main.outcomes.filter((o) => !isDraw(o.label));
  const draw = main.outcomes.find((o) => isDraw(o.label));
  const out: Record<string, string> = {};
  for (const m of open) {
    if (m === main) {
      out[m.id] = a > b ? sides[0].key : b > a ? sides[1].key : draw ? draw.key : "PUSH";
    } else if (m.kind === "total" && m.line != null && /^total\b/i.test(m.label) && m.outcomes.length === 2) {
      const over = m.outcomes.find((o) => /^over\b/i.test(o.label));
      const under = m.outcomes.find((o) => /^under\b/i.test(o.label));
      if (!over || !under) return null;
      out[m.id] = a + b > m.line ? over.key : a + b < m.line ? under.key : "PUSH";
    } else if (m.kind === "moneyline" && m.line != null && m.outcomes.length === 2) {
      // A spread: each side is one of the two teams with its handicap, and the handicaps mirror each other.
      const first = m.outcomes.find((o) => norm(o.label).startsWith(`${norm(sides[0].label)} `));
      const other = m.outcomes.find((o) => o !== first && norm(o.label).startsWith(`${norm(sides[1].label)} `));
      const h = first ? handicap(first.label) : null;
      const h2 = other ? handicap(other.label) : null;
      if (!first || !other || h == null || h2 == null || Math.abs(h + h2) > 1e-9) return null;
      const margin = a - b + h;
      out[m.id] = margin > 0 ? first.key : margin < 0 ? other.key : "PUSH";
    } else {
      return null;
    }
  }
  return out;
}
