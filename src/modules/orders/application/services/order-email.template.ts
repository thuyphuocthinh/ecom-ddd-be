import {
  escapeEmailHtml,
  sanitizeEmailHttpUrl,
  type EmailMessage,
} from '@/core/index.js';

export interface OrderItemEmailSnapshot {
  skuId?: string;
  productName?: string;
  thumbnail?: string | null;
  attributes?: Record<string, string>;
  quantity: number;
  unitPrice?: number;
  lineTotal?: number;
}

export interface OrderAddressSnapshot {
  recipientName?: string;
  phone?: string;
  street: string;
  wardName: string;
  provinceName: string;
}

export type OrderEmailShippingAddress = string | OrderAddressSnapshot;

export interface OrderConfirmationEmailParams {
  to: string;
  recipientName: string;
  appName: string;
  orderId: string;
  total: number;
  paymentMethod: string;
  items: OrderItemEmailSnapshot[];
  expiresAt?: string;
  subtotal?: number;
  discountAmount?: number;
  voucherCode?: string | null;
  shippingFee?: number;
  shippingAddress?: OrderEmailShippingAddress;
  storefrontUrl?: string;
  orderUrl?: string;
}

export interface OrderStatusEmailParams {
  to: string;
  recipientName: string;
  appName: string;
  orderId: string;
  shippingAddress?: OrderEmailShippingAddress;
  items?: OrderItemEmailSnapshot[];
  subtotal?: number;
  discountAmount?: number;
  voucherCode?: string | null;
  shippingFee?: number;
  total?: number;
  paymentMethod?: string;
  carrier?: string;
  trackingCode?: string;
  storefrontUrl?: string;
  orderUrl?: string;
}

interface OrderEmailNotice {
  tone: 'amber' | 'slate';
  title: string;
  rows: Array<{ label: string; value: string; mono?: boolean }>;
  textLines: string[];
}

interface RenderOrderEmailInput {
  appName: string;
  heading: string;
  statusLabel: string;
  statusTone: 'blue' | 'amber' | 'green';
  shortCode: string;
  introParagraphs: string[];
  notice?: OrderEmailNotice;
  items: OrderItemEmailSnapshot[];
  paymentMethod?: string;
  subtotal?: number;
  discountAmount?: number;
  voucherCode?: string | null;
  shippingFee?: number;
  total?: number;
  shippingAddress?: OrderEmailShippingAddress;
  action?: { label: string; url: string };
  closingParagraphs: string[];
  reason: string;
  storefrontUrl?: string;
}

const FONT = 'Arial, Helvetica, sans-serif';

const STATUS_STYLES: Record<
  RenderOrderEmailInput['statusTone'],
  { bg: string; fg: string; border: string }
> = {
  blue: { bg: '#eff6ff', fg: '#1d4ed8', border: '#bfdbfe' },
  amber: { bg: '#fffbeb', fg: '#b45309', border: '#fde68a' },
  green: { bg: '#ecfdf5', fg: '#047857', border: '#a7f3d0' },
};

const NOTICE_STYLES: Record<
  OrderEmailNotice['tone'],
  { bg: string; border: string; titleColor: string; textColor: string }
> = {
  amber: {
    bg: '#fffbeb',
    border: '#fde68a',
    titleColor: '#92400e',
    textColor: '#78350f',
  },
  slate: {
    bg: '#f8fafc',
    border: '#e2e8f0',
    titleColor: '#0f172a',
    textColor: '#334155',
  },
};

export const formatVnd = (amount: number): string =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
    amount,
  );

function buildOrderDetailUrl(
  orderId: string,
  storefrontUrl?: string,
  explicitUrl?: string,
): string | undefined {
  if (explicitUrl) {
    return sanitizeEmailHttpUrl(explicitUrl) ?? undefined;
  }
  const base = storefrontUrl?.trim();
  if (!base) return undefined;
  const candidate = `${base.replace(/\/+$/, '')}/account/orders/${encodeURIComponent(orderId)}`;
  return sanitizeEmailHttpUrl(candidate) ?? undefined;
}

