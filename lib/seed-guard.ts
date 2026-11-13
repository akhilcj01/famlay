/**
 * Demo data is development only (PRD R11). prisma/seed.ts wipes every table and inserts 4 demo
 * users, the sundayrun group and demo bets, so it must never touch a production database.
 * Pure and dependency-free so prisma/seed.ts and the tests can both import it.
 */
export type SeedEnv = { NODE_ENV?: string; DATABASE_URL?: string };

/** Why seeding is refused in this environment, or null when it is allowed (local SQLite, not production). */
export function seedRefusal(env: SeedEnv): string | null {
  if (env.NODE_ENV === "production") {
    return "Refusing to seed: NODE_ENV is production. Demo data is for local development only.";
  }
  const url = (env.DATABASE_URL ?? "").trim();
  if (/^postgres(ql)?:\/\//i.test(url)) {
    return "Refusing to seed: DATABASE_URL points at Postgres. Demo data only goes into the local SQLite dev database (file:./dev.db).";
  }
  if (url && !url.startsWith("file:")) {
    return "Refusing to seed: DATABASE_URL is not a local SQLite file. Demo data only goes into the local SQLite dev database (file:./dev.db).";
  }
  return null;
}

/** Throws with the refusal message when seeding is not allowed. */
export function assertSeedAllowed(env: SeedEnv): void {
  const refusal = seedRefusal(env);
  if (refusal) throw new Error(refusal);
}
