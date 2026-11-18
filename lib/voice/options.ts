/**
 * A list of things to pick between, as someone types or says it on a phone: "egg rolls, mozz
 * sticks, wings", "egg rolls + mozz sticks + wings", "egg rolls - mozz sticks - wings", "egg rolls.
 * mozz sticks. wings", "1. egg rolls 2. mozz sticks", one a line, or "egg rolls or mozz sticks or
 * wings". Pure. Null when the words are not a list of two to eight short things (a sentence about
 * people, a record, one item).
 */
const LEAD = /^\s*(?:(?:the\s+)?(?:options?|choices?|sides?|items?|picks?)\s+(?:are|is|would be)\b|(?:it(?:'s| is)\s+)?(?:between|either|out of|from)\b|options?\s*:|choices?\s*:)\s*:?\s*/i;
// Marks that only ever separate: comma, semicolon, slash, bar, plus, a new line, a bullet, a dash
// with space around it, a full stop after a word, and "1." or "2)" list numbers.
const STRONG = /\s*(?:[,;/|+\n•·]|\s[-–\u2014]\s|\u2014|(?<=[\p{L})])[.!?](?=\s+\S)|(?:^|\s)\d{1,2}[.)]\s)\s*/u;
const SENTENCE = /\b(?:won|wins?|beat|beats|lost|loses?|is|was|are|were|will|has|have|had|hurt|injured|sick|record|he|she|they|his|her|their|i'm|im|i am|because|since|but)\b|\d+\s*(?:of|out of|-)\s*\d+/i;

const PAIRED = /\b(?:mac(?:aroni)? (?:and|&) cheese|fish (?:and|&) chips|chips (?:and|&) (?:salsa|guac|guacamole|dip|queso)|rice (?:and|&) beans|biscuits (?:and|&) gravy|chicken (?:and|&) waffles|surf (?:and|&) turf|peanut butter (?:and|&) jelly|pb ?(?:and|&) ?j|ham (?:and|&) cheese|bread (?:and|&) butter|cookies (?:and|&) cream|gin (?:and|&) tonic|rum (?:and|&) coke|salt (?:and|&) (?:pepper|vinegar)|steak (?:and|&) eggs|bacon (?:and|&) eggs|rock (?:and|&) roll|pork (?:and|&) beans|sweet (?:and|&) sour)\b/i;

const tidy = (s: string) =>
  s
    .replace(/^[\s"'“”‘’([{*_-]+|[\s"'“”‘’)\]}.!?*_:-]+$/g, "")
    .replace(/^(?:and|or|vs\.?|versus|then|also|maybe)\s+/i, "")
    .replace(/^(?:the|a|an|some)\s+(?=\S)/i, "")
    .replace(/\s+/g, " ")
    .trim();

export function optionList(said: string): string[] | null {
  const text = said.replace(LEAD, "").trim();
  if (!text || text.length > 400) return null;
  let parts = text.split(STRONG);
  if (parts.filter((p) => tidy(p)).length >= 2) {
    // "a, b and c" / "a, b or c": the last piece carries the final pair.
    parts = parts.flatMap((p, i, all) => (i === all.length - 1 || all.length === 2 ? p.split(/\s+(?:or|vs\.?|versus)\s+/i) : [p]));
    const last = parts[parts.length - 1];
    const tail = /^(.{2,40}?)\s+(?:and|&)\s+(.{2,40})$/i.exec(last);
    // "a, b and c": the last piece is two things, unless it is one dish said with an "and".
    if (tail && !PAIRED.test(last)) parts.splice(parts.length - 1, 1, tail[1], tail[2]);
  } else {
    const by = [/\s+(?:or|vs\.?|versus)\s+/i, /\s+(?:and|&)\s+/i].find((re) => re.test(text));
    if (!by) return null;
    parts = text.split(by);
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const item = tidy(p);
    if (!item) continue;
    // A thing to pick is short and has no verb in it; anything else means this is a sentence, not a list.
    if (item.length > 40 || item.split(" ").length > 5 || SENTENCE.test(item) || !/\p{L}/u.test(item)) return null;
    const key = item.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item.charAt(0).toUpperCase() + item.slice(1));
  }
  return out.length >= 2 && out.length <= 8 ? out : null;
}

/** One thing on its own ("wings"), for a list given a piece at a time. */
export function oneOption(said: string): string[] | null {
  const item = tidy(said.replace(LEAD, ""));
  if (!item || item.length > 40 || item.split(" ").length > 5 || SENTENCE.test(item) || !/\p{L}/u.test(item)) return null;
  return [item.charAt(0).toUpperCase() + item.slice(1)];
}

/** "Which item will Hitesh eat first": a question whose answer is one of several things, not a contest between people. */
export const asksWhich = (said: string) => /^\s*(?:which|what)\b/i.test(said) && !/\b(?:vs\.?|versus|against)\b/i.test(said);

/** The list inside the question itself: "which will he eat first: egg rolls, mozz sticks or wings". */
export function inlineOptions(said: string): { question: string; options: string[] } | null {
  if (!asksWhich(said)) return null;
  const text = said.trim();
  const m = /^(.{8,160}?)\s*(?:[:?]|\s[-–\u2014]\s|,?\s+(?:between|out of|from|options? are)\s)\s*(.{3,300})$/is.exec(text);
  const options = m ? optionList(m[2]) : null;
  if (m && options) return { question: m[1].trim(), options };
  // "what does he order first, pizza or tacos": the list starts after one of the commas.
  for (let at = text.indexOf(","); at > 0; at = text.indexOf(",", at + 1)) {
    const head = text.slice(0, at).trim();
    const rest = optionList(text.slice(at + 1));
    if (head.length >= 8 && head.split(/\s+/).length >= 3 && rest) return { question: head, options: rest };
  }
  return null;
}
