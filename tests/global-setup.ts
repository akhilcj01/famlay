import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";

/** Fresh throwaway SQLite DB (prisma/test.db) for the integration tests. */
export default function setup() {
  const root = join(__dirname, "..");
  const db = join(root, "prisma/test.db");
  rmSync(db, { force: true });
  rmSync(`${db}-journal`, { force: true });
  execFileSync(join(root, "node_modules/.bin/prisma"), ["db", "push", "--skip-generate", "--schema", join(root, "prisma/schema.prisma")], {
    cwd: root,
    env: { ...process.env, DATABASE_URL: "file:./test.db" },
    stdio: "pipe",
  });
  return () => {
    rmSync(db, { force: true });
    rmSync(`${db}-journal`, { force: true });
  };
}
