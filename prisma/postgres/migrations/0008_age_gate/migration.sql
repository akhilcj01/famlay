-- 18+ age gate (legal-notes D.2 / D.4). Additive and nullable: existing accounts and dev-only
-- demo users keep a NULL date of birth and keep working.
-- AlterTable
ALTER TABLE "User" ADD COLUMN     "dateOfBirth" TIMESTAMP(3),
ADD COLUMN     "ageConfirmedAt" TIMESTAMP(3);
