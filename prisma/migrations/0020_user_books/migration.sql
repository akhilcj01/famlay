-- The sportsbooks a user says they have, so prices come only from those. Additive: existing users stay null (all books).
-- AlterTable
ALTER TABLE "User" ADD COLUMN "books" TEXT;
