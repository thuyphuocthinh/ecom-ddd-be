import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OrderDeliveredNotificationListener } from './order-delivered-notification.listener.js';
import { OrderDeliveredEvent } from '../../domain/events/order-delivered.event.js';
import { type ICustomerContactPort } from '../ports/customer-contact.port.js';
import { type IEmailDispatcher, type AppConfig } from '@/core/index.js';

describe('OrderDeliveredNotificationListener', () => {
  let listener: OrderDeliveredNotificationListener;
  let bus: { subscribe: ReturnType<typeof vi.fn> };
  let orders: { findById: ReturnType<typeof vi.fn> };
  let contactPort: { getContact: ReturnType<typeof vi.fn> };
  let emailDispatcher: { dispatch: ReturnType<typeof vi.fn> };
  const appConfig = { name: 'Ecom App' } as AppConfig;

  beforeEach(() => {
    bus = { subscribe: vi.fn() };
    orders = {
      findById: vi.fn().mockResolvedValue({
        id: 'ord_99998888',
        userId: 'cust_2',
        total: 750000,
        shippingAddress: {
          recipientName: 'Trần Thị B',
          street: '456 Phố Huế',
          wardName: 'Phường Phố Huế',
          provinceName: 'Hà Nội',
        },
      }),
    };
    contactPort = { getContact: vi.fn() };
    emailDispatcher = { dispatch: vi.fn().mockResolvedValue(undefined) };
    listener = new OrderDeliveredNotificationListener(
      bus as any,
      orders as any,
      contactPort as unknown as ICustomerContactPort,
      emailDispatcher as unknown as IEmailDispatcher,
      appConfig,
    );
  });

  it('gửi email xác nhận giao hàng thành công', async () => {
    contactPort.getContact.mockResolvedValue({
      id: 'cust_2',
      email: 'khachhang2@example.com',
      displayName: 'Trần Thị B',
    });

    const event = new OrderDeliveredEvent(
      'ord_99998888',
      'cust_2',
      new Date('2026-11-19T10:00:00Z'),
    );

    await listener.handle(event);

    expect(contactPort.getContact).toHaveBeenCalledWith('cust_2');
    expect(emailDispatcher.dispatch).toHaveBeenCalledOnce();
    const sentEmail = emailDispatcher.dispatch.mock.calls[0][0];
    expect(sentEmail.to).toBe('khachhang2@example.com');
    expect(sentEmail.subject).toContain('đã được giao thành công');
    expect(sentEmail.text).toContain('Trần Thị B');
    expect(sentEmail.text).toContain('ORD_9999');
  });

  it('bỏ qua gửi email nếu khách hàng không có email đăng ký', async () => {
    contactPort.getContact.mockResolvedValue({
      id: 'cust_2',
      email: null,
      displayName: 'Khách',
    });

    const event = new OrderDeliveredEvent('ord_99998888', 'cust_2');

    await listener.handle(event);

    expect(emailDispatcher.dispatch).not.toHaveBeenCalled();
  });
});
