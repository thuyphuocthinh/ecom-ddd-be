import { renderEmail, type EmailMessage } from '@/core/index.js';

/** Tells the owner a Facebook account was just linked to their account. */
export function buildFacebookLinkedEmail(params: {
  to: string;
  appName: string;
}): EmailMessage {
  const { to, appName } = params;

  const { html, text } = renderEmail({
    appName,
    heading: 'Tài khoản Facebook đã được liên kết',
    paragraphs: [
      `Một tài khoản Facebook vừa được liên kết với tài khoản ${appName} của bạn. Từ giờ bạn có thể đăng nhập bằng Facebook.`,
      'Nếu chính bạn đã làm việc này thì bạn không cần làm gì thêm.',
      'Nếu không phải bạn, hãy đổi mật khẩu ngay và hủy liên kết Facebook trong phần cài đặt tài khoản.',
    ],
    reason: `Bạn nhận được email này vì có người đăng nhập vào tài khoản ${appName} gắn với địa chỉ này bằng Facebook lần đầu tiên.`,
  });

  return {
    to,
    subject: `Facebook đã được liên kết với tài khoản ${appName} của bạn`,
    text,
    html,
  };
}
