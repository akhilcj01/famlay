import { closestName, nameKey } from "@/lib/sports/box-read";
import { CHATTER, FILLER, fullName } from "./props";

/**
 * The player a name means among these: as typed, a nickname, a slip of the keys or of speech, or the
 * name with stray words around it ("placed jason tatum", "walker kessler ticket"). Null when nothing fits
 * or two fit equally.
 */
export function nameAmong(names: string[], said: string): string | null {
  const keyed = new Map(names.map((n) => [nameKey(n), n]));
  const tries = [fullName(said), said];
  const words = nameKey(said).split(" ").filter(Boolean);
  // Every run of words, longest first: stray words either side are dropped before a match is tried.
  for (let len = words.length - 1; len >= 1; len--) for (let i = 0; i + len <= words.length; i++) tries.push(words.slice(i, i + len).join(" "));
  for (const t of tries) {
    const exact = keyed.get(nameKey(t));
    if (exact) return exact;
  }
  for (const t of tries) {
    if (nameKey(t).length < 4) continue;
    // A lone word that is somebody's last name, and only one somebody's.
    if (!t.includes(" ")) {
      const last = names.filter((n) => nameKey(n).split(" ").slice(-1)[0] === nameKey(t));
      if (last.length === 1 && fitsAround(last[0], t, words)) return last[0];
    }
    const close = closestName(names, t);
    if (close && (t.includes(" ") ? firstFits(close, t) : fitsAround(close, t, words))) return close;
  }
  return null;
}

/**
 * One word of a longer name is only enough when the words around it do not name someone else:
 * "daniel jones" is not Zay Jones (by "jones") nor Daniel Bellinger (by "daniel"); "tatum tonight" is Tatum.
 */
function fitsAround(who: string, word: string, words: string[]): boolean {
  const parts = nameKey(who).split(" ");
  const [first, last] = [parts[0], parts.at(-1) ?? ""];
  const i = words.indexOf(nameKey(word));
  if (i < 0) return true;
  const nameLike = (w?: string) => !!w && /^[a-z]{2,}$/.test(w) && !CHATTER.has(w) && !FILLER.has(w);
  const same = (a: string, b: string) => a === b || !!closestName([b], a);
  const asLast = same(nameKey(word), last) || !same(nameKey(word), first);
  // Matched as the last name: the word before it, if a name, must be his first name.
  if (asLast && nameLike(words[i - 1]) && !same(words[i - 1], first)) return false;
  // Matched as the first name: the word after it, if a name, must be his last name.
  if (!asLast && nameLike(words[i + 1]) && !same(words[i + 1], last)) return false;
  return true;
}


/**
 * A full name typed close to a known one still has to start like it: "zarion bartholomew" is three
 * letters from "gavin bartholomew" run together, but it is a different (or made-up) person.
 */
function firstFits(who: string, said: string): boolean {
  const typed = nameKey(said).split(" ")[0];
  const first = nameKey(who).split(" ")[0];
  // Scrambled but recognisable ("damonta" for Domantas): the same first letter and about the same length.
  const sameShape = typed[0] === first[0] && Math.abs(typed.length - first.length) <= 2;
  return first.startsWith(typed) || typed.startsWith(first) || sameShape || closestName([first], typed) != null;
}
