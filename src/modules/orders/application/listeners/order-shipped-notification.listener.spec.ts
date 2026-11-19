import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrderShippedNotificationListener } from './order-shipped-notification.listener.js';
import { OrderShippedEvent } from '../../domain/events/order-shipped.event.js';
import { type ICustomerContactPort } from '../ports/customer-contact.port.js';
import { type IEmailDispatcher, type AppConfig } from '@/core/index.js';

describe('OrderShippedNotificationListener', () => {
  let listener: OrderShippedNotificationListener;
  let bus: { subscribe: ReturnType<typeof vi.fn> };
  let orders: { findById: ReturnType<typeof vi.fn> };
  let contactPort: { getContact: ReturnType<typeof vi.fn> };
  let emailDispatcher: { dispatch: ReturnType<typeof vi.fn> };
  const appConfig = { name: 'Ecom App' } as AppConfig;

  beforeEach(() => {
    bus = { subscribe: vi.fn() };
    orders = {
      findById: vi.fn().mockResolvedValue({
        id: 'ord_12345678',
        userId: 'cust_1',
        total: 500000,
        shippingAddress: {
          recipientName: 'Nguyễn Văn A',
          street: '123 Đường Láng',
          wardName: 'Phường Láng Thượng',
          provinceName: 'Hà Nội',
        },
        items: [{ productName: 'Áo Thun', quantity: 2, lineTotal: 500000 }],
      }),
    };
    contactPort = { getContact: vi.fn() };
    emailDispatcher = { dispatch: vi.fn().mockResolvedValue(undefined) };
    listener = new OrderShippedNotificationListener(
      bus as any,
      orders as any,
      contactPort as unknown as ICustomerContactPort,
      emailDispatcher as unknown as IEmailDispatcher,
      appConfig,
    );
  });

  it('gửi email thông báo đang giao hàng với mã vận đơn và tên khách hàng', async () => {
    contactPort.getContact.mockResolvedValue({
      id: 'cust_1',
      email: 'khachhang@example.com',
      displayName: 'Nguyễn Văn A',
    });

    const event = new OrderShippedEvent(
      'ord_12345678',
      'cust_1',
      'Giao Hàng Nhanh',
      'GHN888999',
    );

    await listener.handle(event);

    expect(contactPort.getContact).toHaveBeenCalledWith('cust_1');
    expect(emailDispatcher.dispatch).toHaveBeenCalledOnce();
    const sentEmail = emailDispatcher.dispatch.mock.calls[0][0];
    expect(sentEmail.to).toBe('khachhang@example.com');
    expect(sentEmail.subject).toContain('đang trên đường giao');
    expect(sentEmail.text).toContain('GHN888999');
    expect(sentEmail.text).toContain('Giao Hàng Nhanh');
  });

  it('bỏ qua gửi email nếu khách hàng không có email đăng ký', async () => {
    contactPort.getContact.mockResolvedValue({
      id: 'cust_1',
      email: null,
      displayName: 'Khách vãng lai',
    });

    const event = new OrderShippedEvent('ord_123', 'cust_1');

    await listener.handle(event);

    expect(emailDispatcher.dispatch).not.toHaveBeenCalled();
  });
});
