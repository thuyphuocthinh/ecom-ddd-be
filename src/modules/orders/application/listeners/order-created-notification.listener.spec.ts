import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  ORDER_NOTIFICATION_CONSUMER,
  OrderCreatedNotificationListener,
} from './order-created-notification.listener.js';
import { ORDER_CREATED } from '../../domain/index.js';
import type { IEventBus, IntegrationEvent } from '@/core/index.js';
import type { ICustomerContactPort } from '../ports/customer-contact.port.js';
import type { OrderMailer } from '../services/order-mailer.service.js';

describe('OrderCreatedNotificationListener', () => {
  let listener: OrderCreatedNotificationListener;
  let bus: { subscribe: ReturnType<typeof vi.fn> };
  let contactPort: { getContact: ReturnType<typeof vi.fn> };
  let orderMailer: { sendOrderConfirmation: ReturnType<typeof vi.fn> };

  const validEvent: IntegrationEvent = {
    id: 'evt-1',
    name: ORDER_CREATED,
    occurredAt: new Date(),
    data: {
      orderId: 'ord-123',
      userId: 'user-456',
      paymentMethod: 'ONLINE',
      total: 1500000,
      expiresAt: '2026-11-15T11:00:00.000Z',
      items: [{ skuId: 'SKU-1', quantity: 2, unitPrice: 750000 }],
    },
  };

  beforeEach(() => {
    bus = { subscribe: vi.fn() };
    contactPort = { getContact: vi.fn() };
    orderMailer = {
      sendOrderConfirmation: vi.fn().mockResolvedValue(undefined),
    };

    listener = new OrderCreatedNotificationListener(
      bus as unknown as IEventBus,
      contactPort as unknown as ICustomerContactPort,
      orderMailer as unknown as OrderMailer,
    );
  });

  it('subscribes to order.created topic on module init', () => {
    listener.onModuleInit();

    expect(bus.subscribe).toHaveBeenCalledWith(
      { name: ORDER_NOTIFICATION_CONSUMER, pattern: ORDER_CREATED },
      expect.any(Function),
    );
  });

  it('retrieves contact info via ACL and triggers mailer when event is valid', async () => {
    contactPort.getContact.mockResolvedValue({
      userId: 'user-456',
      email: 'customer@example.com',
      displayName: 'Nguyễn Văn A',
    });

    await listener.handle(validEvent);

    expect(contactPort.getContact).toHaveBeenCalledWith('user-456');
    expect(orderMailer.sendOrderConfirmation).toHaveBeenCalledWith({
      toEmail: 'customer@example.com',
      recipientName: 'Nguyễn Văn A',
      orderId: 'ord-123',
      total: 1500000,
      paymentMethod: 'ONLINE',
      items: [{ skuId: 'SKU-1', quantity: 2, unitPrice: 750000 }],
      expiresAt: '2026-11-15T11:00:00.000Z',
    });
  });

  it('does not send email if user has no valid email', async () => {
    contactPort.getContact.mockResolvedValue({
      userId: 'user-456',
      email: null,
      displayName: 'Khách hàng',
    });

    await listener.handle(validEvent);

    expect(contactPort.getContact).toHaveBeenCalledWith('user-456');
    expect(orderMailer.sendOrderConfirmation).not.toHaveBeenCalled();
  });

  it('ignores event with malformed or missing payload data', async () => {
    const invalidEvent: IntegrationEvent = {
      id: 'evt-2',
      name: ORDER_CREATED,
      occurredAt: new Date(),
      data: null,
    };

    await listener.handle(invalidEvent);

    expect(contactPort.getContact).not.toHaveBeenCalled();
    expect(orderMailer.sendOrderConfirmation).not.toHaveBeenCalled();
  });

  it('hydrates full items, thumbnails, financial breakdown, and shipping address when order repository is available', async () => {
    const ordersRepo = {
      findById: vi.fn().mockResolvedValue({
        id: 'ord-123',
        userId: 'user-456',
        paymentMethod: 'ONLINE',
        subtotal: 1600000,
        discountAmount: 100000,
        voucherCode: 'WELCOME100K',
        shippingFee: 0,
        total: 1500000,
        shippingAddress: {
          recipientName: 'Nguyễn Văn A (Nhà riêng)',
          phone: '0987654321',
          street: '88 Láng Hạ',
          wardName: 'Phường Láng Hạ',
          provinceName: 'Hà Nội',
        },
        items: [
          {
            skuId: 'SKU-1',
            productName: 'Bàn phím cơ K8',
            thumbnail: 'https://cdn.example.com/k8.jpg',
            attributes: { Switch: 'Brown' },
            quantity: 2,
            unitPrice: 800000,
            lineTotal: 1600000,
          },
        ],
      }),
    };

    const hydratedListener = new OrderCreatedNotificationListener(
      bus as unknown as IEventBus,
      contactPort as unknown as ICustomerContactPort,
      orderMailer as unknown as OrderMailer,
      ordersRepo as any,
    );
    contactPort.getContact.mockResolvedValue({
      userId: 'user-456',
      email: 'customer@example.com',
      displayName: 'Nguyễn Văn A',
    });

    await hydratedListener.handle(validEvent);

    expect(ordersRepo.findById).toHaveBeenCalledWith('ord-123');
    expect(orderMailer.sendOrderConfirmation).toHaveBeenCalledWith({
      toEmail: 'customer@example.com',
      recipientName: 'Nguyễn Văn A (Nhà riêng)',
      orderId: 'ord-123',
      total: 1500000,
      paymentMethod: 'ONLINE',
      expiresAt: '2026-11-15T11:00:00.000Z',
      subtotal: 1600000,
      discountAmount: 100000,
      voucherCode: 'WELCOME100K',
      shippingFee: 0,
      shippingAddress: {
        recipientName: 'Nguyễn Văn A (Nhà riêng)',
        phone: '0987654321',
        street: '88 Láng Hạ',
        wardName: 'Phường Láng Hạ',
        provinceName: 'Hà Nội',
      },
      items: [
        {
          skuId: 'SKU-1',
          productName: 'Bàn phím cơ K8',
          thumbnail: 'https://cdn.example.com/k8.jpg',
          attributes: { Switch: 'Brown' },
          quantity: 2,
          unitPrice: 800000,
          lineTotal: 1600000,
        },
      ],
    });
  });
});
