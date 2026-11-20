import { Injectable, Inject, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  PrismaService,
  ShippingErrorCodes,
  TieredCacheService,
  CACHE,
} from '@/core/index.js';
import {
  SHIPPING_GATEWAY,
  type IShippingGateway,
  ShipmentStatus,
  ShippingCarrier,
  ShippingDomainException,
} from '../../domain/index.js';
import type { CreateShipmentInput } from '../dtos/create-shipment.dto.js';

export interface EstimateFeeParams {
  userId: string;
  addressId?: string;
  wardCode?: string;
  weightInGrams?: number;
}

export interface ResolvedCarrierLocation {
  districtId: number;
  wardCode: string;
}

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(SHIPPING_GATEWAY)
    private readonly shippingGateway: IShippingGateway,
    private readonly config: ConfigService,
    private readonly cache: TieredCacheService,
  ) {}

  /**
   * Tra cứu mã bưu cục của Hãng (GHN) từ mã wardCode nội bộ hệ thống.
   * Cơ chế an toàn 3 tầng kết hợp TieredCache (L1 RAM 5 phút + L2 Redis 7 ngày).
   */
  async resolveCarrierLocation(
    wardCode: string,
    carrier: ShippingCarrier | string = ShippingCarrier.GHN,
  ): Promise<ResolvedCarrierLocation> {
    const key = CACHE.SHIPPING.KEYS.LOCATION(String(carrier), wardCode);

    return this.cache.getOrSet<ResolvedCarrierLocation>(
      key,
      async () => {
        // 1. Tra cứu chính xác từ bảng CarrierLocationMapping
        const mapping = await this.prisma.carrierLocationMapping.findUnique({
          where: {
            carrier_wardCode: {
              carrier: String(carrier),
              wardCode,
            },
          },
        });

        if (mapping?.carrierDistrictId && mapping?.carrierWardCode) {
          return {
            districtId: Number(mapping.carrierDistrictId),
            wardCode: mapping.carrierWardCode,
          };
        }

        // 2. Fallback theo bưu cục trung tâm của Tỉnh (nếu có cấu hình)
        const ward = await this.prisma.ward.findUnique({
          where: { code: wardCode },
          select: { provinceCode: true },
        });

        if (ward?.provinceCode) {
          const provinceFallback =
            await this.prisma.carrierLocationMapping.findFirst({
              where: {
                carrier: String(carrier),
                carrierProvinceId: ward.provinceCode,
              },
            });
          if (
            provinceFallback?.carrierDistrictId &&
            provinceFallback?.carrierWardCode
          ) {
            this.logger.warn(
              `Sử dụng fallback bưu cục tỉnh [${ward.provinceCode}] cho phường [${wardCode}]`,
            );
            return {
              districtId: Number(provinceFallback.carrierDistrictId),
              wardCode: provinceFallback.carrierWardCode,
            };
          }
        }

        // 3. Fallback an toàn cho môi trường Dev / Sandbox (Mặc định Quận 1, TP.HCM)
        const defaultDistrictId = Number(
          this.config.get<number>('GHN_DEFAULT_TO_DISTRICT_ID', 1454),
        );
        const defaultWardCode = this.config.get<string>(
          'GHN_DEFAULT_TO_WARD_CODE',
          '21012',
        );

        this.logger.warn(
          `Không tìm thấy mapping cho phường [${wardCode}], fallback Sandbox: District=${defaultDistrictId}, Ward=${defaultWardCode}`,
        );

        return {
          districtId: defaultDistrictId,
          wardCode: defaultWardCode,
        };
      },
      {
        l1TtlMs: 300_000, // L1 RAM: 5 phút (< 0.005ms)
        l2TtlSec: CACHE.SHIPPING.SETTINGS.LOCATION_TTL, // L2 Redis: 7 ngày
      },
    );
  }

  /**
   * Tính phí ship ước tính cho giỏ hàng của User tại màn Checkout (TieredCache L1 RAM 30s + L2 Redis 30 phút).
   */
  async estimateFeeForUser(
    params: EstimateFeeParams,
  ): Promise<{ shippingFee: number }> {
    let targetWardCode = params.wardCode;

    // 1. Nếu user chọn sổ địa chỉ đã lưu
    if (params.addressId) {
      const address = await this.prisma.address.findFirst({
        where: { id: params.addressId, userId: params.userId },
        select: { wardCode: true },
      });
      if (!address) {
        throw new ShippingDomainException(
          ShippingErrorCodes.INVALID_RECIPIENT_ADDRESS,
          'Không tìm thấy địa chỉ giao hàng của người dùng',
        );
      }
      targetWardCode = address.wardCode;
    }

    if (!targetWardCode) {
      throw new ShippingDomainException(
        ShippingErrorCodes.INVALID_RECIPIENT_ADDRESS,
        'Vui lòng cung cấp địa chỉ hoặc phường/xã để tính phí',
      );
    }

    // 2. Tra cứu mã bưu cục tương ứng bên GHN (với 3-tier fallback an toàn)
    const location = await this.resolveCarrierLocation(
      targetWardCode,
      ShippingCarrier.GHN,
    );

    const weight = params.weightInGrams ?? 500;
    const fromDistrictId = Number(
      this.config.get<number>('GHN_FROM_DISTRICT_ID', 1531),
    );
    const key = CACHE.SHIPPING.KEYS.FEE(
      ShippingCarrier.GHN,
      fromDistrictId,
      location.districtId,
      location.wardCode,
      weight,
    );

    // 3. Cache cước vận chuyển 1 luồng duy nhất
    const fee = await this.cache.getOrSet<number>(
      key,
      () =>
        this.shippingGateway.calculateFee({
          toDistrictId: location.districtId,
          toWardCode: location.wardCode,
          weightInGrams: weight,
        }),
      {
        l1TtlMs: 30_000, // L1 RAM: 30s
        l2TtlSec: CACHE.SHIPPING.SETTINGS.FEE_TTL, // L2 Redis: 30 phút
      },
    );

    return { shippingFee: fee };
  }

  /**
   * Khởi tạo kiện hàng và đẩy thông tin sang nhà vận chuyển.
   * Nhận DTO sạch đã được định kiểu, không truy vấn bảng Order, không dùng as any.
   * Lưu thông tin vận đơn vào cơ sở dữ liệu (bảng Shipment).
   */
  async createShipment(input: CreateShipmentInput) {
    const carrier = input.carrier ?? ShippingCarrier.GHN;

    // 1. Tra cứu mã bưu cục (với 3-tier fallback an toàn)
    const location = await this.resolveCarrierLocation(
      input.address.wardCode,
      carrier,
    );
    const recipientFullAddress = `${input.address.street}, ${input.address.wardName}, ${input.address.provinceName}`;

    // 2. Gọi Gateway: Không nuốt lỗi, để Gateway ném ShippingDomainException chuẩn
    const ghnOrder = await this.shippingGateway.createShippingOrder({
      clientOrderCode: input.orderNumber ?? input.orderId,
      toDistrictId: location.districtId,
      toWardCode: location.wardCode,
      recipientName: input.address.recipientName,
      recipientPhone: input.address.phone,
      recipientAddress: recipientFullAddress,
      codAmount: input.codAmount,
      weightInGrams: input.parcel.weightInGrams,
      length: input.parcel.length,
      width: input.parcel.width,
      height: input.parcel.height,
      note: input.parcel.note,
      requiredNote: input.parcel.requiredNote,
      items: input.items,
    });

    // 3. Lấy Print Token từ GHN
    let printToken: string | null = null;
    try {
      printToken = await this.shippingGateway.getPrintToken([
        ghnOrder.trackingCode,
      ]);
    } catch (err: any) {
      this.logger.warn(
        `Không thể lấy print token cho đơn [${input.orderId}]: ${err.message}`,
      );
    }

    // 4. Lưu Shipment vào database với Enum chuẩn, không dùng chuỗi thô
    return this.prisma.shipment.upsert({
      where: { orderId: input.orderId },
      create: {
        orderId: input.orderId,
        carrier,
        trackingCode: ghnOrder.trackingCode,
        status: ShipmentStatus.READY_TO_PICK,
        shippingFee: ghnOrder.totalFee,
        codAmount: input.codAmount,
        weightInGrams: input.parcel.weightInGrams,
        printToken,
        expectedDeliveryAt: ghnOrder.expectedDeliveryDate,
        dispatchedAt: new Date(),
      },
      update: {
        carrier,
        trackingCode: ghnOrder.trackingCode,
        status: ShipmentStatus.READY_TO_PICK,
        shippingFee: ghnOrder.totalFee,
        codAmount: input.codAmount,
        weightInGrams: input.parcel.weightInGrams,
        printToken,
        expectedDeliveryAt: ghnOrder.expectedDeliveryDate,
        dispatchedAt: new Date(),
      },
    });
  }
}
