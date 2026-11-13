import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { demoLoginEnabled } from "@/lib/env";
import { assertSeedAllowed, seedRefusal } from "@/lib/seed-guard";

/**
 * PRD R11, no fake data outside development: the seed refuses production and Postgres, the demo
 * login is off in production, and a database built from the migrations alone has no rows.
 */
const ROOT = join(__dirname, "..");

describe("seed guard", () => {
  it("allows local development against SQLite", () => {
    expect(seedRefusal({ DATABASE_URL: "file:./dev.db" })).toBeNull();
    expect(seedRefusal({ NODE_ENV: "development", DATABASE_URL: "file:./dev.db" })).toBeNull();
    expect(seedRefusal({ NODE_ENV: "test", DATABASE_URL: "file:./test.db" })).toBeNull();
    expect(() => assertSeedAllowed({ NODE_ENV: "development", DATABASE_URL: "file:./dev.db" })).not.toThrow();
  });

  it("refuses when NODE_ENV is production, even on SQLite", () => {
    expect(seedRefusal({ NODE_ENV: "production", DATABASE_URL: "file:./dev.db" })).toMatch(/^Refusing to seed: NODE_ENV is production/);
    expect(seedRefusal({ NODE_ENV: "production" })).toMatch(/Refusing to seed/);
    expect(() => assertSeedAllowed({ NODE_ENV: "production", DATABASE_URL: "file:./dev.db" })).toThrow(/Refusing to seed/);
  });

  it("refuses a Postgres DATABASE_URL in any NODE_ENV", () => {
    for (const url of ["postgres://u:p@db.example.com:5432/callit", "postgresql://u:p@localhost/callit", "POSTGRESQL://u@h/d", "  postgres://u@h/d"]) {
      for (const NODE_ENV of [undefined, "development", "test", "production"]) {
        expect(seedRefusal({ NODE_ENV, DATABASE_URL: url }), `${NODE_ENV} ${url}`).toMatch(/Refusing to seed/);
      }
    }
    expect(seedRefusal({ DATABASE_URL: "postgres://u:p@db.example.com:5432/callit" })).toMatch(/Postgres/);
  });

  it("refuses any other non-file database URL", () => {
    expect(seedRefusal({ DATABASE_URL: "mysql://u@h/d" })).toMatch(/Refusing to seed/);
  });

  it("never echoes the database URL (it can hold credentials)", () => {
    const msg = seedRefusal({ DATABASE_URL: "postgres://admin:hunter2@db.example.com:5432/callit" })!;
    expect(msg).not.toMatch(/hunter2|admin|db\.example\.com/);
  });

  it("is wired in: seed.ts guards before it creates a client, and setup checks before db push", () => {
    const seed = readFileSync(join(ROOT, "prisma/seed.ts"), "utf8");
    const guardAt = seed.indexOf("seedRefusal(process.env)");
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(seed.indexOf("new PrismaClient("));
    expect(seed.slice(guardAt, seed.indexOf("new PrismaClient("))).toContain("process.exit(1)");
    const scripts = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).scripts as Record<string, string>;
    expect(scripts.seed).toBe("tsx prisma/seed.ts");
    expect(scripts.setup.startsWith("tsx prisma/seed.ts --check && ")).toBe(true);
    expect(scripts.setup.indexOf("--check")).toBeLessThan(scripts.setup.indexOf("db push"));
    // Nothing that runs on install, build or start may seed.
    for (const k of ["postinstall", "build", "start", "dev", "db:deploy"]) expect(scripts[k] ?? "", k).not.toMatch(/seed/);
  });
});

describe("demo login", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is disabled in production and available in development", () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(demoLoginEnabled()).toBe(false);
    vi.stubEnv("NODE_ENV", "development");
    expect(demoLoginEnabled()).toBe(true);
  });
});

describe("a freshly migrated database", () => {
  let dir: string;
  let db: PrismaClient;
  let url: string;

  beforeAll(() => {
    // Same idea as tests/global-setup.ts (a throwaway SQLite file built by the prisma CLI), but
    // through `migrate deploy`, the command production runs, so the migrations themselves are tested.
    dir = mkdtempSync(join(tmpdir(), "callit-empty-"));
    url = `file:${join(dir, "empty.db")}`;
    execFileSync(join(ROOT, "node_modules/.bin/prisma"), ["migrate", "deploy", "--schema", join(ROOT, "prisma/schema.prisma")], {
      cwd: ROOT,
      env: { ...process.env, DATABASE_URL: url },
      stdio: "pipe",
    });
    db = new PrismaClient({ datasources: { db: { url } } });
  });
  afterAll(async () => {
    await db?.$disconnect();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it("has zero users, groups and bets: migrations insert no demo rows", async () => {
    expect(await db.user.count()).toBe(0);
    expect(await db.group.count()).toBe(0);
    expect(await db.bet.count()).toBe(0);
    expect(await db.user.count({ where: { isDemo: true } })).toBe(0);
    expect(await db.group.count({ where: { inviteCode: "sundayrun" } })).toBe(0);
    expect(await db.activity.count()).toBe(0);
    expect(await db.pick.count()).toBe(0);
  });

  it("matches prisma/schema.prisma exactly, including the 0008 age gate columns", async () => {
    const cols = await db.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM pragma_table_info('User')`);
    expect(cols.map((c) => c.name)).toEqual(expect.arrayContaining(["dateOfBirth", "ageConfirmedAt"]));
    // --exit-code: 0 when the migrated database and the schema agree, 2 when they drift (throws).
    execFileSync(
      join(ROOT, "node_modules/.bin/prisma"),
      ["migrate", "diff", "--from-url", url, "--to-schema-datamodel", join(ROOT, "prisma/schema.prisma"), "--exit-code"],
      { cwd: ROOT, env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" },
    );
  });
});
