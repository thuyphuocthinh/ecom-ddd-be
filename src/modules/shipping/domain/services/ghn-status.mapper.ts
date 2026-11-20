import { ShipmentStatus } from '../enums/shipment-status.enum.js';

export class GhnStatusMapper {
  private static readonly MAP: Record<string, ShipmentStatus> = {
    ready_to_pick: ShipmentStatus.READY_TO_PICK,
    picking: ShipmentStatus.PICKING,
    delivering: ShipmentStatus.DELIVERING,
    delivered: ShipmentStatus.DELIVERED,
    cancel: ShipmentStatus.CANCELLED,
    return: ShipmentStatus.RETURNED,
  };

  /**
   * Ánh xạ chuỗi trạng thái từ webhook GHN sang Enum ShipmentStatus nội bộ.
   * Trả về null nếu trạng thái không được hỗ trợ để handler chủ động bỏ qua.
   */
  static toDomainStatus(carrierStatus: string): ShipmentStatus | null {
    if (!carrierStatus) return null;
    return this.MAP[carrierStatus.toLowerCase().trim()] ?? null;
  }
}
