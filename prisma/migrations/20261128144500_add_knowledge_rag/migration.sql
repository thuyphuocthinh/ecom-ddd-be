CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- CreateEnum
CREATE TYPE "KnowledgeAudience" AS ENUM ('STOREFRONT', 'ADMIN_OPS', 'ALL');

-- CreateEnum
CREATE TYPE "KnowledgeCategory" AS ENUM ('POLICY', 'SHIPPING', 'PAYMENT', 'SIZE_GUIDE', 'OPS_SOP', 'SYSTEM_GUIDE');

-- CreateEnum
CREATE TYPE "KnowledgeSourceType" AS ENUM ('SEED_MD', 'UPLOAD_PDF', 'UPLOAD_MD', 'UPLOAD_TEXT');

-- CreateTable
CREATE TABLE "KnowledgeDocument" (
    "id" TEXT NOT NULL,
    "slug" VARCHAR(150) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "audience" "KnowledgeAudience" NOT NULL,
    "category" "KnowledgeCategory" NOT NULL,
    "sourceType" "KnowledgeSourceType" NOT NULL DEFAULT 'UPLOAD_MD',
    "sourcePath" VARCHAR(255),
    "originalFilename" VARCHAR(255),
    "mimeType" VARCHAR(100),
    "fileSizeBytes" INTEGER,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "uploadedById" TEXT,
    "isPublished" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeChunk" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "heading" VARCHAR(255) NOT NULL,
    "content" TEXT NOT NULL,
    "searchVector" tsvector GENERATED ALWAYS AS (
        to_tsvector('simple'::regconfig, (((COALESCE("heading", ''::character varying))::text || ' '::text) || COALESCE("content", ''::text)))
    ) STORED,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "KnowledgeChunk_documentId_fkey"
        FOREIGN KEY ("documentId") REFERENCES "KnowledgeDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeDocument_slug_key" ON "KnowledgeDocument"("slug");

-- CreateIndex
CREATE INDEX "KnowledgeDocument_audience_isPublished_category_idx" ON "KnowledgeDocument"("audience", "isPublished", "category");

-- CreateIndex
CREATE INDEX "KnowledgeDocument_sourceType_sourcePath_idx" ON "KnowledgeDocument"("sourceType", "sourcePath");

-- CreateIndex
CREATE UNIQUE INDEX "KnowledgeChunk_documentId_chunkIndex_key" ON "KnowledgeChunk"("documentId", "chunkIndex");

-- CreateIndex
CREATE INDEX "KnowledgeChunk_searchVector_idx" ON "KnowledgeChunk" USING GIN ("searchVector");

-- CreateIndex
CREATE INDEX "KnowledgeChunk_content_idx" ON "KnowledgeChunk" USING GIN ("content" gin_trgm_ops);
