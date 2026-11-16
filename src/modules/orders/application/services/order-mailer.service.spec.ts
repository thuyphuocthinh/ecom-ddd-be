import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrderMailer } from './order-mailer.service.js';
import type { AppConfig, IEmailDispatcher } from '@/core/index.js';

describe('OrderMailer', () => {
  let mailer: OrderMailer;
  let dispatcher: { dispatch: ReturnType<typeof vi.fn> };
  const app = { name: 'Ecom' } as AppConfig;

  beforeEach(() => {
    dispatcher = { dispatch: vi.fn().mockResolvedValue(undefined) };
    mailer = new OrderMailer(dispatcher as unknown as IEmailDispatcher, app);
  });

  it('dispatches the rendered order confirmation email to the queue', async () => {
    await mailer.sendOrderConfirmation({
      toEmail: 'customer@example.com',
      recipientName: 'Lê Văn C',
      orderId: 'c1d2e3f4-1234-5678-90ab-cdef12345678',
      total: 500000,
      paymentMethod: 'COD',
      items: [{ skuId: 'SKU-A', quantity: 1, unitPrice: 500000 }],
    });

    expect(dispatcher.dispatch).toHaveBeenCalledOnce();
    const dispatched = dispatcher.dispatch.mock.calls[0][0];
    expect(dispatched.to).toBe('customer@example.com');
    expect(dispatched.subject).toContain('C1D2E3F4');
    expect(dispatched.text).toContain('Lê Văn C');
    expect(dispatched.text).toContain('500.000');
  });
});
