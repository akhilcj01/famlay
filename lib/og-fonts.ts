// Fonts for next/og ImageResponse cards (DIRECTION §4.9): Geist Sans for text, Geist Mono for
// streaks and links, Archivo wdth 75 (static ExtraBold instance, subset to scoreboard glyphs) for
// the record. TTF in public/fonts/og, read once per server process. Node runtime only.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

type OgFont = { name: string; data: Buffer; weight: 500 | 600 | 700 | 800; style: "normal" };

const FILES = [
  ["Geist", "Geist-Medium.ttf", 500],
  ["Geist", "Geist-SemiBold.ttf", 600],
  ["Geist", "Geist-Bold.ttf", 700],
  ["Geist Mono", "GeistMono-Medium.ttf", 500],
  ["Archivo", "ArchivoCondensed-ExtraBold.ttf", 800],
] as const;

let loaded: Promise<OgFont[]> | null = null;

export function ogFonts(): Promise<OgFont[]> {
  loaded ??= Promise.all(
    FILES.map(async ([name, file, weight]) => ({ name, data: await readFile(join(process.cwd(), "public/fonts/og", file)), weight, style: "normal" as const })),
  ).catch((e) => {
    loaded = null;
    throw e;
  });
  return loaded;
}
