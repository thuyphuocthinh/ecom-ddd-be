import { describe, expect, it } from 'vitest';
import type { IntegrationEvent } from '@/core/index.js';
import {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
} from '../../domain/index.js';
import { VoucherNotificationHandler } from './voucher-notification.handler.js';

describe('VoucherNotificationHandler', () => {
  const handler = new VoucherNotificationHandler();

  it('builds a FANOUT_CUSTOMERS plan with rich voucher payload for voucher.published', async () => {
    const event: IntegrationEvent = {
      id: 'evt-vou-1',
      name: 'voucher.published',
      occurredAt: new Date('2026-12-03T10:00:00.000Z'),
      data: {
        voucherId: 'vou_1',
        code: 'FLASH50K',
        name: 'Giảm 50K cuối tuần',
        type: 'FIXED_AMOUNT',
        value: 50000,
        maxDiscount: null,
        minOrderValue: 200000,
        startsAt: '2026-12-03T00:00:00.000Z',
        endsAt: '2026-12-10T23:59:59.000Z',
      },
    };

    const plans = await handler.handle(event);
    expect(plans).toHaveLength(1);
    const plan = plans[0];
    expect(plan.mode).toBe('FANOUT_CUSTOMERS');
    expect(plan.template).toMatchObject({
      scope: NotificationScope.CUSTOMER,
      category: NotificationCategory.VOUCHER,
      type: NotificationType.VOUCHER_PUBLISHED,
      targetType: NotificationTargetType.VOUCHER,
      targetId: 'vou_1',
      dedupeKey: 'evt-vou-1:CUSTOMER',
      payload: {
        voucherCode: 'FLASH50K',
        voucherName: 'Giảm 50K cuối tuần',
        discountType: 'FIXED_AMOUNT',
        discountValue: 50000,
        maxDiscount: null,
        minOrderValue: 200000,
      },
    });
  });

  it('returns empty array when required voucher fields are missing', async () => {
    const plans = await handler.handle({
      id: 'evt-vou-bad',
      name: 'voucher.published',
      occurredAt: new Date(),
      data: { voucherId: 'vou_1' },
    });

    expect(plans).toEqual([]);
  });
});
