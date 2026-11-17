-- Fixed lines: a line a person set or sent (every voice-created market, user-set and proposed
-- lines) keeps its price; picks never move it. Additive: existing markets default to false and
-- stay live unless they are user lines (handled in code by isFixedLine).
-- AlterTable
ALTER TABLE "Market" ADD COLUMN     "fixed" BOOLEAN NOT NULL DEFAULT false;
