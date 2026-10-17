-- CreateEnum
CREATE TYPE "VoucherType" AS ENUM ('FIXED_AMOUNT', 'PERCENTAGE');

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
ADD COLUMN     "voucherCode" VARCHAR(20),
ADD COLUMN     "voucherId" TEXT,
ADD COLUMN     "voucherReturnPending" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Voucher" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" "VoucherType" NOT NULL,
    "value" DECIMAL(12,2) NOT NULL,
    "maxDiscount" DECIMAL(12,2),
    "minOrderValue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalLimit" INTEGER NOT NULL,
    "perUserLimit" INTEGER NOT NULL DEFAULT 1,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Voucher_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Voucher_code_key" ON "Voucher"("code");

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_voucherId_fkey" FOREIGN KEY ("voucherId") REFERENCES "Voucher"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written (Prisma's schema language cannot express these): the database itself refuses a
-- code that is not upper case or the wrong length, an amount that is not positive, a percentage
-- outside 1 to 100 (or not a whole number), a cap on a fixed-amount voucher, a limit that is not
-- positive, a per-person limit above the total, and a voucher that ends before it starts.
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_code_format" CHECK ("code" ~ '^[A-Z0-9_-]{3,20}$');
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_value_positive" CHECK ("value" > 0);
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_percentage_range" CHECK ("type" <> 'PERCENTAGE' OR ("value" BETWEEN 1 AND 100 AND "value" = trunc("value")));
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_maxDiscount_check" CHECK ("maxDiscount" IS NULL OR ("maxDiscount" > 0 AND "type" = 'PERCENTAGE'));
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_minOrderValue_nonnegative" CHECK ("minOrderValue" >= 0);
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_totalLimit_positive" CHECK ("totalLimit" > 0);
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_perUserLimit_range" CHECK ("perUserLimit" > 0 AND "perUserLimit" <= "totalLimit");
ALTER TABLE "Voucher" ADD CONSTRAINT "Voucher_dates_order" CHECK ("endsAt" > "startsAt");

-- Hand-written: an order carries a voucher if and only if it has a discount; a voucher on an order
-- always has its code copied; only an order with a voucher can be waiting to give a use back.
ALTER TABLE "Order" ADD CONSTRAINT "Order_discountAmount_nonnegative" CHECK ("discountAmount" >= 0);
ALTER TABLE "Order" ADD CONSTRAINT "Order_voucher_has_discount" CHECK (("voucherId" IS NULL) = ("discountAmount" = 0));
ALTER TABLE "Order" ADD CONSTRAINT "Order_voucher_has_code" CHECK ("voucherId" IS NULL OR "voucherCode" IS NOT NULL);
ALTER TABLE "Order" ADD CONSTRAINT "Order_voucher_return_needs_voucher" CHECK (NOT "voucherReturnPending" OR "voucherId" IS NOT NULL);

-- Hand-written: the uses of a voucher are counted from its orders (all of them, and one person's),
-- so those counts must stay fast however many orders have no voucher.
CREATE INDEX "Order_voucher_uses_idx" ON "Order"("voucherId", "userId") WHERE "voucherId" IS NOT NULL;

-- Hand-written: the sweep that gives back the use of closed orders only looks at the few orders
-- still waiting for it.
CREATE INDEX "Order_voucher_return_pending_idx" ON "Order"("updatedAt") WHERE "voucherReturnPending" = true;
