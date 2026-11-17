-- A log of the advisor's calls, scored against results. Additive.
-- CreateTable
CREATE TABLE "Prediction" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "legs" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "market" DOUBLE PRECISION NOT NULL,
    "lean" DOUBLE PRECISION,
    "read" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Prediction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Prediction_status_idx" ON "Prediction"("status");

-- CreateIndex
CREATE INDEX "Prediction_createdAt_idx" ON "Prediction"("createdAt");
