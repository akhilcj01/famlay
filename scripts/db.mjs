#!/usr/bin/env node
/**
 * Prisma wrapper that picks the right schema for DATABASE_URL.
 *
 *   file:./dev.db             -> prisma/schema.prisma           (SQLite, local dev)
 *   postgres(ql)://…          -> prisma/postgres/schema.prisma  (Postgres, production)
 *
 * prisma/schema.prisma is the source of truth; the Postgres copy is regenerated from it on
 * every run so the two can never drift.
 *
 *   node scripts/db.mjs generate
 *   node scripts/db.mjs db push
 *   node scripts/db.mjs migrate deploy
 *   node scripts/db.mjs pg-schema      # only (re)write prisma/postgres/schema.prisma
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SQLITE = join(root, "prisma/schema.prisma");
const PG = join(root, "prisma/postgres/schema.prisma");

if (!process.env.DATABASE_URL && existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));

export function writePgSchema() {
  const src = readFileSync(SQLITE, "utf8");
  const out = src.replace(/provider\s*=\s*"sqlite"/, 'provider = "postgresql"');
  if (out === src) throw new Error('Could not find provider = "sqlite" in prisma/schema.prisma');
  const header = "// GENERATED from prisma/schema.prisma by scripts/db.mjs. Do not edit by hand.\n\n";
  mkdirSync(dirname(PG), { recursive: true });
  const next = header + out;
  if (!existsSync(PG) || readFileSync(PG, "utf8") !== next) writeFileSync(PG, next);
}

const args = process.argv.slice(2);
writePgSchema();
if (args[0] === "pg-schema") process.exit(0);

const url = process.env.DATABASE_URL ?? "";
const isPg = /^postgres(ql)?:\/\//.test(url);
const schema = isPg ? PG : SQLITE;
const bin = join(root, "node_modules/.bin/prisma");
const r = spawnSync(bin, [...args, "--schema", schema], { stdio: "inherit", cwd: root, env: process.env });
process.exit(r.status ?? 1);
