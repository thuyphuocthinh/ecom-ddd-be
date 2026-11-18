import { SetMetadata, applyDecorators } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';

export const IDEMPOTENT_KEY = 'idempotent';

export interface IdempotentOptions {
  /**
   * Scope phân cấp định danh nghiệp vụ (VD: 'admin:catalog:product' hoặc 'orders:checkout').
   * Nếu bỏ trống, Interceptor sẽ tự động fallback về `${method}:${routePath}`.
   */
  scope?: string;

  /**
   * Có tự động cô lập key theo ID của người dùng đang đăng nhập (req.user.id) hay không.
   * Mặc định: true (đảm bảo không bao giờ bị đụng độ key giữa 2 user khác nhau).
   */
  isolateByUser?: boolean;

  /**
   * Bắt buộc client phải gửi header Idempotency-Key hay không.
   * Mặc định: false (nếu client không gửi header thì request chạy bình thường).
   */
  required?: boolean;
}

/**
 * Đánh dấu một route cần bảo vệ chống trùng lặp request (Idempotency).
 * Tự động tích hợp tài liệu OpenAPI Swagger cho Header 'Idempotency-Key'.
 */
export function Idempotent(options: IdempotentOptions = {}): MethodDecorator {
  return applyDecorators(
    SetMetadata(IDEMPOTENT_KEY, options),
    ApiHeader({
      name: 'Idempotency-Key',
      required: options.required ?? false,
      description:
        'Client-generated idempotency key (UUID hoặc chuỗi 8-128 ký tự). Gửi lại cùng key sẽ nhận kết quả phản hồi đã lưu thay vì tạo trùng lặp.',
    }),
  );
}
