-- When an account with no date of birth confirmed being 21 or older, to see sportsbook prices. Additive.
-- AlterTable
ALTER TABLE "User" ADD COLUMN "booksAgeAt" TIMESTAMP(3);
