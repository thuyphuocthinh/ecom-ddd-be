import { describe, it, expect } from 'vitest';
import { GhnStatusMapper } from './ghn-status.mapper.js';
import { ShipmentStatus } from '../enums/shipment-status.enum.js';

describe('GhnStatusMapper', () => {
  it('ánh xạ đúng các chuỗi trạng thái từ GHN sang ShipmentStatus', () => {
    expect(GhnStatusMapper.toDomainStatus('ready_to_pick')).toBe(
      ShipmentStatus.READY_TO_PICK,
    );
    expect(GhnStatusMapper.toDomainStatus('picking')).toBe(
      ShipmentStatus.PICKING,
    );
    expect(GhnStatusMapper.toDomainStatus('delivering')).toBe(
      ShipmentStatus.DELIVERING,
    );
    expect(GhnStatusMapper.toDomainStatus('delivered')).toBe(
      ShipmentStatus.DELIVERED,
    );
    expect(GhnStatusMapper.toDomainStatus('cancel')).toBe(
      ShipmentStatus.CANCELLED,
    );
    expect(GhnStatusMapper.toDomainStatus('return')).toBe(
      ShipmentStatus.RETURNED,
    );
  });

  it('xử lý case insensitive và khoảng trắng thừa', () => {
    expect(GhnStatusMapper.toDomainStatus(' DELIVERED ')).toBe(
      ShipmentStatus.DELIVERED,
    );
    expect(GhnStatusMapper.toDomainStatus('Picking')).toBe(
      ShipmentStatus.PICKING,
    );
  });

  it('trả về null khi trạng thái không tồn tại hoặc rỗng', () => {
    expect(GhnStatusMapper.toDomainStatus('')).toBeNull();
    expect(GhnStatusMapper.toDomainStatus('unknown_status_xyz')).toBeNull();
  });
});
