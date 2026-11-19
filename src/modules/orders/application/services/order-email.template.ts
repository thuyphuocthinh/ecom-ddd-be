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

export interface OrderStatusEmailParams {
  to: string;
  recipientName: string;
  appName: string;
  orderId: string;
  shippingAddress?: string;
  items?: Array<{ productName: string; quantity: number; lineTotal: number }>;
  total?: number;
  carrier?: string;
  trackingCode?: string;
}

export function buildOrderShippingEmail(
  params: OrderStatusEmailParams,
): EmailMessage {
  const {
    to,
    recipientName,
    appName,
    orderId,
    shippingAddress,
    items = [],
    total = 0,
    carrier,
    trackingCode,
  } = params;
  const shortCode = orderId.slice(0, 8).toUpperCase();

  const itemLines = items.map(
    (item, index) =>
      `${index + 1}. ${item.productName} (x${item.quantity}) - ${formatVnd(item.lineTotal)}`,
  );

  const afterParagraphs: string[] = [];
  if (shippingAddress) {
    afterParagraphs.push(`Địa chỉ nhận hàng: ${shippingAddress}`);
  }
  if (carrier) {
    afterParagraphs.push(`Đơn vị vận chuyển: ${carrier}`);
  }
  if (trackingCode) {
    afterParagraphs.push(`Mã vận đơn: ${trackingCode}`);
  }
  if (total > 0) {
    afterParagraphs.push(`Tổng thanh toán: ${formatVnd(total)}`);
  }
  afterParagraphs.push(...itemLines);
  afterParagraphs.push(
    `Vui lòng chú ý điện thoại để shipper có thể liên hệ giao hàng thuận tiện trong 1-3 ngày tới.`,
  );

  const { html, text } = renderEmail({
    appName,
    heading: 'Đơn Hàng Đang Được Giao Đi 🚚',
    paragraphs: [
      `Xin chào ${recipientName},`,
      `Đơn hàng #${shortCode} của bạn đã được xuất kho và bàn giao cho đơn vị vận chuyển.`,
    ],
    highlight: `MÃ ĐƠN: #${shortCode}`,
    afterParagraphs,
    reason: `Bạn nhận được email này vì đơn hàng #${shortCode} đang trên đường giao đến bạn.`,
  });

  return {
    to,
    subject: `[${appName}] Đơn hàng #${shortCode} đang trên đường giao đến bạn`,
    text,
    html,
  };
}

export const renderOrderShippedEmail = (params: {
  recipientName: string;
  orderId: string;
  carrier?: string;
  trackingCode?: string;
  appName: string;
  to?: string;
}) =>
  buildOrderShippingEmail({
    to: params.to || '',
    recipientName: params.recipientName,
    appName: params.appName,
    orderId: params.orderId,
    carrier: params.carrier,
    trackingCode: params.trackingCode,
  });

export function buildOrderDeliveredEmail(params: {
  to: string;
  recipientName: string;
  appName: string;
  orderId: string;
  total?: number;
}): EmailMessage {
  const { to, recipientName, appName, orderId, total = 0 } = params;
  const shortCode = orderId.slice(0, 8).toUpperCase();

  const afterParagraphs: string[] = [];
  if (total > 0) {
    afterParagraphs.push(`Tổng giá trị đơn hàng: ${formatVnd(total)}`);
  }
  afterParagraphs.push(
    `Nếu có bất kỳ thắc mắc hoặc sản phẩm gặp vấn đề, vui lòng liên hệ CSKH trong vòng 7 ngày để được hỗ trợ đổi trả.`,
    `Chúc bạn có trải nghiệm tuyệt vời với sản phẩm!`,
  );

  const { html, text } = renderEmail({
    appName,
    heading: 'Giao Hàng Thành Công 🎉',
    paragraphs: [
      `Xin chào ${recipientName},`,
      `Đơn hàng #${shortCode} đã được giao thành công đến bạn. Cảm ơn bạn đã tin tưởng mua sắm tại ${appName}!`,
    ],
    highlight: `MÃ ĐƠN: #${shortCode}`,
    afterParagraphs,
    reason: `Bạn nhận được email này để xác nhận đơn hàng #${shortCode} đã hoàn tất giao hàng.`,
  });

  return {
    to,
    subject: `[${appName}] Đơn hàng #${shortCode} đã được giao thành công`,
    text,
    html,
  };
}

export const renderOrderDeliveredEmail = (params: {
  recipientName: string;
  orderId: string;
  appName: string;
  total?: number;
  to?: string;
}) =>
  buildOrderDeliveredEmail({
    to: params.to || '',
    recipientName: params.recipientName,
    appName: params.appName,
    orderId: params.orderId,
    total: params.total,
  });