function resolveAssetUrl(
  rawUrl: string | null | undefined,
  storefrontUrl?: string,
): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  const trimmed = rawUrl.trim();
  const direct = sanitizeEmailHttpUrl(trimmed);
  if (direct) return direct;

  if (storefrontUrl?.trim() && trimmed.startsWith('/')) {
    const joined = `${storefrontUrl.trim().replace(/\/+$/, '')}${trimmed}`;
    return sanitizeEmailHttpUrl(joined);
  }
  return null;
}

function formatPaymentMethodLabel(paymentMethod?: string): string | undefined {
  if (!paymentMethod) return undefined;
  if (paymentMethod === 'ONLINE') return 'Thanh toán trực tuyến (Quét mã QR)';
  if (paymentMethod === 'COD') return 'Thanh toán khi nhận hàng (COD)';
  return paymentMethod;
}

function formatAttributesText(
  attributes?: Record<string, string>,
): string | null {
  if (!attributes || typeof attributes !== 'object') return null;
  const entries = Object.entries(attributes).filter(
    ([key, val]) =>
      key.trim().length > 0 && String(val ?? '').trim().length > 0,
  );
  if (entries.length === 0) return null;
  return entries.map(([key, val]) => `${key}: ${val}`).join(' · ');
}

function formatAddressLines(
  address?: OrderEmailShippingAddress,
): { titleLine?: string; phone?: string; fullAddress: string } | null {
  if (!address) return null;
  if (typeof address === 'string') {
    const trimmed = address.trim();
    return trimmed ? { fullAddress: trimmed } : null;
  }
  const parts = [address.street, address.wardName, address.provinceName]
    .map((part) => part?.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  return {
    titleLine: address.recipientName?.trim() || undefined,
    phone: address.phone?.trim() || undefined,
    fullAddress: parts.join(', '),
  };
}

function resolveItemTitle(item: OrderItemEmailSnapshot): string {
  const name = item.productName?.trim();
  if (name) return name;
  const sku = item.skuId?.trim();
  if (sku) return `SKU: ${sku}`;
  return 'Sản phẩm';
}

function resolveItemLineTotal(
  item: OrderItemEmailSnapshot,
): number | undefined {
  if (typeof item.lineTotal === 'number' && Number.isFinite(item.lineTotal)) {
    return item.lineTotal;
  }
  if (typeof item.unitPrice === 'number' && Number.isFinite(item.unitPrice)) {
    return item.unitPrice * item.quantity;
  }
  return undefined;
}

function renderItemThumbnailHtml(
  item: OrderItemEmailSnapshot,
  title: string,
  storefrontUrl?: string,
): string {
  const safeImageUrl = resolveAssetUrl(item.thumbnail, storefrontUrl);
  if (safeImageUrl) {
    return `<img src="${escapeEmailHtml(safeImageUrl)}" alt="${escapeEmailHtml(title)}" width="64" height="64" style="display:block;width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid #e5e7eb;background:#f9fafb;" />`;
  }

  const initial = escapeEmailHtml(
    (title.trim().charAt(0) || 'S').toUpperCase(),
  );
  return `<div style="width:64px;height:64px;border-radius:8px;border:1px solid #e5e7eb;background:#f3f4f6;color:#6b7280;font-family:${FONT};font-size:20px;font-weight:bold;line-height:64px;text-align:center;">${initial}</div>`;
}

function renderItemsBlockHtml(
  items: OrderItemEmailSnapshot[],
  storefrontUrl?: string,
): string {
  if (items.length === 0) return '';

  const rows = items
    .map((item, idx) => {
      const title = resolveItemTitle(item);
      const attrs = formatAttributesText(item.attributes);
      const lineTotal = resolveItemLineTotal(item);
      const hasUnitPrice =
        typeof item.unitPrice === 'number' && Number.isFinite(item.unitPrice);
      const qtyLine = hasUnitPrice
        ? `Số lượng: ${item.quantity} × ${formatVnd(item.unitPrice!)}`
        : `Số lượng: ${item.quantity}`;
      const borderBottom =
        idx < items.length - 1 ? 'border-bottom:1px solid #f3f4f6;' : '';

      return `<tr>
  <td width="76" valign="top" style="padding:12px 0 12px 12px;${borderBottom}">
    ${renderItemThumbnailHtml(item, title, storefrontUrl)}
  </td>
  <td valign="top" style="padding:12px 10px;${borderBottom}font-family:${FONT};">
    <div style="font-size:14px;font-weight:bold;line-height:1.4;color:#111827;">${escapeEmailHtml(title)}</div>
    ${
      attrs
        ? `<div style="margin-top:3px;font-size:12px;line-height:1.4;color:#6b7280;">${escapeEmailHtml(attrs)}</div>`
        : ''
    }
    <div style="margin-top:4px;font-size:12px;line-height:1.4;color:#6b7280;">${escapeEmailHtml(qtyLine)}</div>
  </td>
  <td valign="top" align="right" style="padding:12px 12px 12px 0;${borderBottom}font-family:${FONT};white-space:nowrap;">
    ${
      lineTotal !== undefined
        ? `<div style="font-size:14px;font-weight:bold;color:#111827;">${escapeEmailHtml(formatVnd(lineTotal))}</div>`
        : ''
    }
  </td>
</tr>`;
    })
    .join('\n');

  return `<div style="margin:20px 0 6px;font-size:12px;font-weight:bold;letter-spacing:0.6px;text-transform:uppercase;color:#6b7280;">Sản phẩm đã đặt (${items.length})</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;border:1px solid #e5e7eb;border-radius:10px;border-collapse:separate;overflow:hidden;background:#ffffff;">
${rows}
</table>`;
}

function renderSummaryBlockHtml(input: {
  paymentMethod?: string;
  subtotal?: number;
  discountAmount?: number;
  voucherCode?: string | null;
  shippingFee?: number;
  total?: number;
}): string {
  const paymentLabel = formatPaymentMethodLabel(input.paymentMethod);
  const rows: Array<{
    label: string;
    value: string;
    highlight?: 'green' | 'bold';
  }> = [];

  if (paymentLabel) {
    rows.push({ label: 'Phương thức thanh toán', value: paymentLabel });
  }
  if (typeof input.subtotal === 'number' && input.subtotal > 0) {
    rows.push({ label: 'Tạm tính', value: formatVnd(input.subtotal) });
  }
  if (typeof input.discountAmount === 'number' && input.discountAmount > 0) {
    const label = input.voucherCode
      ? `Giảm giá (${input.voucherCode})`
      : 'Giảm giá';
    rows.push({
      label,
      value: `-${formatVnd(input.discountAmount)}`,
      highlight: 'green',
    });
  }
  if (typeof input.shippingFee === 'number') {
    rows.push({
      label: 'Phí vận chuyển',
      value:
        input.shippingFee === 0 ? 'Miễn phí' : formatVnd(input.shippingFee),
      highlight: input.shippingFee === 0 ? 'green' : undefined,
    });
  }

  const hasTotal = typeof input.total === 'number' && input.total > 0;
  if (rows.length === 0 && !hasTotal) return '';

  const rowHtml = rows
    .map((row) => {
      const valueColor = row.highlight === 'green' ? '#047857' : '#111827';
      return `<tr>
  <td style="padding:5px 0;font-size:13px;line-height:1.5;color:#4b5563;font-family:${FONT};">${escapeEmailHtml(row.label)}</td>
  <td align="right" style="padding:5px 0;font-size:13px;line-height:1.5;font-weight:bold;color:${valueColor};font-family:${FONT};">${escapeEmailHtml(row.value)}</td>
</tr>`;
    })
    .join('\n');

  const totalHtml = hasTotal
    ? `<tr>
  <td style="padding:10px 0 2px;border-top:1px solid #e5e7eb;font-size:15px;font-weight:bold;color:#111827;font-family:${FONT};">Tổng thanh toán</td>
  <td align="right" style="padding:10px 0 2px;border-top:1px solid #e5e7eb;font-size:17px;font-weight:bold;color:#111827;font-family:${FONT};">${escapeEmailHtml(formatVnd(input.total!))}</td>
</tr>`
    : '';

  return `<div style="margin:16px 0 0;padding:14px 16px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;">
${rowHtml}
${totalHtml}
</table>
</div>`;
}

function renderShippingAddressHtml(
  address?: OrderEmailShippingAddress,
): string {
  const formatted = formatAddressLines(address);
  if (!formatted) return '';

  const recipientParts = [formatted.titleLine, formatted.phone].filter(Boolean);

  return `<div style="margin:16px 0 0;padding:14px 16px;background:#ffffff;border:1px solid #e5e7eb;border-radius:10px;">
  <div style="margin:0 0 6px;font-size:12px;font-weight:bold;letter-spacing:0.6px;text-transform:uppercase;color:#6b7280;font-family:${FONT};">Địa chỉ nhận hàng</div>
  ${
    recipientParts.length > 0
      ? `<div style="margin:0 0 4px;font-size:14px;font-weight:bold;color:#111827;font-family:${FONT};">${escapeEmailHtml(recipientParts.join(' · '))}</div>`
      : ''
  }
  <div style="margin:0;font-size:13px;line-height:1.5;color:#374151;font-family:${FONT};">${escapeEmailHtml(formatted.fullAddress)}</div>
</div>`;
}

function renderNoticeHtml(notice?: OrderEmailNotice): string {
  if (!notice) return '';
  const palette = NOTICE_STYLES[notice.tone];
  const rowsHtml = notice.rows
    .map(
      (row) => `<tr>
  <td style="padding:3px 0;font-size:13px;color:${palette.textColor};font-family:${FONT};">${escapeEmailHtml(row.label)}</td>
  <td align="right" style="padding:3px 0;font-size:13px;font-weight:bold;color:${palette.titleColor};font-family:${row.mono ? 'Consolas, Monaco, monospace' : FONT};">${escapeEmailHtml(row.value)}</td>
</tr>`,
    )
    .join('\n');

  return `<div style="margin:16px 0;padding:14px 16px;background:${palette.bg};border:1px solid ${palette.border};border-radius:10px;">
  <div style="margin:0 0 ${notice.rows.length > 0 ? '6px' : '0'};font-size:14px;font-weight:bold;line-height:1.5;color:${palette.titleColor};font-family:${FONT};">${escapeEmailHtml(notice.title)}</div>
  ${
    notice.rows.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;">${rowsHtml}</table>`
      : ''
  }
</div>`;
}

function renderOrderEmail(input: RenderOrderEmailInput): {
  html: string;
  text: string;
} {
  const statusPalette = STATUS_STYLES[input.statusTone];
  const safeActionUrl = input.action
    ? sanitizeEmailHttpUrl(input.action.url)
    : null;

  const paragraphHtml = (textValue: string) =>
    `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#374151;font-family:${FONT};">${escapeEmailHtml(textValue)}</p>`;

  const actionHtml =
    input.action && safeActionUrl
      ? `<div style="margin:24px 0 8px;text-align:center;">
  <a href="${escapeEmailHtml(safeActionUrl)}" style="display:inline-block;padding:12px 26px;background:#111827;color:#ffffff;text-decoration:none;border-radius:8px;font-size:14px;font-weight:bold;font-family:${FONT};">${escapeEmailHtml(input.action.label)}</a>
</div>`
      : '';

  const closingHtml = input.closingParagraphs
    .map(
      (value) =>
        `<p style="margin:14px 0 0;font-size:14px;line-height:1.6;color:#4b5563;font-family:${FONT};">${escapeEmailHtml(value)}</p>`,
    )
    .join('\n');

  const html = `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeEmailHtml(input.heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f4f6;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
<tr><td style="padding:24px 28px;border-bottom:1px solid #f3f4f6;font-family:${FONT};">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="width:100%;">
  <tr>
    <td style="font-size:18px;font-weight:bold;color:#111827;font-family:${FONT};">${escapeEmailHtml(input.appName)}</td>
    <td align="right" style="font-family:${FONT};">
      <span style="display:inline-block;padding:4px 10px;background:#f3f4f6;border-radius:999px;font-size:12px;font-weight:bold;color:#111827;">Đơn #${escapeEmailHtml(input.shortCode)}</span>
    </td>
  </tr>
  </table>
</td></tr>
<tr><td style="padding:26px 28px;font-family:${FONT};">
  <div style="margin:0 0 12px;">
    <span style="display:inline-block;padding:4px 12px;background:${statusPalette.bg};color:${statusPalette.fg};border:1px solid ${statusPalette.border};border-radius:999px;font-size:12px;font-weight:bold;">${escapeEmailHtml(input.statusLabel)}</span>
  </div>
  <h1 style="margin:0 0 14px;font-size:22px;line-height:1.3;color:#111827;font-family:${FONT};">${escapeEmailHtml(input.heading)}</h1>
  ${input.introParagraphs.map(paragraphHtml).join('\n')}
  ${renderNoticeHtml(input.notice)}
  ${renderItemsBlockHtml(input.items, input.storefrontUrl)}
  ${renderSummaryBlockHtml(input)}
  ${renderShippingAddressHtml(input.shippingAddress)}
  ${actionHtml}
  ${closingHtml}
  <hr style="margin:24px 0 16px;border:0;border-top:1px solid #e5e7eb;">
  <p style="margin:0;font-size:12px;line-height:1.5;color:#6b7280;font-family:${FONT};">${escapeEmailHtml(input.reason)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const textLines: string[] = [
    `${input.appName} — Đơn hàng #${input.shortCode}`,
    '',
    input.heading,
    '',
    ...input.introParagraphs,
    '',
  ];

  if (input.notice) {
    textLines.push(...input.notice.textLines, '');
  }

  if (input.items.length > 0) {
    textLines.push('Sản phẩm đã đặt:');
    input.items.forEach((item, index) => {
      const title = resolveItemTitle(item);
      const attrs = formatAttributesText(item.attributes);
      const lineTotal = resolveItemLineTotal(item);
      const attrSuffix = attrs ? ` (${attrs})` : '';
      const priceSuffix =
        lineTotal !== undefined ? ` — ${formatVnd(lineTotal)}` : '';
      textLines.push(
        `${index + 1}. ${title}${attrSuffix} x${item.quantity}${priceSuffix}`,
      );
    });
    textLines.push('');
  }

  const paymentLabel = formatPaymentMethodLabel(input.paymentMethod);
  if (paymentLabel) {
    textLines.push(`Phương thức thanh toán: ${paymentLabel}`);
  }
  if (typeof input.subtotal === 'number' && input.subtotal > 0) {
    textLines.push(`Tạm tính: ${formatVnd(input.subtotal)}`);
  }
  if (typeof input.discountAmount === 'number' && input.discountAmount > 0) {
    textLines.push(
      `Giảm giá${input.voucherCode ? ` (${input.voucherCode})` : ''}: -${formatVnd(input.discountAmount)}`,
    );
  }
  if (typeof input.shippingFee === 'number') {
    textLines.push(
      `Phí vận chuyển: ${input.shippingFee === 0 ? 'Miễn phí' : formatVnd(input.shippingFee)}`,
    );
  }
  if (typeof input.total === 'number' && input.total > 0) {
    textLines.push(`Tổng thanh toán: ${formatVnd(input.total)}`);
  }
  textLines.push('');

  const address = formatAddressLines(input.shippingAddress);
  if (address) {
    const contactLine = [address.titleLine, address.phone]
      .filter(Boolean)
      .join(' · ');
    textLines.push(
      `Địa chỉ nhận hàng: ${contactLine ? `${contactLine} — ` : ''}${address.fullAddress}`,
      '',
    );
  }

  if (input.action && safeActionUrl) {
    textLines.push(`${input.action.label}: ${safeActionUrl}`, '');
  }

  textLines.push(...input.closingParagraphs, '', '--', input.reason);

  return {
    html,
    text: textLines.join('\n'),
  };
}

