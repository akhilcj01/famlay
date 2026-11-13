-- CreateTable
CREATE TABLE "LeadMomentSeen" (
    "userId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "seenAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY ("userId", "eventKey"),
    CONSTRAINT "LeadMomentSeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "RivalryShare" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "token" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "friendId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" DATETIME,
    "revokedById" TEXT,
    CONSTRAINT "RivalryShare_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RivalryShare_friendId_fkey" FOREIGN KEY ("friendId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "RivalryShare_token_key" ON "RivalryShare"("token");

-- CreateIndex
CREATE INDEX "RivalryShare_ownerId_friendId_idx" ON "RivalryShare"("ownerId", "friendId");

-- CreateIndex
CREATE INDEX "RivalryShare_friendId_idx" ON "RivalryShare"("friendId");

