-- Player lines written down before games and graded after, people being tracked, and the app's tuned weights. Additive.
-- CreateTable
CREATE TABLE "PropCall" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "league" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "team" TEXT NOT NULL DEFAULT '',
    "opp" TEXT NOT NULL DEFAULT '',
    "stat" TEXT NOT NULL,
    "line" DOUBLE PRECISION NOT NULL,
    "under" BOOLEAN NOT NULL DEFAULT false,
    "market" DOUBLE PRECISION,
    "estimate" DOUBLE PRECISION,
    "features" TEXT NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "actual" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMP(3),

    CONSTRAINT "PropCall_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tipster" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Tipster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModelState" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ModelState_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "PropCall_status_day_idx" ON "PropCall"("status", "day");

-- CreateIndex
CREATE INDEX "PropCall_source_status_idx" ON "PropCall"("source", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PropCall_source_day_name_stat_line_under_key" ON "PropCall"("source", "day", "name", "stat", "line", "under");

-- CreateIndex
CREATE UNIQUE INDEX "Tipster_userId_handle_key" ON "Tipster"("userId", "handle");

-- AddForeignKey
ALTER TABLE "Tipster" ADD CONSTRAINT "Tipster_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

