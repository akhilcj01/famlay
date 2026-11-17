-- Price alerts on sportsbook lines. Additive.
-- CreateTable
CREATE TABLE "PriceAlert" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "sport" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "pickId" TEXT NOT NULL,
    "point" REAL,
    "label" TEXT NOT NULL,
    "target" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firedAt" DATETIME,
    CONSTRAINT "PriceAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PriceAlert_userId_firedAt_idx" ON "PriceAlert"("userId", "firedAt");

-- CreateIndex
CREATE INDEX "PriceAlert_firedAt_sport_idx" ON "PriceAlert"("firedAt", "sport");
