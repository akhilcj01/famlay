/**
 * Approximate FC 26-style team ratings (attack / midfield / defense / overall).
 * Hand-seeded estimates for the fallback model. Not official EA data. When an
 * OPENAI_API_KEY is set the research step can override these with live numbers.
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
  // More nations people pick in a friendly (rough estimates, same caveat as above).
  t("colombia", "Colombia", "COL", "nation", "International", 81, 80, 78),
  t("uruguay", "Uruguay", "URU", "nation", "International", 82, 82, 80),
  t("ivory-coast", "Ivory Coast", "CIV", "nation", "International", 79, 78, 76),
  t("senegal", "Senegal", "SEN", "nation", "International", 79, 78, 79),
  t("nigeria", "Nigeria", "NGA", "nation", "International", 80, 76, 75),
  t("ghana", "Ghana", "GHA", "nation", "International", 77, 76, 74),
  t("egypt", "Egypt", "EGY", "nation", "International", 79, 74, 74),
  t("cameroon", "Cameroon", "CMR", "nation", "International", 76, 75, 74),
  t("algeria", "Algeria", "ALG", "nation", "International", 78, 77, 75),
  t("denmark", "Denmark", "DNK", "nation", "International", 79, 80, 79),
  t("switzerland", "Switzerland", "SUI", "nation", "International", 77, 79, 79),
  t("norway", "Norway", "NOR", "nation", "International", 84, 79, 75),
  t("sweden", "Sweden", "SWE", "nation", "International", 81, 76, 76),
  t("poland", "Poland", "POL", "nation", "International", 79, 76, 75),
  t("austria", "Austria", "AUT", "nation", "International", 77, 79, 77),
  t("turkey", "Turkey", "TUR", "nation", "International", 79, 79, 76),
  t("serbia", "Serbia", "SRB", "nation", "International", 79, 77, 75),
  t("scotland", "Scotland", "SCO", "nation", "International", 74, 77, 76),
  t("wales", "Wales", "WLS", "nation", "International", 74, 74, 74),
  t("ireland", "Republic of Ireland", "IRL", "nation", "International", 72, 72, 73),
  t("ukraine", "Ukraine", "UKR", "nation", "International", 77, 77, 76),
  t("czechia", "Czechia", "CZE", "nation", "International", 77, 76, 75),
  t("hungary", "Hungary", "HUN", "nation", "International", 75, 77, 74),
  t("greece", "Greece", "GRE", "nation", "International", 75, 75, 76),
  t("south-korea", "South Korea", "KOR", "nation", "International", 79, 76, 76),
  t("australia", "Australia", "AUS", "nation", "International", 73, 73, 73),
  t("canada", "Canada", "CDA", "nation", "International", 78, 74, 75),
  t("ecuador", "Ecuador", "ECU", "nation", "International", 76, 78, 78),
  t("chile", "Chile", "CHI", "nation", "International", 75, 75, 74),
  t("peru", "Peru", "PRU", "nation", "International", 73, 73, 73),
  t("paraguay", "Paraguay", "PRY", "nation", "International", 75, 74, 75),
  t("venezuela", "Venezuela", "VEN", "nation", "International", 74, 73, 72),
  t("saudi-arabia", "Saudi Arabia", "KSA", "nation", "International", 72, 72, 71),
  t("qatar", "Qatar", "QAT", "nation", "International", 71, 70, 69),
  t("india", "India", "IND", "nation", "International", 62, 62, 62),
  // More clubs.
  t("west-ham", "West Ham United", "WHU", "club", "Premier League", 79, 78, 77),
  t("brighton", "Brighton", "BHA", "club", "Premier League", 79, 78, 77),
  t("everton", "Everton", "EFC", "club", "Premier League", 77, 76, 77),
  t("crystal-palace", "Crystal Palace", "CRY", "club", "Premier League", 78, 77, 78),
  t("nottingham-forest", "Nottingham Forest", "NFO", "club", "Premier League", 78, 78, 78),
  t("fulham", "Fulham", "FUL", "club", "Premier League", 77, 77, 76),
  t("leeds", "Leeds United", "LDS", "club", "Premier League", 75, 75, 74),
  t("sevilla", "Sevilla", "SEV", "club", "LaLiga", 76, 76, 76),
  t("real-sociedad", "Real Sociedad", "RSO", "club", "LaLiga", 78, 79, 78),
  t("athletic-club", "Athletic Club", "ATH", "club", "LaLiga", 80, 79, 79),
  t("villarreal", "Villarreal", "VIL", "club", "LaLiga", 79, 79, 77),
  t("real-betis", "Real Betis", "RBB", "club", "LaLiga", 78, 79, 77),
  t("lazio", "Lazio", "LAZ", "club", "Serie A", 79, 78, 78),
  t("fiorentina", "Fiorentina", "FIO", "club", "Serie A", 78, 77, 77),
  t("monaco", "AS Monaco", "ASM", "club", "Ligue 1", 79, 78, 77),
  t("lyon", "Olympique Lyonnais", "OL", "club", "Ligue 1", 78, 77, 76),
  t("psv", "PSV", "PSV", "club", "Eredivisie", 78, 78, 76),
  t("feyenoord", "Feyenoord", "FEY", "club", "Eredivisie", 77, 77, 76),
  t("celtic", "Celtic", "CEL", "club", "Scottish Premiership", 76, 75, 74),
  t("fenerbahce", "Fenerbahce", "FNB", "club", "Super Lig", 79, 78, 76),
  t("al-ittihad", "Al Ittihad", "ITT", "club", "Saudi Pro League", 80, 78, 75),
  t("lafc", "LAFC", "LAFC", "club", "MLS", 77, 73, 72),
  t("boca-juniors", "Boca Juniors", "BOC", "club", "Liga Profesional", 75, 74, 74),
  t("river-plate", "River Plate", "RIV", "club", "Liga Profesional", 76, 75, 74),
  t("flamengo", "Flamengo", "FLA", "club", "Brasileirao", 78, 77, 76),
];

/** How people say a team out loud, mapped to its id. */
const ALIASES: Record<string, string> = {
  "cote d'ivoire": "ivory-coast", "cote divoire": "ivory-coast", holland: "netherlands", "the netherlands": "netherlands", america: "usa", "the us": "usa", "the usa": "usa", "united states": "usa", us: "usa", korea: "south-korea", turkiye: "turkey",
  "czech republic": "czechia", ireland: "ireland", saudi: "saudi-arabia", madrid: "real-madrid", real: "real-madrid", barca: "barcelona", city: "man-city", "man city": "man-city", united: "man-united", "man united": "man-united",
  "man utd": "man-united", spurs: "tottenham", bayern: "bayern", "bayern munich": "bayern", paris: "psg", atletico: "atletico", "atletico madrid": "atletico", milan: "ac-milan", juve: "juventus", bvb: "dortmund", miami: "inter-miami",
  "inter milan": "inter", "west ham": "west-ham", palace: "crystal-palace", forest: "nottingham-forest", leeds: "leeds", villa: "aston-villa", newcastle: "newcastle", betis: "real-betis", sociedad: "real-sociedad", athletic: "athletic-club",
  "athletic bilbao": "athletic-club", monaco: "monaco", lyon: "lyon", boca: "boca-juniors", river: "river-plate", galaxy: "la-galaxy", hilal: "al-hilal", nassr: "al-nassr", leverkusen: "leverkusen", sporting: "sporting", benfica: "benfica",
};

/** A team by the exact name, id, short code or spoken alias a person used. Unlike findTeam there is no loose substring match. */
export function teamByName(said: string | undefined | null): TeamRating | undefined {
  if (!said) return undefined;
  const q = said.trim().toLowerCase().replace(/[\u2019]/g, "'").replace(/^the\s+/, "").replace(/\s+/g, " ");
  if (!q) return undefined;
  const id = ALIASES[q];
  return TEAMS.find((x) => x.id === q || x.name.toLowerCase() === q || x.id.replace(/-/g, " ") === q) ?? (id ? TEAMS.find((x) => x.id === id) : undefined) ?? (q.length >= 3 ? TEAMS.find((x) => x.short.toLowerCase() === q) : undefined);
}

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
