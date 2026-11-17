-- Custom stakes: "Playing for" can be anything the creator types ("loser washes the car").
-- stakeType CUSTOM keeps the text here. Additive: existing bets stay null.
-- AlterTable
ALTER TABLE "Bet" ADD COLUMN     "stakeLabel" TEXT;
