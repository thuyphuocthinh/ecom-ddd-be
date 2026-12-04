export interface OrderNotificationPayload {
  orderStatus?: string;
  paymentMethod?: 'COD' | 'ONLINE';
  total?: number;
  amount?: number;
  carrier?: string;
  trackingCode?: string;
}

export interface SupportTicketNotificationPayload {
  ticketCode: string;
  subject?: string;
  status?: string;
  priority?: string;
  messageId?: string;
  senderName?: string;
  preview?: string;
}

export interface VoucherNotificationPayload {
  voucherCode: string;
  voucherName: string;
  discountType: 'PERCENTAGE' | 'FIXED_AMOUNT';
  discountValue: number;
  maxDiscount?: number | null;
  minOrderValue: number;
  startsAt: string;
  endsAt: string;
}

export type NotificationPayload =
  | OrderNotificationPayload
  | SupportTicketNotificationPayload
  | VoucherNotificationPayload;
