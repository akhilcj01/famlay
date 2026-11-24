-- Fam picks shown to each user, and which they placed, graded per user. Additive.
-- CreateTable
CREATE TABLE "FamPick" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "game" TEXT NOT NULL DEFAULT '',
    "bet" TEXT NOT NULL,
    "start" TIMESTAMP(3),
    "chance" DOUBLE PRECISION,
    "price" INTEGER,
    "slipId" TEXT,
    "placedPrice" INTEGER,
    "placedBook" TEXT,
    "placedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "actual" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "FamPick_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FamPick_status_start_idx" ON "FamPick"("status", "start");

-- CreateIndex
CREATE UNIQUE INDEX "FamPick_userId_key_key" ON "FamPick"("userId", "key");

-- AddForeignKey
ALTER TABLE "FamPick" ADD CONSTRAINT "FamPick_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

