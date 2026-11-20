-- CreateEnum
CREATE TYPE "ShipmentStatus" AS ENUM ('READY_TO_PICK', 'PICKING', 'DELIVERING', 'DELIVERED', 'CANCELLED', 'RETURNED');

-- DropIndex
DROP INDEX "Category_path_idx";

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "shippingFee" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "roles" ALTER COLUMN "updated_at" DROP DEFAULT;

-- CreateTable
CREATE TABLE "Shipment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "carrier" VARCHAR(50) NOT NULL,
    "trackingCode" VARCHAR(100) NOT NULL,
    "status" "ShipmentStatus" NOT NULL DEFAULT 'READY_TO_PICK',
    "shippingFee" DECIMAL(12,2) NOT NULL,
    "codAmount" DECIMAL(12,2) NOT NULL,
    "weightInGrams" INTEGER NOT NULL,
    "printToken" VARCHAR(255),
    "expectedDeliveryAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Shipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CarrierLocationMapping" (
    "id" TEXT NOT NULL,
    "carrier" VARCHAR(50) NOT NULL,
    "wardCode" VARCHAR(10) NOT NULL,
    "carrierProvinceId" VARCHAR(50),
    "carrierDistrictId" VARCHAR(50),
    "carrierWardCode" VARCHAR(50),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CarrierLocationMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_orderId_key" ON "Shipment"("orderId");

-- CreateIndex
CREATE UNIQUE INDEX "Shipment_trackingCode_key" ON "Shipment"("trackingCode");

-- CreateIndex
CREATE INDEX "Shipment_trackingCode_idx" ON "Shipment"("trackingCode");

-- CreateIndex
CREATE INDEX "CarrierLocationMapping_carrier_wardCode_idx" ON "CarrierLocationMapping"("carrier", "wardCode");

-- CreateIndex
CREATE UNIQUE INDEX "CarrierLocationMapping_carrier_wardCode_key" ON "CarrierLocationMapping"("carrier", "wardCode");

-- CreateIndex
CREATE INDEX "Category_path_idx" ON "Category"("path" varchar_pattern_ops);

-- AddForeignKey
ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
