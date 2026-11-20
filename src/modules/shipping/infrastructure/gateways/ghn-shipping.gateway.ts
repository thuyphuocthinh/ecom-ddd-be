import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sendThirdPartyRequest, ShippingErrorCodes } from '@/core/index.js';
import {
  ShippingDomainException,
  ShippingCarrier,
  type IShippingGateway,
  type ShippingFeeEstimateParams,
  type CreateShippingOrderParams,
  type ShippingOrderResult,
} from '../../domain/index.js';

interface GhnEnvelope<T> {
  code: number;
  message: string;
  data: T;
}

interface GhnFeeData {
  total: number;
  service_fee: number;
  insurance_fee: number;
}

interface GhnCreateOrderData {
  order_code: string;
  total_fee: number;
  expected_delivery_time?: string;
}

interface GhnPrintTokenData {
  token: string;
}

export class ShippingGatewayUnavailable extends ShippingDomainException {
  constructor(message: string) {
    super(
      ShippingErrorCodes.GATEWAY_UNAVAILABLE,
      `[GHN] Dịch vụ tạm thời không khả dụng: ${message}`,
    );
  }
}

export class ShippingGatewayRejected extends ShippingDomainException {
  constructor(message: string) {
    super(
      ShippingErrorCodes.CARRIER_REJECTED,
      `[GHN] Yêu cầu bị từ chối: ${message}`,
    );
  }
}

@Injectable()
export class GhnShippingGateway implements IShippingGateway {
  readonly carrier = ShippingCarrier.GHN;
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly shopId: string;
  private readonly fromDistrictId: number;

  constructor(private readonly config: ConfigService) {
    this.baseUrl = this.config
      .get<string>(
        'GHN_API_URL',
        'https://dev-online-gateway.ghn.vn/shiip/public-api',
      )
      .replace(/\/$/, '');
    this.token = this.config.get<string>('GHN_API_TOKEN', 'fake-ghn-token');
    this.shopId = this.config.get<string>('GHN_SHOP_ID', 'fake-ghn-shop-id');
    this.fromDistrictId = Number(
      this.config.get<number>('GHN_FROM_DISTRICT_ID', 1454),
    );
  }

  async calculateFee(params: ShippingFeeEstimateParams): Promise<number> {
    const envelope = await sendThirdPartyRequest<GhnEnvelope<GhnFeeData>>(
      'GHN',
      `${this.baseUrl}/v2/shipping-order/fee`,
      {
        method: 'POST',
        headers: { Token: this.token, ShopId: this.shopId },
        body: {
          from_district_id: this.fromDistrictId,
          service_type_id: 2,
          to_district_id: params.toDistrictId,
          to_ward_code: params.toWardCode,
          weight: params.weightInGrams,
          insurance_value: params.insuranceValue ?? 0,
        },
        timeoutMs: 8000,
      },
    );

    if (envelope.code !== 200 || !envelope.data) {
      throw new ShippingGatewayRejected(
        `[GHN] Lỗi tính phí: ${envelope.message || 'Không có dữ liệu'}`,
      );
    }
    return envelope.data.total;
  }

  async createShippingOrder(
    params: CreateShippingOrderParams,
  ): Promise<ShippingOrderResult> {
    const envelope = await sendThirdPartyRequest<
      GhnEnvelope<GhnCreateOrderData>
    >('GHN', `${this.baseUrl}/v2/shipping-order/create`, {
      method: 'POST',
      headers: { Token: this.token, ShopId: this.shopId },
      body: {
        client_order_code: params.clientOrderCode,
        payment_type_id: 1, // Người gửi trả cước
        note: params.note,
        required_note: params.requiredNote,
        to_name: params.recipientName,
        to_phone: params.recipientPhone,
        to_address: params.recipientAddress,
        to_district_id: params.toDistrictId,
        to_ward_code: params.toWardCode,
        cod_amount: params.codAmount,
        weight: params.weightInGrams,
        length: params.length,
        width: params.width,
        height: params.height,
        service_type_id: 2,
        items: params.items.map((i) => ({
          name: i.productName,
          code: i.skuId,
          quantity: i.quantity,
          price: i.unitPrice,
        })),
      },
      timeoutMs: 10_000,
    });

    if (envelope.code !== 200 || !envelope.data) {
      const ghnMessage = envelope.message || 'Lỗi không xác định từ GHN';
      if (envelope.code === 400 || envelope.code === 403) {
        throw new ShippingDomainException(
          ShippingErrorCodes.CARRIER_REJECTED,
          `[GHN] Yêu cầu bị từ chối: ${ghnMessage}`,
          { carrierCode: envelope.code, carrierResponse: envelope },
        );
      }
      if (envelope.code === 429) {
        throw new ShippingDomainException(
          ShippingErrorCodes.RATE_LIMITED,
          `[GHN] Quá tải tần suất gọi API: ${ghnMessage}`,
        );
      }
      throw new ShippingDomainException(
        ShippingErrorCodes.GATEWAY_UNAVAILABLE,
        `[GHN] Dịch vụ tạm thời gián đoạn: ${ghnMessage}`,
      );
    }

    return {
      carrier: ShippingCarrier.GHN,
      trackingCode: envelope.data.order_code,
      totalFee: envelope.data.total_fee,
      expectedDeliveryDate: envelope.data.expected_delivery_time
        ? new Date(envelope.data.expected_delivery_time)
        : undefined,
    };
  }

  async getPrintToken(trackingCodes: string[]): Promise<string> {
    const envelope = await sendThirdPartyRequest<
      GhnEnvelope<GhnPrintTokenData>
    >('GHN', `${this.baseUrl}/v2/a5/gen-token`, {
      method: 'POST',
      headers: { Token: this.token, ShopId: this.shopId },
      body: { order_codes: trackingCodes },
      timeoutMs: 8000,
    });

    if (envelope.code !== 200 || !envelope.data) {
      throw new ShippingDomainException(
        ShippingErrorCodes.PRINT_SERVICE_FAILED,
        `[GHN] Lỗi tạo token in tem: ${envelope.message || 'Không có dữ liệu'}`,
      );
    }
    return envelope.data.token;
  }

  verifyWebhook(incomingToken?: string): void {
    const configuredToken = this.config.get<string>('GHN_WEBHOOK_TOKEN');
    if (!configuredToken) {
      throw new ShippingDomainException(
        ShippingErrorCodes.WEBHOOK_NOT_CONFIGURED,
      );
    }
    if (!incomingToken || incomingToken !== configuredToken) {
      throw new ShippingDomainException(
        ShippingErrorCodes.INVALID_WEBHOOK_SIGNATURE,
      );
    }
  }
}
