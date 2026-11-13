import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * D8 regression guard (DIRECTION §0.1, §2.4, §4.16): no emoji and no em dash anywhere in product
 * source. Scans every .ts/.tsx under app/, components/ and lib/, plus the seed and the schema,
 * comments included (strictest, and the source is clean). Write a character you genuinely need
 * inside a regex as a unicode escape (`—`), the way lib/nl/lines.ts does.
 *
 * tests/ is outside the scan, so fixtures there may keep historical emoji (stripEmoji tests).
 */
const ROOT = join(__dirname, "..");
const DIRS = ["app", "components", "lib"];
const FILES = ["prisma/seed.ts", "prisma/schema.prisma"];
const BANNED = /[\p{Extended_Pictographic}—]/gu;
/** Strictly necessary exceptions only, as "path:line". Prefer a unicode escape. */
const ALLOW = new Set<string>();

function walk(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith("._") || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

function hits(file: string): string[] {
  const rel = relative(ROOT, file);
  const out: string[] = [];
  readFileSync(file, "utf8")
    .split("\n")
    .forEach((line, i) => {
      const found = line.match(BANNED);
      if (!found || ALLOW.has(`${rel}:${i + 1}`)) return;
      const what = [...new Set(found)].map((c) => (c === "—" ? "em dash" : `U+${c.codePointAt(0)!.toString(16).toUpperCase()}`)).join(", ");
      out.push(`${rel}:${i + 1}  ${what}  ${line.trim().slice(0, 100)}`);
    });
  return out;
}

describe("no emoji or em dash in product source (D8)", () => {
  const files = [...DIRS.flatMap((d) => walk(join(ROOT, d), [])), ...FILES.map((f) => join(ROOT, f))];

  it("scans a real tree", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it("finds no Extended_Pictographic character or U+2014", () => {
    const all = files.flatMap(hits);
    expect(all, `Emoji or em dash found:\n${all.join("\n")}`).toEqual([]);
  });

  it("the pattern catches what it should and leaves typography alone", () => {
    const t = (s: string) => new RegExp(BANNED.source, "u").test(s);
    expect(t("started \u{1F3C6} Crew")).toBe(true);
    expect(t("unlocked \u{270D}\u{FE0F} Line Maker")).toBe(true);
    expect(t("vote by group — then")).toBe(true);
    expect(t("−362 · W-3 – L-2 ¢")).toBe(false);
  });
});
