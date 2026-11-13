/**
 * Speech-to-text clean-up for the rules parser. Pure string in, string out: no names, no network,
 * no server imports (it is bundled client-side with lib/voice/fallback.ts).
 *
 *   normalizeSpeech(text) -> the same bet, written the way the extractor reads best
 *
 * What it rewrites (and nothing else: typed, punctuated text comes back unchanged):
 *   ALL CAPS            lowercased, so common words stop looking like names
 *   filler              "um", "you know", "okay so", "hey callit", "I bet", trailing "who wins"
 *   family              "my brother", "my dad" -> "brother", "dad" (a name slot takes one word)
 *   1v1 / 2v2           "one on one", "1 V 1", "one v one", "two on two"
 *   versus              "versus", "verses", "v.", "takes on", "up against" -> "vs"
 *   numbers             "eight of ten", "8 times out of 10", "eight and two against", "to eleven",
 *                       "2 and a half", "two point five", "five points"
 *   totals              "o u 2.5", "over under is 2.5" -> "o/u 2.5", "over under 2.5"
 *   both teams score    "both teams will score" -> "both teams to score"
 *   bare "to 11"        "me vs ben to 11" -> "me vs ben game to 11"
 */

const SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

const UNIT_W = "one|two|three|four|five|six|seven|eight|nine";
const SMALL_W = `thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|eleven|twelve|zero|ten|${UNIT_W}`;
const TENS_W = "twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety";
/** A spoken whole number, zero to ninety-nine. */
const NWORD = `(?:(?:${TENS_W})(?:[- ](?:${UNIT_W}))?|${SMALL_W})`;
/** Digits or a spoken number. */
const NPH = String.raw`(?:\d+(?:\.\d+)?|${NWORD})`;

/** "eight" -> 8, "twenty one" -> 21, "7" -> 7, anything else -> null. */
export function spokenNumber(s: string): number | null {
  const l = s.toLowerCase().trim();
  if (/^\d+(?:\.\d+)?$/.test(l)) return Number(l);
  if (l in SMALL) return SMALL[l];
  if (l in TENS) return TENS[l];
  const parts = l.split(/[- ]/);
  if (parts.length === 2 && parts[0] in TENS && parts[1] in SMALL && SMALL[parts[1]] >= 1 && SMALL[parts[1]] <= 9) return TENS[parts[0]] + SMALL[parts[1]];
  return null;
}
const dig = (s: string) => {
  const v = spokenNumber(s);
  return v == null ? s : String(v);
};
const isWord = (s: string) => !/^\d/.test(s);

const LEAD_FILLER = /^(?:(?:um+|uh+|erm?|hmm+|ok(?:ay)?|so|well|alright|all right|hey|hi|yo|like|you know|i mean|listen|please|callit)\b[\s,.!]*)+/i;
const TRAIL_FILLER =
  /(?:[\s,.!?]*\b(?:who wins|who will win|who would win|who is going to win|who's going to win|who is gonna win|who's gonna win|whos gonna win|who you got|who do you got|ok(?:ay)?|please|thanks|thank you|um+|uh+|you know|or whatever|i guess|i think))+[\s,.!?]*$/i;
