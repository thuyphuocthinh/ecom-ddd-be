import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ShippingWebhookService } from './shipping-webhook.service.js';
import { ShipmentStatus } from '../../domain/enums/shipment-status.enum.js';
import { DeliverOrderCommand } from '../../../orders/application/commands/shipping-commands.js';

describe('ShippingWebhookService', () => {
  let service: ShippingWebhookService;
  let mockPrisma: any;
  let mockGateway: any;
  let mockCommandBus: any;

  beforeEach(() => {
    mockGateway = {
      verifyWebhook: vi.fn(),
    };
    mockCommandBus = {
      execute: vi.fn().mockResolvedValue(undefined),
    };
    mockPrisma = {
      $transaction: vi
        .fn()
        .mockImplementation((fn: (tx: any) => Promise<any>) => fn(mockPrisma)),
      $executeRaw: vi.fn().mockResolvedValue(1), // 1 = inserted successfully
      shipment: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'shp_1',
          orderId: 'ord_123',
          trackingCode: 'GHN999',
          status: ShipmentStatus.PICKING,
        }),
        update: vi.fn().mockResolvedValue({}),
      },
    };

    service = new ShippingWebhookService(
      mockPrisma as any,
      mockGateway as any,
      mockCommandBus as any,
    );
  });

  it('xác thực token qua gateway trước khi xử lý payload', async () => {
    await service.handleGhnEvent(
      { OrderCode: 'GHN999', Status: 'delivering' },
      'test-token',
    );

    expect(mockGateway.verifyWebhook).toHaveBeenCalledWith('test-token');
  });

  it('bỏ qua xử lý nếu trạng thái từ GHN không được hỗ trợ', async () => {
    const res = await service.handleGhnEvent({
      OrderCode: 'GHN999',
      Status: 'some_unknown_status',
    });

    expect(res).toEqual({ received: true });
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('chống lặp: nếu event đã tồn tại trong InboxMessage thì bỏ qua không update', async () => {
    mockPrisma.$executeRaw.mockResolvedValueOnce(0); // 0 = duplicate in InboxMessage

    const res = await service.handleGhnEvent({
      OrderCode: 'GHN999',
      Status: 'delivering',
    });

    expect(res).toEqual({ received: true });
    expect(mockPrisma.shipment.update).not.toHaveBeenCalled();
    expect(mockCommandBus.execute).not.toHaveBeenCalled();
  });

  it('cập nhật shipment status và dispatch DeliverOrderCommand khi GHN báo delivered', async () => {
    mockPrisma.$executeRaw.mockResolvedValueOnce(1); // new message

    const res = await service.handleGhnEvent({
      OrderCode: 'GHN999',
      Status: 'delivered',
    });

    expect(res).toEqual({ received: true });
    expect(mockPrisma.shipment.update).toHaveBeenCalledWith({
      where: { trackingCode: 'GHN999' },
      data: { status: ShipmentStatus.DELIVERED },
    });
    expect(mockCommandBus.execute).toHaveBeenCalledWith(
      expect.any(DeliverOrderCommand),
    );
    expect(mockCommandBus.execute).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: 'ord_123' }),
    );
  });
});
