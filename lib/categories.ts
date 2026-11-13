/** Bet categories: used for personalization, Wrapped, badges, and the create flow's example chips. */
export const CATEGORIES = {
  sports: { label: "Sports", icon: "🏀" },
  video_games: { label: "Video games", icon: "🎮" },
  board_games: { label: "Board games", icon: "🎲" },
  eating: { label: "Eating", icon: "🌯" },
  chores: { label: "Chores", icon: "🧽" },
  fitness: { label: "Fitness", icon: "💪" },
  dares: { label: "Dares", icon: "😈" },
  other: { label: "Anything", icon: "✨" },
} as const;

export type Category = keyof typeof CATEGORIES;
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[];

export function isCategory(s: string): s is Category {
  return s in CATEGORIES;
}

export function categoryLabel(c: string): string {
  return isCategory(c) ? `${CATEGORIES[c].icon} ${CATEGORIES[c].label}` : `✨ ${c}`;
}

export function categoryForTemplate(template: string, hint = ""): Category {
  switch (template) {
    case "VIDEO_GAME":
      return "video_games";
    case "SHOOTING":
      return "sports";
    default:
      return detectCategory(hint);
  }
}

const KEYWORDS: [Category, RegExp][] = [
  ["video_games", /\b(fifa|fc ?2\d|fc26|madden|nba ?2k|2k\d*|mario ?kart|smash|fortnite|cod|call of duty|valorant|halo|rocket league|apex|overwatch|league of legends|minecraft|xbox|ps5|playstation|switch|video ?game|gaming|tetris)\b/i],
  ["board_games", /\b(catan|monopoly|chess|checkers|scrabble|uno|poker|blackjack|board ?game|game night|ticket to ride|risk|codenames|settlers|cards?|mahjong|backgammon|wingspan|dominion|clue|jenga)\b/i],
  ["eating", /\b(eat|eats|eating|burrito|hot ?dogs?|pizza|wings?|taco|burger|ramen|pho|spicy|pepper|chips?|donuts?|pancakes?|meal|food|drink|chug|finish (the|a|his|her))\b/i],
  ["chores", /\b(dishes|laundry|vacuum|clean|cleans|cleaning|trash|chores?|mow|groceries|cook dinner|bathroom|fold)\b/i],
  ["fitness", /\b(push ?ups?|pull ?ups?|sit ?ups?|plank|run|runs|running|marathon|5k|10k|mile|bench|squat|deadlift|gym|steps|swim|bike|cycling|workout|burpees?|lift)\b/i],
  ["sports", /\b(threes?|three pointers?|free throws?|hoops|basketball|shots?|layups?|soccer|football|nfl|nba|mlb|nhl|premier league|world cup|golf|tennis|pickleball|ping ?pong|bowling|darts|pool|baseball|hockey|volleyball|touchdowns?|goals?|lakers|warriors|celtics|yankees|dodgers|chiefs|eagles)\b/i],
  ["dares", /\b(dare|dares|ice bath|cold plunge|shave|text (his|her|their) ex|sing|karaoke|wear|tattoo|prank|jump in)\b/i],
];

export function detectCategory(text: string): Category {
  for (const [cat, re] of KEYWORDS) if (re.test(text)) return cat;
  return "other";
}