/** "I bet AJ can't eat 10 wings" is a claim the parser reads as a yes/no: left alone. */
const CLAIM_LIKE = /^(?:i\s+)?bet(?:\s+that)?\s+\S+\s+(?:can't|cant|cannot|can|will|won't|wont|doesn't|doesnt|does|isn't|isnt|is|never|finally)\s/i;
const LEAD_BET = /^(?:i(?:'ll| will| wanna| want to)?\s+)?bet(?:ting)?(?:\s+(?:you|ya|that))*\s+(?!\d)/i;
/** A word before "to 11" that already makes it a target (or makes it something else). */
const TO_SKIP = /^(?:first|game|games|race|play|playing|plays|1v1|2v2|3v3|one|hoops|basketball|pong|up|from|down|close|next|back|go|going|goes|want|wants|have|has|need|needs|got|used|able|how)$/i;

export function normalizeSpeech(raw: string): string {
  if (!raw) return raw;
  let t = raw;

  // ---- ALL CAPS (three or more words, no lowercase letter anywhere) ----
  const words = t.split(/\s+/).filter((w) => /\p{L}/u.test(w));
  if (words.length >= 3 && /\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t)) t = t.toLowerCase();

  // ---- filler ----
  t = t.replace(/^(?:hey|ok|okay|yo|hi)[\s,]+call it[\s,.!]+/i, "");
  t = t.replace(LEAD_FILLER, "");
  if (!CLAIM_LIKE.test(t)) t = t.replace(LEAD_BET, "");
  t = t.replace(LEAD_FILLER, "");
  t = t.replace(/(^|\s)(?:um+|uh+|uhm+|erm|hmm+)(?=[\s,.!?]|$),?/gi, "$1");
  t = t.replace(/(^|\s)(?:you know|i mean|basically|literally|honestly)(?=[\s,.!?]|$),?/gi, "$1");
  // "is like 8 and 2", "like 5 points": the filler "like", never the verb ("I like over 220.5").
  t = t.replace(/\b(is|was|are|he's|she's|i'm|it's|and|so|won|beat|by|to|of|bet|got|get|gets)\s+like\s+/gi, "$1 ");
  t = t.replace(TRAIL_FILLER, "");

  // "my brother vs my dad": the person, without the "my"
  t = t.replace(/\bmy (brother|sister|dad|mom|mum|father|mother|wife|husband|roommate|girlfriend|boyfriend|cousin|uncle|aunt|grandpa|grandma|boss|coworker|neighbor|son|daughter)\b/gi, "$1");

  // ---- 1v1 / 2v2 ----
  t = t.replace(/\b(?:1|one)(?:\s*-?\s*(?:on|v\.?|vs\.?|versus)\s*-?\s*)(?:1|one)\b/gi, "1v1");
  t = t.replace(/\b(?:2|two)(?:\s*-?\s*(?:on|v\.?|vs\.?|versus)\s*-?\s*)(?:2|two)\b/gi, "2v2");

  // ---- versus ----
  t = t.replace(/(^|\s)(?:versus|verses|vs\.|v\.)(?=\s|$)/gi, "$1vs");
  t = t.replace(/\b(?:(?:is|are|am)\s+)?(?:taking on|takes on|take on|going up against|goes up against|go up against|up against|squaring off against|facing off against|faces off against)\b/gi, "vs");

  // ---- numbers ----
  // "2 and a half", "two point five"
  t = t.replace(new RegExp(String.raw`\b(${NPH})\s+and\s+(?:a|one)\s+half\b`, "gi"), (m, a: string) => {
    const v = spokenNumber(a);
    return v == null || !Number.isInteger(v) ? m : `${v}.5`;
  });
  t = t.replace(new RegExp(String.raw`\b(${NPH})\s+point\s+(\d|${UNIT_W}|zero)\b(?!\s*(?:\d|of\b))`, "gi"), (m, a: string, b: string) => {
    const v = spokenNumber(a);
    const d = spokenNumber(b);
    return v == null || d == null || !Number.isInteger(v) ? m : `${v}.${d}`;
  });
  // records: "eight of ten", "eight out of the last ten", "8 times out of 10"
  t = t.replace(
    new RegExp(String.raw`\b(${NPH})(\s+times)?\s+(of|out of|outta)\s+((?:the|our|their|my|his|her)\s+)?((?:last|past)\s+)?(${NPH})\b`, "gi"),
    (m, a: string, times: string | undefined, of: string, det: string | undefined, last: string | undefined, b: string) => {
      if (!times && !isWord(a) && !isWord(b)) return m;
      const x = spokenNumber(a);
      const y = spokenNumber(b);
      if (x == null || y == null) return m;
      return `${x} ${of} ${det ?? ""}${last ?? ""}${y}`;
    },
  );
  // "eight and two against"
  t = t.replace(new RegExp(String.raw`\b(${NPH})(\s*-\s*|\s+and\s+)(${NPH})(\s+(?:against|vs|on|over)\b)`, "gi"), (m, a: string, sep: string, b: string, tail: string) => {
    if (!isWord(a) && !isWord(b)) return m;
    const x = spokenNumber(a);
    const y = spokenNumber(b);
    return x == null || y == null ? m : `${x}${sep}${y}${tail}`;
  });
  // "to eleven"
  t = t.replace(new RegExp(String.raw`\bto\s+(${NWORD})\b(?!\s+(?:of|on|v|vs|or|and a)\b)`, "gi"), (m, a: string) => {
    const v = spokenNumber(a);
    return v == null || v < 2 ? m : `to ${v}`;
  });
  // totals: "over under two", "over under is 2.5", "o u 2.5"
  t = t.replace(/\bover (?:and|or) under\b/gi, "over under");
  t = t.replace(new RegExp(String.raw`\b(over under|over|under|o u|ou|o\/u|total|line)(\s+(?:of|at|is|on))?\s+(${NWORD})\b`, "gi"), (m, k: string, mid: string | undefined, a: string) => `${k}${mid ?? ""} ${dig(a)}`);
  t = t.replace(/\b(over under|o u|ou|o\/u)\s+(?:is|is set at|set at|set to)\s+(?=\d)/gi, "$1 ");
  t = t.replace(/\bo u\b(?=\s+(?:of\s+|at\s+)?\d)/gi, "o/u");
  // a spoken number before a unit: "five points", "two goals"
  t = t.replace(new RegExp(String.raw`\b(${NWORD})(?=\s+(?:points?|pts|goals?|buckets?|baskets?|strokes?|cents?|dollars?|bucks|holes?|minutes?|mins?)\b)`, "gi"), (m, a: string) => dig(a));

  // ---- both teams to score ----
  t = t.replace(/\bboth (?:teams|sides|squads)(?: (?:will|gonna|going to|to))? scor(?:e|es|ing)\b/gi, (m) => (/^both teams (?:to )?score$/i.test(m) ? m : "both teams to score"));

  // ---- a bare target: "me vs ben to 11" ----
  t = t.replace(/(\S+)\s+to\s+(\d{1,3})(?=\s*(?:$|[,.;!?]|(?:points?|pts|for|loser|losers|win|tonight|today|tomorrow|and|but|now|who)\b))/gi, (m, prev: string, num: string) => {
    const p = prev.replace(/[^\p{L}\p{N}']/gu, "");
    const v = Number(num);
    if (!p || /^\d/.test(p) || TO_SKIP.test(p) || v < 2 || v > 100) return m;
    return `${prev} game to ${num}`;
  });

  if (t === raw) return raw;
  return t
    .replace(/\s+([,.;!?])/g, "$1")
    .replace(/^[\s,.;:!?]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
