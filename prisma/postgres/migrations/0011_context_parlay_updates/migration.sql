-- Full bet context (everything said at creation), parlay legs on a market, and live line updates.
-- Additive: existing bets and markets stay null.
-- AlterTable
ALTER TABLE "Bet" ADD COLUMN     "context" TEXT;
-- AlterTable
ALTER TABLE "Market" ADD COLUMN     "legs" TEXT;
-- CreateTable
CREATE TABLE "LineUpdate" (
    "id" TEXT NOT NULL,
    "betId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "summary" TEXT,
    "source" TEXT NOT NULL DEFAULT 'math',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LineUpdate_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "LineUpdate_betId_createdAt_idx" ON "LineUpdate"("betId", "createdAt");
-- AddForeignKey
ALTER TABLE "LineUpdate" ADD CONSTRAINT "LineUpdate_betId_fkey" FOREIGN KEY ("betId") REFERENCES "Bet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "LineUpdate" ADD CONSTRAINT "LineUpdate_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
