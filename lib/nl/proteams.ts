/**
 * Real-world pro teams (NBA, NFL, MLB, NHL) as "City Nickname", so a spread typed against a city
 * ("boston -3.5") resolves to the side the rest of the bet calls by nickname ("Celtics"). Pure data.
 */
export type ProTeam = { league: "nba" | "nfl" | "mlb" | "nhl"; city: string; nickname: string; aliases?: string[] };

const T = (league: ProTeam["league"], list: string): ProTeam[] =>
  list.split(";").map((e) => {
    const [city, nickname, aliases] = e.split("|").map((s) => s.trim());
    return { league, city, nickname, ...(aliases ? { aliases: aliases.split(",").map((a) => a.trim()) } : {}) };
  });

export const PRO_TEAM_LIST: ProTeam[] = [
  ...T(
    "nba",
    "Atlanta|Hawks;Boston|Celtics|cs;Brooklyn|Nets;Charlotte|Hornets;Chicago|Bulls;Cleveland|Cavaliers|cavs;Dallas|Mavericks|mavs;Denver|Nuggets;Detroit|Pistons;Golden State|Warriors|dubs,gsw;Houston|Rockets;Indiana|Pacers;LA|Clippers|clips;Los Angeles|Lakers;Memphis|Grizzlies|grizz;Miami|Heat;Milwaukee|Bucks;Minnesota|Timberwolves|wolves;New Orleans|Pelicans|pels;New York|Knicks;Oklahoma City|Thunder|okc;Orlando|Magic;Philadelphia|76ers|sixers;Phoenix|Suns;Portland|Trail Blazers|blazers;Sacramento|Kings;San Antonio|Spurs;Toronto|Raptors;Utah|Jazz;Washington|Wizards",
  ),
  ...T(
    "nfl",
    "Arizona|Cardinals;Atlanta|Falcons;Baltimore|Ravens;Buffalo|Bills;Carolina|Panthers;Chicago|Bears;Cincinnati|Bengals;Cleveland|Browns;Dallas|Cowboys;Denver|Broncos;Detroit|Lions;Green Bay|Packers;Houston|Texans;Indianapolis|Colts;Jacksonville|Jaguars|jags;Kansas City|Chiefs|kc;Las Vegas|Raiders;Los Angeles|Chargers|bolts;Los Angeles|Rams;Miami|Dolphins|fins;Minnesota|Vikings|vikes;New England|Patriots|pats;New Orleans|Saints;New York|Giants;New York|Jets;Philadelphia|Eagles|philly;Pittsburgh|Steelers;San Francisco|49ers|niners,sf;Seattle|Seahawks;Tampa Bay|Buccaneers|bucs;Tennessee|Titans;Washington|Commanders",
  ),
  ...T(
    "mlb",
    "New York|Yankees;Los Angeles|Dodgers;Boston|Red Sox;New York|Mets;Chicago|Cubs;Houston|Astros;Atlanta|Braves;Philadelphia|Phillies;San Diego|Padres;Toronto|Blue Jays",
  ),
  ...T("nhl", "Toronto|Maple Leafs|leafs;Edmonton|Oilers;Boston|Bruins;Florida|Panthers;New York|Rangers;Vegas|Golden Knights"),
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
const has = (hay: string, needle: string) => new RegExp(`(^| )${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`).test(hay);

/** Teams a word or phrase could mean ("boston" -> Celtics, Patriots, Red Sox, Bruins). */
export function teamsMatching(word: string): ProTeam[] {
  const w = norm(word);
  if (!w) return [];
  return PRO_TEAM_LIST.filter((t) => norm(t.nickname) === w || norm(t.city) === w || norm(`${t.city} ${t.nickname}`) === w || (t.aliases ?? []).includes(w));
}

/** Pro teams named in the text by nickname (or nickname alias), in order of appearance. */
export function proTeamsIn(text: string): ProTeam[] {
  const t = norm(text);
  const hits: { team: ProTeam; at: number }[] = [];
  for (const team of PRO_TEAM_LIST) {
    for (const n of [team.nickname, ...(team.aliases ?? [])]) {
      const nn = norm(n);
      if (nn.length < 3 || !has(t, nn)) continue;
      hits.push({ team, at: t.indexOf(nn) });
      break;
    }
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.team);
}

/** Resolve a spread subject ("boston", "philly", "Celtics") to a team, preferring `context` teams/leagues. */
export function resolveTeam(word: string, context: ProTeam[] = []): ProTeam | null {
  const c = teamsMatching(word);
  if (!c.length) return null;
  return c.find((t) => context.includes(t)) ?? c.find((t) => context.some((x) => x.league === t.league)) ?? c[0];
}
