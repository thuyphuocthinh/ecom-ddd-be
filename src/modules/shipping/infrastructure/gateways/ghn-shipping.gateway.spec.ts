import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import {
  GhnShippingGateway,
  ShippingGatewayRejected,
} from './ghn-shipping.gateway.js';
import * as core from '@/core/index.js';

describe('GhnShippingGateway', () => {
  let gateway: GhnShippingGateway;
  let config: ConfigService;

  beforeEach(() => {
    config = new ConfigService({
      GHN_API_URL: 'https://dev-online-gateway.ghn.vn/shiip/public-api',
      GHN_API_TOKEN: 'test-token',
      GHN_SHOP_ID: 'test-shop',
      GHN_FROM_DISTRICT_ID: 1454,
    });
    gateway = new GhnShippingGateway(config);
  });

  describe('calculateFee', () => {
    it('gọi sendThirdPartyRequest và trả về tổng phí', async () => {
      vi.spyOn(core, 'sendThirdPartyRequest').mockResolvedValueOnce({
        code: 200,
        message: 'Success',
        data: { total: 32000, service_fee: 32000, insurance_fee: 0 },
      });

      const fee = await gateway.calculateFee({
        toDistrictId: 1442,
        toWardCode: '20101',
        weightInGrams: 500,
      });

      expect(fee).toBe(32000);
      expect(core.sendThirdPartyRequest).toHaveBeenCalledWith(
        'GHN',
        'https://dev-online-gateway.ghn.vn/shiip/public-api/v2/shipping-order/fee',
        expect.objectContaining({
          method: 'POST',
          headers: { Token: 'test-token', ShopId: 'test-shop' },
        }),
      );
    });

    it('ném ShippingGatewayRejected nếu response code khác 200', async () => {
      vi.spyOn(core, 'sendThirdPartyRequest').mockResolvedValueOnce({
        code: 400,
        message: 'Invalid ward code',
        data: null,
      });

      await expect(
        gateway.calculateFee({
          toDistrictId: 1442,
          toWardCode: 'invalid',
          weightInGrams: 500,
        }),
      ).rejects.toThrow(ShippingGatewayRejected);
    });
  });

  describe('createShippingOrder', () => {
    it('gọi API tạo đơn và trả về kết quả vận đơn', async () => {
      vi.spyOn(core, 'sendThirdPartyRequest').mockResolvedValueOnce({
        code: 200,
        message: 'Success',
        data: {
          order_code: 'GHN123456VN',
          total_fee: 35000,
          expected_delivery_time: '2026-11-25T10:00:00Z',
        },
      });

      const res = await gateway.createShippingOrder({
        toDistrictId: 1442,
        toWardCode: '20101',
        recipientName: 'Nguyễn Văn A',
        recipientPhone: '0987654321',
        recipientAddress: '123 Lê Duẩn, Bến Nghé, Quận 1',
        codAmount: 250000,
        weightInGrams: 500,
        note: 'Giao giờ hành chính',
        requiredNote: 'CHOXEMHANGKHONGTHU',
        items: [
          {
            skuId: 'SKU-1',
            productName: 'Áo Polo Nam',
            quantity: 1,
            unitPrice: 250000,
          },
        ],
      });

      expect(res.carrier).toBe('GHN');
      expect(res.trackingCode).toBe('GHN123456VN');
      expect(res.totalFee).toBe(35000);
      expect(res.expectedDeliveryDate).toBeInstanceOf(Date);
    });
  });

  describe('getPrintToken', () => {
    it('gọi API gen token in tem bưu kiện', async () => {
      vi.spyOn(core, 'sendThirdPartyRequest').mockResolvedValueOnce({
        code: 200,
        message: 'Success',
        data: { token: 'print-token-abc' },
      });

      const token = await gateway.getPrintToken(['GHN123456VN']);
      expect(token).toBe('print-token-abc');
    });
  });

  describe('verifyWebhook', () => {
    it('quăng ShippingDomainException SHP-009 nếu chưa cấu hình GHN_WEBHOOK_TOKEN', () => {
      const emptyConfig = new ConfigService({});
      const unconfiguredGateway = new GhnShippingGateway(emptyConfig);

      expect(() =>
        unconfiguredGateway.verifyWebhook('some-token'),
      ).toThrowError(
        expect.objectContaining({
          error: core.ShippingErrorCodes.WEBHOOK_NOT_CONFIGURED,
        }),
      );
    });

    it('quăng ShippingDomainException SHP-010 nếu token gửi lên không khớp', () => {
      const validConfig = new ConfigService({
        GHN_WEBHOOK_TOKEN: 'secret-123',
      });
      const webhookGateway = new GhnShippingGateway(validConfig);

      expect(() => webhookGateway.verifyWebhook('wrong-token')).toThrowError(
        expect.objectContaining({
          error: core.ShippingErrorCodes.INVALID_WEBHOOK_SIGNATURE,
        }),
      );
    });

    it('không ném lỗi nếu token gửi lên khớp chính xác', () => {
      const validConfig = new ConfigService({
        GHN_WEBHOOK_TOKEN: 'secret-123',
      });
      const webhookGateway = new GhnShippingGateway(validConfig);

      expect(() => webhookGateway.verifyWebhook('secret-123')).not.toThrow();
    });
  });
});
