-- CreateEnum
CREATE TYPE "AiChatScope" AS ENUM ('CUSTOMER', 'ADMIN');

-- CreateTable
CREATE TABLE "AiChatSession" (
    "id" VARCHAR(64) NOT NULL,
    "userId" TEXT NOT NULL,
    "scope" "AiChatScope" NOT NULL,
    "domain" VARCHAR(32),
    "title" VARCHAR(120) NOT NULL,
    "lastMessagePreview" VARCHAR(200),
    "messageCount" INTEGER NOT NULL DEFAULT 1,
    "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiChatSession_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AiChatSession_userId_fkey"
        FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "AiChatSession_userId_scope_archivedAt_lastActiveAt_idx"
    ON "AiChatSession"("userId", "scope", "archivedAt", "lastActiveAt" DESC);
