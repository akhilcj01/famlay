-- The state a user says they are in, to open the right sportsbook site. Additive: existing users stay null.
-- AlterTable
ALTER TABLE "User" ADD COLUMN "region" TEXT;
