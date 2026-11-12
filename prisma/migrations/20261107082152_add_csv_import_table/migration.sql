-- CreateEnum
CREATE TYPE "ImportResourceType" AS ENUM ('SPU', 'SKU', 'VOUCHER');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "OnRowErrorPolicy" AS ENUM ('SKIP_ROW', 'REJECT_FILE');

-- DropIndex
DROP INDEX "idx_products_name_trgm";

-- CreateTable
CREATE TABLE "CsvImport" (
    "id" TEXT NOT NULL,
    "adminId" VARCHAR(100) NOT NULL,
    "resourceType" "ImportResourceType" NOT NULL,
    "filename" VARCHAR(255) NOT NULL,
    "storagePath" VARCHAR(500) NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'QUEUED',
    "onRowError" "OnRowErrorPolicy" NOT NULL DEFAULT 'SKIP_ROW',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "processedRows" INTEGER NOT NULL DEFAULT 0,
    "importedRows" INTEGER NOT NULL DEFAULT 0,
    "errorRows" INTEGER NOT NULL DEFAULT 0,
    "checkpointRow" INTEGER NOT NULL DEFAULT 0,
    "errorReportPath" VARCHAR(500),
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "CsvImport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CsvImport_resourceType_status_createdAt_idx" ON "CsvImport"("resourceType", "status", "createdAt");

-- CreateIndex
CREATE INDEX "CsvImport_adminId_createdAt_idx" ON "CsvImport"("adminId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "Order_status_createdAt_id_idx" ON "Order"("status", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Order_createdAt_id_idx" ON "Order"("createdAt" DESC, "id" DESC);
