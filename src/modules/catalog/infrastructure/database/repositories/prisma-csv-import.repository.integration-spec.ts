import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService, snowflake } from '@/core/index.js';
import { PrismaCsvImportRepository } from './prisma-csv-import.repository.js';
import { CsvImport } from '../../../domain/entities/csv-import.entity.js';
import {
  ImportResourceType,
  ImportStatus,
  OnRowErrorPolicy,
} from '@prisma/client';

describe('PrismaCsvImportRepository (Integration)', () => {
  let repository: PrismaCsvImportRepository;
  let prisma: PrismaService;

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [PrismaCsvImportRepository, PrismaService],
    }).compile();

    repository = module.get<PrismaCsvImportRepository>(
      PrismaCsvImportRepository,
    );
    prisma = module.get<PrismaService>(PrismaService);
  });

  beforeEach(async () => {
    await prisma.csvImport.deleteMany();
    await prisma.voucher.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should save and find CsvImport entity', async () => {
    const importId = snowflake.nextId();
    const entity = CsvImport.create(
      {
        adminId: 'admin_test_1',
        resourceType: ImportResourceType.VOUCHER,
        filename: 'vouchers.csv',
        storagePath: '/tmp/vouchers.csv',
        onRowError: OnRowErrorPolicy.SKIP_ROW,
      },
      importId,
    );

    await repository.save(entity);

    const loaded = await repository.findById(importId);
    expect(loaded).not.toBeNull();
    expect(loaded!.id).toBe(importId);
    expect(loaded!.adminId).toBe('admin_test_1');
    expect(loaded!.resourceType).toBe(ImportResourceType.VOUCHER);
    expect(loaded!.status).toBe(ImportStatus.QUEUED);
    expect(loaded!.checkpointRow).toBe(0);
  });

  it('should commit batch transaction atomically and advance checkpointRow', async () => {
    const importId = snowflake.nextId();
    const entity = CsvImport.create(
      {
        adminId: 'admin_test_1',
        resourceType: ImportResourceType.VOUCHER,
        filename: 'vouchers.csv',
        storagePath: '/tmp/vouchers.csv',
        onRowError: OnRowErrorPolicy.SKIP_ROW,
      },
      importId,
    );
    entity.startProcessing();
    await repository.save(entity);

    // Commit batch 1: 500 rows, checkpoint 500
    const result = await repository.commitBatchTransaction(
      entity,
      500,
      async (tx) => {
        // Insert a test voucher in transaction
        await tx.voucher.create({
          data: {
            id: snowflake.nextId(),
            code: 'TX_VOUCHER_1',
            name: 'Voucher in tx',
            type: 'FIXED_AMOUNT',
            value: 50000,
            totalLimit: 100,
            startsAt: new Date(),
            endsAt: new Date(Date.now() + 86400000),
          },
        });
        return {
          processedCount: 500,
          importedCount: 500,
          errorCount: 0,
          errors: [],
        };
      },
    );

    expect(result.importedCount).toBe(500);

    const reloaded = await repository.findById(importId);
    expect(reloaded!.checkpointRow).toBe(500);
    expect(reloaded!.importedRows).toBe(500);
    expect(reloaded!.processedRows).toBe(500);

    // Verify voucher exists in DB
    const voucherInDb = await prisma.voucher.findUnique({
      where: { code: 'TX_VOUCHER_1' },
    });
    expect(voucherInDb).not.toBeNull();
  });

  it('should rollback transaction and NOT advance checkpoint if batch execution throws', async () => {
    const importId = snowflake.nextId();
    const entity = CsvImport.create(
      {
        adminId: 'admin_test_1',
        resourceType: ImportResourceType.VOUCHER,
        filename: 'vouchers.csv',
        storagePath: '/tmp/vouchers.csv',
        onRowError: OnRowErrorPolicy.REJECT_FILE,
      },
      importId,
    );
    entity.startProcessing();
    await repository.save(entity);

    await expect(
      repository.commitBatchTransaction(entity, 500, async (tx) => {
        await tx.voucher.create({
          data: {
            id: snowflake.nextId(),
            code: 'ROLLBACK_VOUCHER',
            name: 'Should be rolled back',
            type: 'FIXED_AMOUNT',
            value: 50000,
            totalLimit: 100,
            startsAt: new Date(),
            endsAt: new Date(Date.now() + 86400000),
          },
        });
        throw new Error('Simulated failure during batch transaction');
      }),
    ).rejects.toThrow('Simulated failure during batch transaction');

    // Verify rollback: checkpoint remains 0, voucher not created
    const reloaded = await repository.findById(importId);
    expect(reloaded!.checkpointRow).toBe(0);
    expect(reloaded!.importedRows).toBe(0);

    const voucherInDb = await prisma.voucher.findUnique({
      where: { code: 'ROLLBACK_VOUCHER' },
    });
    expect(voucherInDb).toBeNull();
  });

  it('should detect and abort zombie worker when version conflict occurs (fencing token)', async () => {
    const importId = snowflake.nextId();
    const worker1Entity = CsvImport.create(
      {
        adminId: 'admin_test_1',
        resourceType: ImportResourceType.VOUCHER,
        filename: 'vouchers.csv',
        storagePath: '/tmp/vouchers.csv',
        onRowError: OnRowErrorPolicy.SKIP_ROW,
      },
      importId,
    );
    worker1Entity.startProcessing();
    await repository.save(worker1Entity);

    // Initial version is 0.
    expect(worker1Entity.version).toBe(0);

    // Giả lập Worker 2 đã chạy retry trước và commit thành công lên version 2, checkpoint 1000
    await prisma.csvImport.update({
      where: { id: importId },
      data: {
        version: 2,
        checkpointRow: 1000,
        importedRows: 1000,
        processedRows: 1000,
      },
    });

    // Worker 1 (Zombie worker) thức dậy và cố commit batch cũ với version 0
    await expect(
      repository.commitBatchTransaction(worker1Entity, 500, async (tx) => {
        await tx.voucher.create({
          data: {
            id: snowflake.nextId(),
            code: 'ZOMBIE_VOUCHER',
            name: 'Zombie should be blocked',
            type: 'FIXED_AMOUNT',
            value: 10000,
            totalLimit: 50,
            startsAt: new Date(),
            endsAt: new Date(Date.now() + 86400000),
          },
        });
        return {
          processedCount: 500,
          importedCount: 500,
          errorCount: 0,
          errors: [],
        };
      }),
    ).rejects.toThrow(/Zombie worker detected/);

    // Xác nhận Worker 2 vẫn giữ nguyên trạng thái trong DB: version = 2, checkpointRow = 1000
    const reloaded = await repository.findById(importId);
    expect(reloaded!.version).toBe(2);
    expect(reloaded!.checkpointRow).toBe(1000);
    expect(reloaded!.importedRows).toBe(1000);

    // Xác nhận bản ghi của Zombie worker bị rollback hoàn toàn
    const zombieVoucher = await prisma.voucher.findUnique({
      where: { code: 'ZOMBIE_VOUCHER' },
    });
    expect(zombieVoucher).toBeNull();
  });
});
