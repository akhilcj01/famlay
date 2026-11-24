-- Fam picks shown to each user, and which they placed, graded per user. Additive.
-- CreateTable
CREATE TABLE "FamPick" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "game" TEXT NOT NULL DEFAULT '',
    "bet" TEXT NOT NULL,
    "start" DATETIME,
    "chance" REAL,
    "price" INTEGER,
    "slipId" TEXT,
    "placedPrice" INTEGER,
    "placedBook" TEXT,
    "placedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "actual" REAL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" DATETIME,
    CONSTRAINT "FamPick_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "FamPick_status_start_idx" ON "FamPick"("status", "start");

-- CreateIndex
CREATE UNIQUE INDEX "FamPick_userId_key_key" ON "FamPick"("userId", "key");

