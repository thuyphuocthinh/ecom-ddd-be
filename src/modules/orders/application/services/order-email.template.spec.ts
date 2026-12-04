import { describe, it, expect } from 'vitest';
import {
  buildOrderConfirmationEmail,
  buildOrderShippingEmail,
  renderOrderShippedEmail,
  buildOrderDeliveredEmail,
  renderOrderDeliveredEmail,
  formatVnd,
} from './order-email.template.js';

describe('order-email.template', () => {
  const sampleParams = {
    to: 'customer@example.com',
    recipientName: 'Nguyễn Văn A',
    appName: 'Ecom',
    orderId: 'a1b2c3d4-e5f6-7890-1234-56789abcdef0',
    total: 8179000,
    paymentMethod: 'ONLINE',
    items: [
      { skuId: 'SKU-001', quantity: 2, unitPrice: 2000000 },
      { skuId: 'SKU-002', quantity: 1, unitPrice: 4179000 },
    ],
    expiresAt: '2026-11-15T10:45:00.000Z',
  };

  it('formats email with correct recipient, subject and shop name', () => {
    const email = buildOrderConfirmationEmail(sampleParams);

    expect(email.to).toBe('customer@example.com');
    expect(email.subject).toBe('[Ecom] Xác nhận đơn hàng #A1B2C3D4');
  });

  it('includes order summary and line items in both html and plain text', () => {
    const email = buildOrderConfirmationEmail(sampleParams);

    for (const body of [email.text, email.html!]) {
      expect(body).toContain('Nguyễn Văn A');
      expect(body).toContain('Ecom');
      expect(body).toContain('SKU-001');
      expect(body).toContain('SKU-002');
      expect(body).toContain('Thanh toán trực tuyến (Quét mã QR)');
      expect(body).toContain(formatVnd(8179000));
    }
  });

  it('renders online 15m payment warning when payment method is ONLINE', () => {
    const email = buildOrderConfirmationEmail(sampleParams);

    expect(email.text).toContain('giữ kho trong 15 phút');
    expect(email.html).toContain('giữ kho trong 15 phút');
  });

  it('does not render online payment warning when payment method is COD', () => {
    const codParams = {
      ...sampleParams,
      paymentMethod: 'COD',
      expiresAt: undefined,
    };
    const email = buildOrderConfirmationEmail(codParams);

    expect(email.text).toContain('Thanh toán khi nhận hàng (COD)');
    expect(email.text).not.toContain('giữ kho trong 15 phút');
  });

  describe('shipping and delivered email templates', () => {
    it('buildOrderShippingEmail and renderOrderShippedEmail format correct subject and content', () => {
      const email = buildOrderShippingEmail({
        to: 'shipping@example.com',
        recipientName: 'Lê Văn A',
        appName: 'Ecom Store',
        orderId: 'c1d2e3f4-1234-5678-90ab-cdef12345678',
        shippingAddress: '123 Đường Láng, Hà Nội',
        carrier: 'Giao Hàng Tiết Kiệm',
        trackingCode: 'GHTK12345',
        total: 500000,
        items: [{ productName: 'Áo Thun', quantity: 1, lineTotal: 500000 }],
      });

      expect(email.to).toBe('shipping@example.com');
      expect(email.subject).toContain('đang trên đường giao đến bạn');
      expect(email.html).toContain('Lê Văn A');
      expect(email.html).toContain('Giao Hàng Tiết Kiệm');
      expect(email.html).toContain('GHTK12345');
      expect(email.text).toContain('GHTK12345');
    });

    it('buildOrderDeliveredEmail and renderOrderDeliveredEmail format delivered success message', () => {
      const email = buildOrderDeliveredEmail({
        to: 'delivered@example.com',
        recipientName: 'Phạm Thị C',
        appName: 'Ecom Store',
        orderId: 'e1f2a3b4-1234-5678-90ab-cdef12345678',
        total: 750000,
      });

      expect(email.to).toBe('delivered@example.com');
      expect(email.subject).toContain('đã được giao thành công');
      expect(email.html).toContain('Phạm Thị C');
      expect(email.text).toContain('Giao Hàng Thành Công');
    });

    it('renders product thumbnails, variant attributes, breakdown, shipping address, and CTA when hydrated', () => {
      const email = buildOrderConfirmationEmail({
        to: 'vip@example.com',
        recipientName: 'Trần Minh',
        appName: 'Ecom',
        orderId: 'f1e2d3c4-1111-2222-3333-444455556666',
        total: 480000,
        subtotal: 500000,
        discountAmount: 50000,
        voucherCode: 'SALE50K',
        shippingFee: 30000,
        paymentMethod: 'COD',
        storefrontUrl: 'https://shop.example.com',
        shippingAddress: {
          recipientName: 'Trần Minh',
          phone: '0901234567',
          street: '10 Nguyễn Trãi',
          wardName: 'Phường Bến Thành',
          provinceName: 'TP. Hồ Chí Minh',
        },
        items: [
          {
            skuId: 'SKU-IMG',
            productName: 'Tai nghe Bluetooth Pro',
            thumbnail: 'https://cdn.example.com/headphones.jpg',
            attributes: { Màu: 'Đen nhám' },
            quantity: 1,
            unitPrice: 300000,
            lineTotal: 300000,
          },
          {
            skuId: 'SKU-NO-IMG',
            productName: 'Ốp lưng <script>alert(1)</script>',
            thumbnail: null,
            attributes: { Size: 'M' },
            quantity: 2,
            unitPrice: 100000,
            lineTotal: 200000,
          },
        ],
      });

      expect(email.html).toContain(
        '<img src="https://cdn.example.com/headphones.jpg" alt="Tai nghe Bluetooth Pro"',
      );
      expect(email.html).toContain('Màu: Đen nhám');
      expect(email.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
      expect(email.html).not.toContain('<script>alert(1)</script>');
      expect(email.html).toContain('Giảm giá (SALE50K)');
      expect(email.html).toContain(
        '10 Nguyễn Trãi, Phường Bến Thành, TP. Hồ Chí Minh',
      );
      expect(email.html).toContain(
        'href="https://shop.example.com/account/orders/f1e2d3c4-1111-2222-3333-444455556666"',
      );
      expect(email.text).toContain('Tai nghe Bluetooth Pro (Màu: Đen nhám) x1');
      expect(email.text).toContain('Giảm giá (SALE50K): -');
    });
  });
});
