import { renderEmail, type EmailMessage } from '@/core/index.js';

export interface OrderItemEmailSnapshot {
  skuId: string;
  quantity: number;
  unitPrice: number;
}

export interface OrderConfirmationEmailParams {
  to: string;
  recipientName: string;
  appName: string;
  orderId: string;
  total: number;
  paymentMethod: string;
  items: OrderItemEmailSnapshot[];
  expiresAt?: string;
}

export const formatVnd = (amount: number): string =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
    amount,
  );

/**
 * Xây dựng nội dung email xác nhận đặt hàng chuyên nghiệp, tương thích đa thiết bị.
 * Sử dụng renderEmail của @/core để đảm bảo table-layout cho email client và bảo vệ XSS.
 */
export function buildOrderConfirmationEmail(
  params: OrderConfirmationEmailParams,
): EmailMessage {
  const {
    to,
    recipientName,
    appName,
    orderId,
    total,
    paymentMethod,
    items,
    expiresAt,
  } = params;

  const shortCode = orderId.slice(0, 8).toUpperCase();
  const isOnline = paymentMethod === 'ONLINE';

  const itemLines = items.map(
    (item, index) =>
      `${index + 1}. SKU: ${item.skuId} | Số lượng: ${item.quantity} | Đơn giá: ${formatVnd(item.unitPrice)}`,
  );

  const paragraphs: string[] = [
    `Xin chào ${recipientName},`,
    `Cảm ơn bạn đã đặt hàng tại ${appName}. Đơn hàng của bạn đã được tiếp nhận thành công vào hệ thống.`,
  ];

  const afterParagraphs: string[] = [
    `Phương thức thanh toán: ${isOnline ? 'Thanh toán trực tuyến (Quét mã QR)' : 'Thanh toán khi nhận hàng (COD)'}`,
    `Tổng giá trị đơn hàng: ${formatVnd(total)}`,
    ...itemLines,
  ];

  if (isOnline && expiresAt) {
    const expireDate = new Date(expiresAt);
    const expireTime = !isNaN(expireDate.getTime())
      ? expireDate.toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
        })
      : expiresAt;
    afterParagraphs.push(
      `⚠️ Lưu ý: Đơn hàng trực tuyến giữ kho trong 15 phút. Vui lòng hoàn tất thanh toán trước ${expireTime} để tránh đơn bị hủy tự động.`,
    );
  }

  afterParagraphs.push(
    `Chúng tôi sẽ gửi thông báo cập nhật khi đơn hàng bắt đầu được đóng gói và giao đi.`,
  );

  const { html, text } = renderEmail({
    appName,
    heading: 'Xác Nhận Đơn Hàng Thành Công',
    paragraphs,
    highlight: `MÃ ĐƠN: #${shortCode}`,
    afterParagraphs,
    reason: `Bạn nhận được email này vì đã thực hiện đặt hàng trên ứng dụng ${appName}.`,
  });

  return {
    to,
    subject: `[${appName}] Xác nhận đơn hàng #${shortCode}`,
    text,
    html,
  };
}
