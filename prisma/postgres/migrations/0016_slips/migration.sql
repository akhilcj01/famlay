-- Slips a user logs to track what a sportsbook bet is worth. Additive.
-- CreateTable
CREATE TABLE "Slip" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "book" TEXT NOT NULL,
    "stake" DOUBLE PRECISION NOT NULL,
    "legs" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "value" DOUBLE PRECISION,
    "notedAt" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Slip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Slip_userId_status_idx" ON "Slip"("userId", "status");

-- CreateIndex
CREATE INDEX "Slip_status_idx" ON "Slip"("status");

-- AddForeignKey
ALTER TABLE "Slip" ADD CONSTRAINT "Slip_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
