import { SetMetadata } from '@nestjs/common';

export const TIMEOUT_KEY = 'custom_request_timeout';
export const SKIP_TIMEOUT_KEY = 'skip_request_timeout';

/**
 * Đặt thời gian timeout riêng cho một handler hoặc controller (tính bằng milliseconds).
 * @example @SetTimeout(30_000) // 30 giây
 */
export const SetTimeout = (ms: number) => SetMetadata(TIMEOUT_KEY, ms);

/**
 * Bỏ qua Request Timeout hoàn toàn (dành cho Server-Sent Events, stream file lớn).
 * @example @SkipTimeout()
 */
export const SkipTimeout = () => SetMetadata(SKIP_TIMEOUT_KEY, true);
