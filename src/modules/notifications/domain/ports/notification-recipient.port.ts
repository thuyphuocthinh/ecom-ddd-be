import type { Permission } from '@/core/index.js';

export interface INotificationRecipientPort {
  /** Tìm tất cả staff ACTIVE có quyền `permission` (khớp 100% logic PermissionsGuard). */
  findActiveStaffIdsByPermission(permission: Permission): Promise<string[]>;

  /** Tra cứu `userId` chủ đơn hàng cho các sự kiện `payment.*`. */
  findOrderOwnerId(orderId: string): Promise<string | null>;

  /** Quét danh sách `userId` khách hàng ACTIVE theo keyset `id > afterUserId ORDER BY id ASC`. */
  listActiveCustomerIdsBatch(params: {
    afterUserId: string | null;
    limit: number;
  }): Promise<string[]>;

  /**
   * Ghi nhận event đã xử lý vào `InboxMessage` (`ON CONFLICT DO NOTHING`).
   * Trả về `true` nếu đây là lần đầu tiên thấy `(source, messageId)`, `false` nếu bị lặp.
   */
  claimInboxMessage(source: string, messageId: string): Promise<boolean>;

  /** Hoàn tác claim khi xử lý/enqueue thất bại để broker có thể retry an toàn. */
  releaseInboxMessage(source: string, messageId: string): Promise<void>;
}

export const NOTIFICATION_RECIPIENT_PORT = Symbol(
  'NOTIFICATION_RECIPIENT_PORT',
);
