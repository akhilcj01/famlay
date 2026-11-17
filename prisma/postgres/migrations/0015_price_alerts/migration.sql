-- Price alerts on sportsbook lines. Additive.
-- CreateTable
CREATE TABLE "PriceAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sport" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "pickId" TEXT NOT NULL,
    "point" DOUBLE PRECISION,
    "label" TEXT NOT NULL,
    "target" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firedAt" TIMESTAMP(3),

    CONSTRAINT "PriceAlert_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PriceAlert_userId_firedAt_idx" ON "PriceAlert"("userId", "firedAt");

-- CreateIndex
CREATE INDEX "PriceAlert_firedAt_sport_idx" ON "PriceAlert"("firedAt", "sport");

-- AddForeignKey
ALTER TABLE "PriceAlert" ADD CONSTRAINT "PriceAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
