-- Đảm bảo extension pg_trgm đã được kích hoạt
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- DropIndex
DROP INDEX "Category_path_idx";

-- DropIndex
DROP INDEX "Order_userId_status_idx";

-- CreateIndex
CREATE INDEX "Address_provinceCode_idx" ON "Address"("provinceCode");

-- CreateIndex
CREATE INDEX "Address_wardCode_idx" ON "Address"("wardCode");

-- CreateIndex
CREATE INDEX "Category_parentId_idx" ON "Category"("parentId");

-- CreateIndex
CREATE INDEX "Order_userId_status_createdAt_id_idx" ON "Order"("userId", "status", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "OrderItem_skuId_idx" ON "OrderItem"("skuId");

-- CreateIndex
CREATE INDEX "Product_name_idx" ON "Product" USING GIN ("name" gin_trgm_ops);

-- Hand-written (Prisma's schema language cannot express partial indexes):
-- 1. Partial Index cho Voucher đang chạy (Voucher.listRunning)
-- Ngăn ngừa Seq Scan toàn bảng mỗi khi khách hàng duyệt mã giảm giá còn hiệu lực.
CREATE INDEX IF NOT EXISTS "Voucher_running_idx" ON "Voucher"("endsAt" ASC, "startsAt" ASC, "id" ASC) WHERE "active" = true;

-- 2. Partial Index cho Active Session của User (Session.findActiveByUser)
-- Loại bỏ hàng vạn session đã bị revoke khỏi index B-Tree, tối ưu lấy session sắp xếp theo lastUsedAt.
CREATE INDEX IF NOT EXISTS "Session_active_user_lastUsedAt_idx" ON "Session"("userId", "lastUsedAt" DESC) WHERE "revokedAt" IS NULL;
