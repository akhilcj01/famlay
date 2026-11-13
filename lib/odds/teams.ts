/**
 * Approximate FC 26-style team ratings (attack / midfield / defense / overall).
 * Hand-seeded estimates for the fallback model — not official EA data. When an
 * ANTHROPIC_API_KEY is set the research step can override these with live numbers.
 */
export type TeamRating = {
  id: string;
  name: string;
  short: string;
  kind: "club" | "nation";
  league: string;
  att: number;
  mid: number;
  def: number;
  ovr: number;
};

const t = (
  id: string,
  name: string,
  short: string,
  kind: TeamRating["kind"],
  league: string,
  att: number,
  mid: number,
  def: number,
): TeamRating => ({ id, name, short, kind, league, att, mid, def, ovr: Math.round((att + mid + def) / 3) });

export const TEAMS: TeamRating[] = [
  // Clubs
  t("real-madrid", "Real Madrid", "RMA", "club", "LaLiga", 89, 85, 83),
  t("man-city", "Manchester City", "MCI", "club", "Premier League", 86, 87, 84),
  t("liverpool", "Liverpool", "LIV", "club", "Premier League", 87, 85, 85),
  t("arsenal", "Arsenal", "ARS", "club", "Premier League", 85, 85, 86),
  t("bayern", "FC Bayern München", "FCB", "club", "Bundesliga", 88, 85, 82),
  t("psg", "Paris Saint-Germain", "PSG", "club", "Ligue 1", 86, 86, 83),
  t("barcelona", "FC Barcelona", "BAR", "club", "LaLiga", 88, 85, 81),
  t("inter", "Inter", "INT", "club", "Serie A", 84, 85, 85),
  t("atletico", "Atlético de Madrid", "ATM", "club", "LaLiga", 84, 82, 83),
  t("chelsea", "Chelsea", "CHE", "club", "Premier League", 83, 82, 81),
  t("man-united", "Manchester United", "MUN", "club", "Premier League", 81, 80, 79),
  t("tottenham", "Tottenham Hotspur", "TOT", "club", "Premier League", 82, 80, 79),
  t("newcastle", "Newcastle United", "NEW", "club", "Premier League", 82, 81, 81),
  t("aston-villa", "Aston Villa", "AVL", "club", "Premier League", 81, 80, 80),
  t("juventus", "Juventus", "JUV", "club", "Serie A", 81, 81, 83),
  t("ac-milan", "AC Milan", "MIL", "club", "Serie A", 82, 81, 80),
  t("napoli", "Napoli", "NAP", "club", "Serie A", 82, 82, 82),
  t("dortmund", "Borussia Dortmund", "BVB", "club", "Bundesliga", 82, 80, 79),
  t("leverkusen", "Bayer 04 Leverkusen", "B04", "club", "Bundesliga", 81, 81, 80),
  t("leipzig", "RB Leipzig", "RBL", "club", "Bundesliga", 80, 79, 79),
  t("atalanta", "Atalanta", "ATA", "club", "Serie A", 80, 80, 79),
  t("roma", "Roma", "ROM", "club", "Serie A", 79, 79, 79),
  t("benfica", "SL Benfica", "SLB", "club", "Liga Portugal", 79, 78, 78),
  t("porto", "FC Porto", "POR", "club", "Liga Portugal", 78, 77, 78),
  t("sporting", "Sporting CP", "SCP", "club", "Liga Portugal", 79, 77, 77),
  t("marseille", "Olympique de Marseille", "OM", "club", "Ligue 1", 78, 77, 77),
  t("ajax", "Ajax", "AJA", "club", "Eredivisie", 77, 76, 75),
  t("galatasaray", "Galatasaray", "GAL", "club", "Süper Lig", 80, 77, 76),
  t("al-hilal", "Al Hilal", "HIL", "club", "Saudi Pro League", 80, 79, 77),
  t("al-nassr", "Al Nassr", "NAS", "club", "Saudi Pro League", 81, 77, 74),
  t("inter-miami", "Inter Miami CF", "MIA", "club", "MLS", 79, 74, 70),
  t("la-galaxy", "LA Galaxy", "LAG", "club", "MLS", 74, 72, 70),
  // National teams
  t("france", "France", "FRA", "nation", "International", 88, 86, 85),
  t("england", "England", "ENG", "nation", "International", 87, 86, 84),
  t("spain", "Spain", "ESP", "nation", "International", 86, 88, 85),
  t("argentina", "Argentina", "ARG", "nation", "International", 87, 85, 84),
  t("brazil", "Brazil", "BRA", "nation", "International", 87, 84, 83),
  t("portugal", "Portugal", "POR", "nation", "International", 87, 85, 83),
  t("germany", "Germany", "GER", "nation", "International", 85, 86, 83),
  t("netherlands", "Netherlands", "NED", "nation", "International", 84, 84, 85),
  t("italy", "Italy", "ITA", "nation", "International", 82, 83, 84),
  t("belgium", "Belgium", "BEL", "nation", "International", 83, 81, 79),
  t("croatia", "Croatia", "CRO", "nation", "International", 80, 83, 79),
  t("morocco", "Morocco", "MAR", "nation", "International", 79, 79, 81),
  t("usa", "United States", "USA", "nation", "International", 78, 77, 76),
  t("mexico", "Mexico", "MEX", "nation", "International", 77, 76, 75),
  t("japan", "Japan", "JPN", "nation", "International", 78, 78, 77),
];

export function findTeam(idOrName: string | undefined | null): TeamRating | undefined {
  if (!idOrName) return undefined;
  const q = idOrName.trim().toLowerCase();
  return (
    TEAMS.find((x) => x.id === q) ??
    TEAMS.find((x) => x.name.toLowerCase() === q || x.short.toLowerCase() === q) ??
    TEAMS.find((x) => x.name.toLowerCase().includes(q) || q.includes(x.name.toLowerCase()))
  );
}

/** Fallback rating for a team that isn't in the table. */
export function genericTeam(name: string): TeamRating {
  return { id: "custom", name, short: name.slice(0, 3).toUpperCase(), kind: "club", league: "Custom", att: 78, mid: 78, def: 78, ovr: 78 };
}
