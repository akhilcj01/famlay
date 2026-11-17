-- Shared cache of sportsbook odds, one row per sport. Additive.
-- CreateTable
CREATE TABLE "BookOdds" (
    "sport" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "remaining" INTEGER,
    "payload" TEXT NOT NULL,

    CONSTRAINT "BookOdds_pkey" PRIMARY KEY ("sport")
);
