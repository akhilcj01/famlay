#!/usr/bin/env node
/** Renders the PWA / home-screen icons in public/icons from one SVG. Run: npm run icons */
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public/icons");
mkdirSync(out, { recursive: true });

// Full-bleed square: the OS applies its own mask/rounding.
const svg = (pad) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#07080a"/>
  <rect x="${pad}" y="${pad}" width="${512 - 2 * pad}" height="${512 - 2 * pad}" rx="${(512 - 2 * pad) * 0.24}" fill="#00f08a"/>
  <text x="256" y="${256 + (512 - 2 * pad) * 0.2}" font-family="Arial Black, Arial, Helvetica, sans-serif" font-size="${(512 - 2 * pad) * 0.62}" font-weight="900" text-anchor="middle" fill="#000">C</text>
</svg>`;

const jobs = [
  ["icon-192.png", 192, 40],
  ["icon-512.png", 512, 40],
  ["maskable-512.png", 512, 96], // safe zone for Android adaptive masks
  ["apple-touch-icon.png", 180, 0],
];
for (const [name, size, pad] of jobs) {
  await sharp(Buffer.from(svg(pad))).resize(size, size).png().toFile(join(out, name));
  console.log("wrote", name);
}
