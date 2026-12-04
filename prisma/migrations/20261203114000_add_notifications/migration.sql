-- CreateEnum
CREATE TYPE "NotificationScope" AS ENUM ('CUSTOMER', 'ADMIN');

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scope" "NotificationScope" NOT NULL,
    "category" VARCHAR(32) NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "targetType" VARCHAR(32) NOT NULL,
    "targetId" VARCHAR(100) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "body" VARCHAR(500) NOT NULL,
    "payload" JSONB NOT NULL,
    "dedupeKey" VARCHAR(160),
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Notification_userId_dedupeKey_key" ON "Notification"("userId", "dedupeKey");

-- CreateIndex
CREATE INDEX "Notification_userId_scope_createdAt_id_idx" ON "Notification"("userId", "scope", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Notification_userId_scope_category_createdAt_id_idx" ON "Notification"("userId", "scope", "category", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Notification_targetType_targetId_idx" ON "Notification"("targetType", "targetId");

-- Hand-written partial index for fast unread count and unread-only keyset listing
CREATE INDEX "Notification_unread_idx" ON "Notification"("userId", "scope", "createdAt" DESC, "id" DESC) WHERE "readAt" IS NULL;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
