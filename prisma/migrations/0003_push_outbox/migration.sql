-- AlterTable
ALTER TABLE "User" ADD COLUMN "tz" TEXT;

-- AlterTable (additive: new outbox delivery columns; existing rows start QUEUED)
ALTER TABLE "Notification" ADD COLUMN "openedAt" DATETIME;
ALTER TABLE "Notification" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'QUEUED';
ALTER TABLE "Notification" ADD COLUMN "reason" TEXT;
ALTER TABLE "Notification" ADD COLUMN "sendAfter" DATETIME;
ALTER TABLE "Notification" ADD COLUMN "sentAt" DATETIME;
ALTER TABLE "Notification" ADD COLUMN "groupLeadId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "claimId" TEXT;
ALTER TABLE "Notification" ADD COLUMN "claimedAt" DATETIME;

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "userAgent" TEXT,
    "ios" BOOLEAN NOT NULL DEFAULT false,
    "standalone" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastOkAt" DATETIME,
    "failCount" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Notification_status_sendAfter_idx" ON "Notification"("status", "sendAfter");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE INDEX "PushSubscription_userId_idx" ON "PushSubscription"("userId");
