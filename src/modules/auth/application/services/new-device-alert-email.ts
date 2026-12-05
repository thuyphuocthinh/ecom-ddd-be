import { renderEmail, type EmailMessage } from '@/core/index.js';

export function formatDeviceSummary(rawDeviceName: string): string {
  const ua = rawDeviceName.trim();
  if (!ua || ua === 'Unknown device') return 'Thiết bị chưa xác định';

  let browser = '';
  if (ua.includes('Edg/') || ua.includes('EdgA/') || ua.includes('EdgiOS/')) {
    browser = 'Microsoft Edge';
  } else if (ua.includes('OPR/') || ua.includes('Opera')) {
    browser = 'Opera';
  } else if (ua.includes('CriOS/') || ua.includes('Chrome/')) {
    browser = 'Chrome';
  } else if (ua.includes('FxiOS/') || ua.includes('Firefox/')) {
    browser = 'Firefox';
  } else if (ua.includes('Safari/')) {
    browser = 'Safari';
  }

  let os = '';
  if (ua.includes('iPhone') || ua.includes('iPod')) os = 'iOS';
  else if (ua.includes('iPad')) os = 'iPadOS';
  else if (ua.includes('Android')) os = 'Android';
  else if (ua.includes('Windows')) os = 'Windows';
  else if (ua.includes('Macintosh') || ua.includes('Mac OS')) os = 'macOS';
  else if (ua.includes('Linux')) os = 'Linux';

  if (browser && os) return `${browser} trên ${os}`;
  if (browser) return browser;
  if (os) return `Trình duyệt trên ${os}`;
  return ua.length > 60 ? `${ua.slice(0, 60)}…` : ua;
}

function formatAlertTimestamp(date: Date): string {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Builds the unfamiliar-device security alert email for a customer login. */
export function buildNewDeviceAlertEmail(params: {
  to: string;
  appName: string;
  storefrontUrl?: string;
  sessionId: string;
  deviceName: string;
  ipAddress: string;
  occurredAt: Date;
}): EmailMessage {
  const deviceSummary = formatDeviceSummary(params.deviceName);
  const ipText = params.ipAddress.trim() || 'Không xác định';
  const timeText = formatAlertTimestamp(params.occurredAt);

  const normalizedBaseUrl = params.storefrontUrl?.trim().replace(/\/+$/, '');
  const reviewUrl = normalizedBaseUrl
    ? `${normalizedBaseUrl}/account/profile?sessionId=${encodeURIComponent(params.sessionId)}#sessions`
    : undefined;

  const { html, text } = renderEmail({
    appName: params.appName,
    heading: 'Phát hiện đăng nhập từ thiết bị mới',
    paragraphs: [
      `Tài khoản ${params.appName} của bạn vừa đăng nhập thành công từ một thiết bị hoặc trình duyệt chưa từng tin cậy:`,
    ],
    highlight: `${deviceSummary} • IP ${ipText} • ${timeText}`,
    action: reviewUrl
      ? {
          label: 'Kiểm tra thiết bị & Đăng xuất ngay',
          url: reviewUrl,
        }
      : undefined,
    afterParagraphs: [
      'Nếu chính bạn vừa thực hiện đăng nhập này, bạn có thể yên tâm bỏ qua email này.',
      reviewUrl
        ? 'Nếu không phải bạn, hãy bấm nút phía trên để đăng xuất ngay phiên lạ đó và đổi mật khẩu tài khoản.'
        : 'Nếu không phải bạn, hãy mở mục Tài khoản → Hồ sơ → Thiết bị đã đăng nhập để đăng xuất ngay phiên lạ đó và đổi mật khẩu tài khoản.',
    ],
    reason: `Bạn nhận được email bảo mật này vì có lượt đăng nhập mới vào tài khoản ${params.appName} của bạn.`,
  });

  return {
    to: params.to,
    subject: `[${params.appName}] Cảnh báo đăng nhập từ thiết bị mới`,
    text,
    html,
  };
}
