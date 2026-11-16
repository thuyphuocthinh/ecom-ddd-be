import { describe, it, expect } from 'vitest';
import {
  buildOrderConfirmationEmail,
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
});
