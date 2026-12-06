-- AlterTable: add denormalized rating summary on Product
ALTER TABLE "Product"
    ADD COLUMN "ratingAvg" DECIMAL(3,2) NOT NULL DEFAULT 0,
    ADD COLUMN "reviewCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ProductReview" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "authorName" VARCHAR(120) NOT NULL,
    "variantLabel" VARCHAR(255),
    "rating" INTEGER NOT NULL,
    "comment" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Product_status_ratingAvg_id_idx" ON "Product"("status", "ratingAvg" DESC, "id" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "ProductReview_orderItemId_key" ON "ProductReview"("orderItemId");

-- CreateIndex
CREATE INDEX "ProductReview_productId_createdAt_id_idx" ON "ProductReview"("productId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "ProductReview_productId_rating_createdAt_id_idx" ON "ProductReview"("productId", "rating", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "ProductReview_userId_createdAt_idx" ON "ProductReview"("userId", "createdAt" DESC);

-- Hand-written CHECK constraints (Prisma DSL cannot express them)
ALTER TABLE "Product"
    ADD CONSTRAINT "Product_ratingAvg_check" CHECK ("ratingAvg" >= 0 AND "ratingAvg" <= 5),
    ADD CONSTRAINT "Product_reviewCount_check" CHECK ("reviewCount" >= 0);

ALTER TABLE "ProductReview"
    ADD CONSTRAINT "ProductReview_rating_check" CHECK ("rating" >= 1 AND "rating" <= 5);

-- AddForeignKey
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
