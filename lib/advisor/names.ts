import { closestName, nameKey } from "@/lib/sports/box-read";
import { fullName } from "./props";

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
      if (last.length === 1) return last[0];
    }
    const close = closestName(names, t);
    if (close) return close;
  }
  return null;
}

