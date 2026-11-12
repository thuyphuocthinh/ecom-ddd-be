-- CreateEnum
CREATE TYPE "BackupStatus" AS ENUM ('IN_PROGRESS', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "BackupTriggerType" AS ENUM ('MANUAL', 'SCHEDULED');

-- CreateTable
CREATE TABLE "database_backups" (
    "id" TEXT NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "fileSizeBytes" BIGINT NOT NULL DEFAULT 0,
    "checksum" VARCHAR(64),
    "status" "BackupStatus" NOT NULL DEFAULT 'IN_PROGRESS',
    "triggerType" "BackupTriggerType" NOT NULL DEFAULT 'MANUAL',
    "storageDriver" VARCHAR(20) NOT NULL DEFAULT 'local',
    "storageKey" VARCHAR(500),
    "errorMessage" TEXT,
    "createdById" VARCHAR(100),
    "notes" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "database_backups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "database_backups_status_createdAt_idx" ON "database_backups"("status", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "database_backups_triggerType_createdAt_idx" ON "database_backups"("triggerType", "createdAt" DESC);
