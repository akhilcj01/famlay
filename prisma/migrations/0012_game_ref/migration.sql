-- A real game a bet follows, so its lines can track the live score. Additive: existing bets stay null.
-- AlterTable
ALTER TABLE "Bet" ADD COLUMN "gameRef" TEXT;
