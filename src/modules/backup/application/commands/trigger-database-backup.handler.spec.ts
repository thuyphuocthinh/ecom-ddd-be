import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BackupTriggerType, BackupStatus } from '@prisma/client';
import { TriggerDatabaseBackupHandler } from './trigger-database-backup.handler.js';
import { TriggerDatabaseBackupCommand } from './trigger-database-backup.command.js';
import { DatabaseBackup } from '../../domain/entities/database-backup.entity.js';
import { BackupErrorCodes, DomainException } from '@/core/index.js';

describe('TriggerDatabaseBackupHandler', () => {
  let handler: TriggerDatabaseBackupHandler;
  const mockBackupRepo = {
    findActiveBackup: vi.fn(),
    findHangingBackups: vi.fn(),
    save: vi.fn(),
  };
  const mockStorage = {
    driverName: 'r2',
  };
  const mockJobs = {
    enqueue: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    handler = new TriggerDatabaseBackupHandler(
      mockBackupRepo as any,
      mockStorage as any,
      mockJobs as any,
    );
  });

  it('TC-01: Kích hoạt thủ công tạo bản ghi IN_PROGRESS và enqueue job thành công', async () => {
    mockBackupRepo.findActiveBackup.mockResolvedValue(null);
    mockBackupRepo.save.mockResolvedValue(undefined);
    mockJobs.enqueue.mockResolvedValue(undefined);

    const command = new TriggerDatabaseBackupCommand(
      BackupTriggerType.MANUAL,
      'admin-001',
      'Test notes',
    );

    const result = await handler.execute(command);

    expect(result.status).toBe(BackupStatus.IN_PROGRESS);
    expect(result.filename).toContain('backup-ecom_db-');
    expect(mockBackupRepo.save).toHaveBeenCalledTimes(1);
    expect(mockJobs.enqueue).toHaveBeenCalledTimes(1);
  });

  it('TC-02: Fail-Fast 409 Conflict - Từ chối ngay nếu đang có phiên IN_PROGRESS và KHÔNG tạo rác DB', async () => {
    const existing = DatabaseBackup.create({
      filename: 'existing.dump',
      triggerType: BackupTriggerType.MANUAL,
    });
    mockBackupRepo.findActiveBackup.mockResolvedValue(existing);

    const command = new TriggerDatabaseBackupCommand(BackupTriggerType.MANUAL);

    await expect(handler.execute(command)).rejects.toMatchObject({
      code: BackupErrorCodes.ALREADY_RUNNING.code,
      status: 409,
    });

    expect(mockBackupRepo.save).not.toHaveBeenCalled();
    expect(mockJobs.enqueue).not.toHaveBeenCalled();
  });

  it('TC-03: Startup Crash Reconcile - Tự động đối soát và đánh dấu FAILED các bản ghi mồ côi khi server restart', async () => {
    const orphan1 = DatabaseBackup.create({
      filename: 'orphan1.dump',
      triggerType: BackupTriggerType.MANUAL,
    });
    const orphan2 = DatabaseBackup.create({
      filename: 'orphan2.dump',
      triggerType: BackupTriggerType.SCHEDULED,
    });

    mockBackupRepo.findHangingBackups.mockResolvedValue([orphan1, orphan2]);
    mockBackupRepo.save.mockResolvedValue(undefined);

    await handler.onApplicationBootstrap();

    expect(mockBackupRepo.findHangingBackups).toHaveBeenCalledTimes(1);
    expect(orphan1.status).toBe(BackupStatus.FAILED);
    expect(orphan1.errorMessage).toContain('interrupted by server restart');
    expect(orphan2.status).toBe(BackupStatus.FAILED);
    expect(mockBackupRepo.save).toHaveBeenCalledTimes(2);
  });
});
