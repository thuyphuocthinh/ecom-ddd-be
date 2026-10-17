-- The slug columns were added to schema.prisma (and to development databases) by commit 0517177
-- without a migration file. This file is that missing migration. It is written to be safe on a
-- database that already has the columns (IF NOT EXISTS), so it can be applied everywhere.

-- AlterTable
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "slug" VARCHAR(255);

-- AlterTable
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "slug" VARCHAR(255);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Category_slug_key" ON "Category"("slug");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Product_slug_key" ON "Product"("slug");