/**
 * Xây dựng nội dung email xác nhận đặt hàng chuyên nghiệp, hiển thị đầy đủ hình ảnh,
 * thuộc tính biến thể, chi tiết thanh toán, địa chỉ nhận hàng và CTA xem đơn.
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
    subtotal,
    discountAmount,
    voucherCode,
    shippingFee,
    shippingAddress,
    storefrontUrl,
    orderUrl,
  } = params;

  const shortCode = orderId.slice(0, 8).toUpperCase();
  const isOnline = paymentMethod === 'ONLINE';
  const ctaUrl = buildOrderDetailUrl(orderId, storefrontUrl, orderUrl);

  let notice: OrderEmailNotice | undefined;
  if (isOnline && expiresAt) {
    const expireDate = new Date(expiresAt);
    const expireTime = !isNaN(expireDate.getTime())
      ? expireDate.toLocaleTimeString('vi-VN', {
          hour: '2-digit',
          minute: '2-digit',
        })
      : expiresAt;
    const warning = `Lưu ý: Đơn hàng trực tuyến giữ kho trong 15 phút. Vui lòng hoàn tất thanh toán trước ${expireTime} để tránh đơn bị hủy tự động.`;
    notice = {
      tone: 'amber',
      title: warning,
      rows: [],
      textLines: [warning],
    };
  }

  const { html, text } = renderOrderEmail({
    appName,
    heading: 'Xác Nhận Đơn Hàng Thành Công',
    statusLabel: isOnline ? 'Chờ thanh toán' : 'Đã tiếp nhận đơn',
    statusTone: 'blue',
    shortCode,
    introParagraphs: [
      `Xin chào ${recipientName},`,
      `Cảm ơn bạn đã đặt hàng tại ${appName}. Đơn hàng #${shortCode} của bạn đã được tiếp nhận thành công.`,
    ],
    notice,
    items,
    paymentMethod,
    subtotal,
    discountAmount,
    voucherCode,
    shippingFee,
    total,
    shippingAddress,
    ...(ctaUrl
      ? {
          action: {
            label: isOnline
              ? 'Thanh toán & xem đơn hàng'
              : 'Xem chi tiết đơn hàng',
            url: ctaUrl,
          },
        }
      : {}),
    closingParagraphs: [
      'Chúng tôi sẽ gửi thông báo cập nhật ngay khi đơn hàng bắt đầu được đóng gói và giao đi.',
    ],
    reason: `Bạn nhận được email này vì đã thực hiện đặt hàng trên ứng dụng ${appName}.`,
    storefrontUrl,
  });

  return {
    to,
    subject: `[${appName}] Xác nhận đơn hàng #${shortCode}`,
    text,
    html,
  };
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
    subtotal,
    discountAmount,
    voucherCode,
    shippingFee,
    total = 0,
    paymentMethod,
    carrier,
    trackingCode,
    storefrontUrl,
    orderUrl,
  } = params;
  const shortCode = orderId.slice(0, 8).toUpperCase();
  const ctaUrl = buildOrderDetailUrl(orderId, storefrontUrl, orderUrl);

  const trackingRows: Array<{ label: string; value: string; mono?: boolean }> =
    [];
  const trackingText: string[] = [];
  if (carrier) {
    trackingRows.push({ label: 'Đơn vị vận chuyển', value: carrier });
    trackingText.push(`Đơn vị vận chuyển: ${carrier}`);
  }
  if (trackingCode) {
    trackingRows.push({
      label: 'Mã vận đơn',
      value: trackingCode,
      mono: true,
    });
    trackingText.push(`Mã vận đơn: ${trackingCode}`);
  }

  const notice: OrderEmailNotice | undefined =
    trackingRows.length > 0
      ? {
          tone: 'slate',
          title: 'Thông tin vận chuyển',
          rows: trackingRows,
          textLines: trackingText,
        }
      : undefined;

  const { html, text } = renderOrderEmail({
    appName,
    heading: 'Đơn Hàng Đang Được Giao Đi',
    statusLabel: 'Đang giao hàng',
    statusTone: 'amber',
    shortCode,
    introParagraphs: [
      `Xin chào ${recipientName},`,
      `Đơn hàng #${shortCode} của bạn đã được xuất kho và bàn giao cho đơn vị vận chuyển.`,
    ],
    notice,
    items,
    paymentMethod,
    subtotal,
    discountAmount,
    voucherCode,
    shippingFee,
    total: total > 0 ? total : undefined,
    shippingAddress,
    ...(ctaUrl
      ? {
          action: {
            label: 'Theo dõi đơn hàng',
            url: ctaUrl,
          },
        }
      : {}),
    closingParagraphs: [
      'Vui lòng chú ý điện thoại để shipper có thể liên hệ giao hàng thuận tiện trong 1-3 ngày tới.',
    ],
    reason: `Bạn nhận được email này vì đơn hàng #${shortCode} đang trên đường giao đến bạn.`,
    storefrontUrl,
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

export function buildOrderDeliveredEmail(
  params: OrderStatusEmailParams,
): EmailMessage {
  const {
    to,
    recipientName,
    appName,
    orderId,
    shippingAddress,
    items = [],
    subtotal,
    discountAmount,
    voucherCode,
    shippingFee,
    total = 0,
    paymentMethod,
    storefrontUrl,
    orderUrl,
  } = params;
  const shortCode = orderId.slice(0, 8).toUpperCase();
  const ctaUrl = buildOrderDetailUrl(orderId, storefrontUrl, orderUrl);

  const { html, text } = renderOrderEmail({
    appName,
    heading: 'Giao Hàng Thành Công',
    statusLabel: 'Đã giao hàng',
    statusTone: 'green',
    shortCode,
    introParagraphs: [
      `Xin chào ${recipientName},`,
      `Đơn hàng #${shortCode} đã được giao thành công đến bạn. Cảm ơn bạn đã tin tưởng mua sắm tại ${appName}!`,
    ],
    items,
    paymentMethod,
    subtotal,
    discountAmount,
    voucherCode,
    shippingFee,
    total: total > 0 ? total : undefined,
    shippingAddress,
    ...(ctaUrl
      ? {
          action: {
            label: 'Xem lại đơn hàng',
            url: ctaUrl,
          },
        }
      : {}),
    closingParagraphs: [
      'Nếu có bất kỳ thắc mắc hoặc sản phẩm gặp vấn đề, vui lòng liên hệ CSKH trong vòng 7 ngày để được hỗ trợ đổi trả.',
      'Chúc bạn có trải nghiệm tuyệt vời với sản phẩm!',
    ],
    reason: `Bạn nhận được email này để xác nhận đơn hàng #${shortCode} đã hoàn tất giao hàng.`,
    storefrontUrl,
  });

  return {
    to,
    subject: `[${appName}] Đơn hàng #${shortCode} đã được giao thành công`,
    text,
    html,
  };
}

export interface HydratableOrderLike {
  subtotal?: number;
  discountAmount?: number;
  voucherCode?: string | null;
  shippingFee?: number;
  total?: number;
  paymentMethod?: string;
  shippingAddress?: OrderAddressSnapshot;
  items?: ReadonlyArray<OrderItemEmailSnapshot>;
}

/** Chuyển đổi Order entity (hoặc mock/partial object) sang cấu trúc dữ liệu chuẩn cho email đơn hàng. */
export function extractOrderEmailDetails(order: HydratableOrderLike): {
  shippingAddress?: OrderAddressSnapshot;
  items: OrderItemEmailSnapshot[];
  subtotal?: number;
  discountAmount?: number;
  voucherCode?: string | null;
  shippingFee?: number;
  total?: number;
  paymentMethod?: string;
} {
  const items: OrderItemEmailSnapshot[] = Array.isArray(order.items)
    ? order.items.map((item) => ({
        skuId: item.skuId,
        productName: item.productName,
        thumbnail: item.thumbnail ?? null,
        attributes: item.attributes,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        lineTotal: item.lineTotal,
      }))
    : [];

  return {
    ...(order.shippingAddress
      ? { shippingAddress: order.shippingAddress }
      : {}),
    items,
    ...(typeof order.subtotal === 'number' ? { subtotal: order.subtotal } : {}),
    ...(typeof order.discountAmount === 'number' && order.discountAmount > 0
      ? { discountAmount: order.discountAmount }
      : {}),
    ...(order.voucherCode ? { voucherCode: order.voucherCode } : {}),
    ...(typeof order.shippingFee === 'number'
      ? { shippingFee: order.shippingFee }
      : {}),
    ...(typeof order.total === 'number' ? { total: order.total } : {}),
    ...(order.paymentMethod ? { paymentMethod: order.paymentMethod } : {}),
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
