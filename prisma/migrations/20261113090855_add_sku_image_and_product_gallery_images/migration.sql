-- DropIndex
DROP INDEX "Category_path_idx";

-- DropIndex
DROP INDEX "Product_status_minPrice_desc_id_idx";

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "images" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Sku" ADD COLUMN     "imageUrl" VARCHAR(500);

-- CreateIndex
CREATE INDEX "Category_path_idx" ON "Category"("path" varchar_pattern_ops);
