-- CreateTable
CREATE TABLE "LeadMomentSeen" (
    "userId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadMomentSeen_pkey" PRIMARY KEY ("userId","eventKey")
);

-- CreateTable
CREATE TABLE "RivalryShare" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "friendId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedById" TEXT,

    CONSTRAINT "RivalryShare_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RivalryShare_token_key" ON "RivalryShare"("token");

-- CreateIndex
CREATE INDEX "RivalryShare_ownerId_friendId_idx" ON "RivalryShare"("ownerId", "friendId");

-- CreateIndex
CREATE INDEX "RivalryShare_friendId_idx" ON "RivalryShare"("friendId");

-- AddForeignKey
ALTER TABLE "LeadMomentSeen" ADD CONSTRAINT "LeadMomentSeen_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RivalryShare" ADD CONSTRAINT "RivalryShare_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RivalryShare" ADD CONSTRAINT "RivalryShare_friendId_fkey" FOREIGN KEY ("friendId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

