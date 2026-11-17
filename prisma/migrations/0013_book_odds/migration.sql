-- Shared cache of sportsbook odds, one row per sport. Additive.
-- CreateTable
CREATE TABLE "BookOdds" (
    "sport" TEXT NOT NULL PRIMARY KEY,
    "fetchedAt" DATETIME NOT NULL,
    "remaining" INTEGER,
    "payload" TEXT NOT NULL
);
