-- 18+ age gate (legal-notes D.2 / D.4). Additive and nullable: existing accounts and dev-only
-- demo users keep a NULL date of birth and keep working.
-- AlterTable
ALTER TABLE "User" ADD COLUMN "dateOfBirth" DATETIME;
ALTER TABLE "User" ADD COLUMN "ageConfirmedAt" DATETIME;
