import { Injectable } from '@nestjs/common';
import { StringUtil } from '@/core/index.js';
import {
  NotificationCategory,
  NotificationScope,
  NotificationTargetType,
  NotificationType,
  type VoucherNotificationPayload,
} from '../../domain/index.js';
import type { NotificationDispatchPlan } from './notification-event-handler.interface.js';
import { BaseNotificationHandler } from './base-notification.handler.js';

interface VoucherEventContext {
  voucherId: string;
  voucherCode: string;
  voucherName: string;
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: number;
  maxDiscount: number | null;
  minOrderValue: number;
  startsAt: string;
  endsAt: string;
}

@Injectable()
export class VoucherNotificationHandler extends BaseNotificationHandler<VoucherEventContext> {
  readonly eventNames = ['voucher.published'] as const;

  protected readonly category = NotificationCategory.VOUCHER;
  protected readonly targetType = NotificationTargetType.VOUCHER;

  protected parseContext(
    _eventName: string,
    data: Record<string, unknown>,
  ): VoucherEventContext | null {
    const voucherId = StringUtil.nonEmpty(data.voucherId);
    const voucherCode = StringUtil.nonEmpty(data.code);
    const voucherName = StringUtil.nonEmpty(data.name);
    const discountType =
      data.type === 'PERCENTAGE' || data.type === 'FIXED_AMOUNT'
        ? data.type
        : null;
    const discountValue = Number(data.value);

    if (
      !voucherId ||
      !voucherCode ||
      !voucherName ||
      !discountType ||
      !Number.isFinite(discountValue)
    ) {
      return null;
    }

    const rawMinOrder = Number(data.minOrderValue ?? 0);
    const rawMaxDiscount =
      data.maxDiscount !== null && data.maxDiscount !== undefined
        ? Number(data.maxDiscount)
        : null;

    return {
      voucherId,
      voucherCode,
      voucherName,
      discountType,
      discountValue,
      maxDiscount:
        rawMaxDiscount !== null && Number.isFinite(rawMaxDiscount)
          ? rawMaxDiscount
          : null,
      minOrderValue: Number.isFinite(rawMinOrder) ? rawMinOrder : 0,
      startsAt:
        typeof data.startsAt === 'string'
          ? data.startsAt
          : new Date().toISOString(),
      endsAt:
        typeof data.endsAt === 'string'
          ? data.endsAt
          : new Date().toISOString(),
    };
  }

  protected dispatch(
    eventId: string,
    _eventName: string,
    ctx: VoucherEventContext,
  ): NotificationDispatchPlan[] {
    const payload: VoucherNotificationPayload = {
      voucherCode: ctx.voucherCode,
      voucherName: ctx.voucherName,
      discountType: ctx.discountType,
      discountValue: ctx.discountValue,
      maxDiscount: ctx.maxDiscount,
      minOrderValue: ctx.minOrderValue,
      startsAt: ctx.startsAt,
      endsAt: ctx.endsAt,
    };

    const discountText =
      ctx.discountType === 'PERCENTAGE'
        ? `${ctx.discountValue}%`
        : StringUtil.formatVnd(ctx.discountValue);

    return [
      this.fanoutPlan({
        eventId,
        scope: NotificationScope.CUSTOMER,
        type: NotificationType.VOUCHER_PUBLISHED,
        targetId: ctx.voucherId,
        copy: {
          title: `Mã giảm giá mới: ${ctx.voucherCode}`,
          body: `Nhập mã ${ctx.voucherCode} để giảm ${discountText} (${ctx.voucherName}).`,
        },
        payload: payload as unknown as Record<string, unknown>,
      }),
    ];
  }
}
