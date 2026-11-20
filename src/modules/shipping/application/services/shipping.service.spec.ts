import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { ShippingService } from './shipping.service.js';
import type { IShippingGateway } from '../../domain/gateways/shipping-gateway.interface.js';
import {
  ShipmentStatus,
  ShippingCarrier,
  ShippingDomainException,
} from '../../domain/index.js';
import type { CreateShipmentInput } from '../dtos/create-shipment.dto.js';

describe('ShippingService', () => {
  let service: ShippingService;
  let mockPrisma: any;
  let mockGateway: Partial<IShippingGateway>;
  let mockConfig: ConfigService;
  let mockCache: any;

  beforeEach(() => {
    mockPrisma = {
      carrierLocationMapping: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
      },
      ward: {
        findUnique: vi.fn(),
      },
      address: {
        findFirst: vi.fn(),
      },
      shipment: {
        upsert: vi.fn(),
      },
    };

    mockGateway = {
      carrier: ShippingCarrier.GHN,
      calculateFee: vi.fn().mockResolvedValue(32000),
      createShippingOrder: vi.fn(),
      getPrintToken: vi.fn(),
    };

    mockConfig = new ConfigService({
      GHN_DEFAULT_TO_DISTRICT_ID: 1454,
      GHN_DEFAULT_TO_WARD_CODE: '21012',
    });

    mockCache = {
      getOrSet: vi.fn().mockImplementation((key, fetcher) => fetcher()),
    };

    service = new ShippingService(
      mockPrisma,
      mockGateway as IShippingGateway,
      mockConfig,
      mockCache,
    );
  });

  describe('resolveCarrierLocation', () => {
    it('1. Trả về đúng mã bưu cục nếu tìm thấy mapping chính xác', async () => {
      mockPrisma.carrierLocationMapping.findUnique.mockResolvedValueOnce({
        carrierDistrictId: '1442',
        carrierWardCode: '20101',
      });

      const res = await service.resolveCarrierLocation(
        '26740',
        ShippingCarrier.GHN,
      );
      expect(res).toEqual({ districtId: 1442, wardCode: '20101' });
    });

    it('2. Fallback theo bưu cục tỉnh nếu xã/phường chưa có mapping', async () => {
      mockPrisma.carrierLocationMapping.findUnique.mockResolvedValueOnce(null);
      mockPrisma.ward.findUnique.mockResolvedValueOnce({ provinceCode: '79' });
      mockPrisma.carrierLocationMapping.findFirst.mockResolvedValueOnce({
        carrierDistrictId: '1454',
        carrierWardCode: '21012',
      });

      const res = await service.resolveCarrierLocation(
        '99999',
        ShippingCarrier.GHN,
      );
      expect(res).toEqual({ districtId: 1454, wardCode: '21012' });
    });

    it('3. Fallback mặc định Sandbox nếu không có bất kỳ mapping nào', async () => {
      mockPrisma.carrierLocationMapping.findUnique.mockResolvedValueOnce(null);
      mockPrisma.ward.findUnique.mockResolvedValueOnce(null);

      const res = await service.resolveCarrierLocation(
        'unknown',
        ShippingCarrier.GHN,
      );
      expect(res).toEqual({ districtId: 1454, wardCode: '21012' });
    });
  });

  describe('estimateFeeForUser', () => {
    it('tính phí thành công khi truyền wardCode trực tiếp', async () => {
      mockPrisma.carrierLocationMapping.findUnique.mockResolvedValueOnce({
        carrierDistrictId: '1442',
        carrierWardCode: '20101',
      });

      const res = await service.estimateFeeForUser({
        userId: 'user-1',
        wardCode: '26740',
      });

      expect(res.shippingFee).toBe(32000);
      expect(mockGateway.calculateFee).toHaveBeenCalledWith({
        toDistrictId: 1442,
        toWardCode: '20101',
        weightInGrams: 500,
      });
    });

    it('tính phí thành công khi truyền addressId từ sổ địa chỉ', async () => {
      mockPrisma.address.findFirst.mockResolvedValueOnce({
        wardCode: '26740',
      });
      mockPrisma.carrierLocationMapping.findUnique.mockResolvedValueOnce({
        carrierDistrictId: '1442',
        carrierWardCode: '20101',
      });

      const res = await service.estimateFeeForUser({
        userId: 'user-1',
        addressId: 'addr-123',
      });

      expect(res.shippingFee).toBe(32000);
    });

    it('báo lỗi ShippingDomainException nếu addressId không tồn tại', async () => {
      mockPrisma.address.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.estimateFeeForUser({
          userId: 'user-1',
          addressId: 'non-existing',
        }),
      ).rejects.toThrow(ShippingDomainException);
    });

    it('báo lỗi ShippingDomainException nếu không truyền cả addressId lẫn wardCode', async () => {
      await expect(
        service.estimateFeeForUser({
          userId: 'user-1',
        }),
      ).rejects.toThrow(ShippingDomainException);
    });

    it('sử dụng TieredCacheService getOrSet khi tính cước', async () => {
      mockPrisma.carrierLocationMapping.findUnique.mockResolvedValueOnce({
        carrierDistrictId: '1442',
        carrierWardCode: '20101',
      });

      const res = await service.estimateFeeForUser({
        userId: 'user-1',
        wardCode: '20101',
        weightInGrams: 800,
      });

      expect(res.shippingFee).toBe(32000);
      expect(mockCache.getOrSet).toHaveBeenCalled();
    });
  });

  describe('createShipment', () => {
    const input: CreateShipmentInput = {
      orderId: 'ord-123',
      carrier: ShippingCarrier.GHN,
      codAmount: 500000,
      address: {
        recipientName: 'Nguyen Van A',
        phone: '0901234567',
        street: '123 Le Loi',
        wardName: 'Ben Nghe',
        provinceName: 'TP. Ho Chi Minh',
        wardCode: '20101',
      },
      items: [
        {
          skuId: 'sku-1',
          productName: 'Ao thun',
          quantity: 2,
          unitPrice: 250000,
        },
      ],
      parcel: {
        weightInGrams: 800,
        requiredNote: 'CHOXEMHANGKHONGTHU',
      },
    };

    it('tạo shipment và gọi gateway khi DTO hợp lệ', async () => {
      (mockGateway.createShippingOrder as any).mockResolvedValueOnce({
        carrier: 'GHN',
        trackingCode: 'GHN123456',
        totalFee: 32000,
        expectedDeliveryDate: new Date('2026-11-25'),
      });
      (mockGateway.getPrintToken as any).mockResolvedValueOnce('token-a5-xyz');
      mockPrisma.shipment.upsert.mockResolvedValueOnce({
        id: 'ship-1',
        trackingCode: 'GHN123456',
        status: ShipmentStatus.READY_TO_PICK,
      });

      const shipment = await service.createShipment(input);

      expect(mockGateway.createShippingOrder).toHaveBeenCalledWith(
        expect.objectContaining({
          toDistrictId: 1454,
          toWardCode: '21012',
          weightInGrams: 800,
          codAmount: 500000,
        }),
      );
      expect(mockGateway.getPrintToken).toHaveBeenCalledWith(['GHN123456']);
      expect(mockPrisma.shipment.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { orderId: 'ord-123' },
          create: expect.objectContaining({
            carrier: ShippingCarrier.GHN,
            status: ShipmentStatus.READY_TO_PICK,
            trackingCode: 'GHN123456',
          }),
        }),
      );
    });

    it('ném lỗi trực tiếp nếu Gateway thất bại (không nuốt lỗi bằng fake trackingCode)', async () => {
      (mockGateway.createShippingOrder as any).mockRejectedValueOnce(
        new Error('Ví GHN không đủ số dư'),
      );

      await expect(service.createShipment(input)).rejects.toThrow(
        'Ví GHN không đủ số dư',
      );
      expect(mockPrisma.shipment.upsert).not.toHaveBeenCalled();
    });
  });
});
