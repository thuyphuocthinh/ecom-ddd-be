-- DropIndex
DROP INDEX "Payment_orderId_createdAt_idx";

-- DropIndex
DROP INDEX "Session_userId_revokedAt_idx";

-- CreateIndex
CREATE INDEX "Category_path_idx" ON "Category"("path" varchar_pattern_ops);

-- CreateIndex
CREATE INDEX "Payment_orderId_createdAt_id_idx" ON "Payment"("orderId", "createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "User_createdAt_id_idx" ON "User"("createdAt" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Voucher_createdAt_id_idx" ON "Voucher"("createdAt" DESC, "id" DESC);

-- ============================================================================
-- Hand-written Custom Indexes (Prisma Schema DSL cannot express these):
-- ============================================================================

-- [A] Khắc phục lỗi ép Sort in RAM khi lọc Product theo price_desc với NULLS LAST
-- Giúp query 'ORDER BY p."minPrice" DESC NULLS LAST, p."id" DESC' dùng Index Scan trực tiếp
CREATE INDEX IF NOT EXISTS "Product_status_minPrice_desc_id_idx" 
ON "Product"("status", "minPrice" DESC NULLS LAST, "id" DESC);

-- [B] Partial Covering Index cho Reservation (Kho hàng) -> INDEX-ONLY SCAN 100%
-- Bỏ qua hàng triệu reservation lịch sử (CONFIRMED/RELEASED/RETURNED), tính tồn kho tức thì từ RAM
CREATE INDEX IF NOT EXISTS "Reservation_reserved_skuId_qty_idx" 
ON "Reservation"("skuId", "qty") 
WHERE "status" = 'RESERVED';

-- [C] Partial Index cho Reservation quét các đơn giữ hàng đã hết hạn
CREATE INDEX IF NOT EXISTS "Reservation_reserved_expiresAt_idx" 
ON "Reservation"("expiresAt") 
WHERE "status" = 'RESERVED';

-- [D] Partial Index cho Order: Quét đơn kẹt thanh toán (Online Stuck Payments)
CREATE INDEX IF NOT EXISTS "Order_stuck_payment_idx" 
ON "Order"("updatedAt" ASC) 
WHERE "status" = 'PAYMENT_PROCESSING' AND "paymentMethod" = 'ONLINE';

-- [E] Partial Index cho Order: Quét đơn COD chờ xác nhận (Pending COD Orders)
CREATE INDEX IF NOT EXISTS "Order_pending_cod_idx" 
ON "Order"("createdAt" ASC) 
WHERE "status" = 'PENDING' AND "paymentMethod" = 'COD';

-- [F] Partial Index cho Payment: Quét giao dịch cần đối soát tự động (Initiated Reconcile)
CREATE INDEX IF NOT EXISTS "Payment_initiated_createdAt_idx" 
ON "Payment"("createdAt" ASC) 
WHERE "status" = 'INITIATED';

-- [G] Partial Index cho Payment: Quét giao dịch cần hoàn tiền tự động (Refund Sweeper)
CREATE INDEX IF NOT EXISTS "Payment_refund_pending_idx" 
ON "Payment"("updatedAt" ASC) 
WHERE "status" = 'REFUND_PENDING';

-- [H] Partial Index cho User: Đếm tài khoản bị khóa trên Admin Dashboard (< 0.05% users)
CREATE INDEX IF NOT EXISTS "User_suspended_idx" 
ON "User"("id") 
WHERE "status" = 'SUSPENDED';
