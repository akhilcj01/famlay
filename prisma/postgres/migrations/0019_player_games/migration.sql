-- Stored box scores: every player's line per game and per quarter. Additive.
-- CreateTable
CREATE TABLE "PlayerGame" (
    "id" TEXT NOT NULL,
    "league" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "playerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "team" TEXT NOT NULL,
    "opp" TEXT NOT NULL,
    "home" BOOLEAN NOT NULL,
    "pos" TEXT NOT NULL DEFAULT '',
    "starter" BOOLEAN NOT NULL DEFAULT false,
    "minutes" DOUBLE PRECISION,
    "stats" TEXT NOT NULL,
    "periods" TEXT NOT NULL DEFAULT '{}',

    CONSTRAINT "PlayerGame_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BoxDay" (
    "league" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "games" INTEGER NOT NULL DEFAULT 0,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BoxDay_pkey" PRIMARY KEY ("league","day")
);

-- CreateIndex
CREATE INDEX "PlayerGame_league_playerId_date_idx" ON "PlayerGame"("league", "playerId", "date");

-- CreateIndex
CREATE INDEX "PlayerGame_league_date_idx" ON "PlayerGame"("league", "date");

-- CreateIndex
CREATE UNIQUE INDEX "PlayerGame_gameId_playerId_key" ON "PlayerGame"("gameId", "playerId");

