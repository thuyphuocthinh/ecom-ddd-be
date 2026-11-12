import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BackupTriggerType, BackupStatus } from '@prisma/client';
import { DatabaseBackupJobHandler } from './database-backup.job.js';
import { DatabaseBackup } from '../../domain/entities/database-backup.entity.js';

describe('DatabaseBackupJobHandler', () => {
  let jobHandler: DatabaseBackupJobHandler;
  const mockJobs = { register: vi.fn() };
  const mockBackupRepo = {
    findById: vi.fn(),
    save: vi.fn(),
  };
  const mockDumpExecutor = {
    executeDump: vi.fn(),
    abortCurrentDump: vi.fn(),
  };
  const mockStorage = {
    upload: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    jobHandler = new DatabaseBackupJobHandler(
      mockJobs as any,
      mockBackupRepo as any,
      mockDumpExecutor as any,
      mockStorage as any,
    );
  });

  it('TC-04: Worker chạy trích xuất và upload thành công, cập nhật COMPLETED và checksum', async () => {
    const backup = DatabaseBackup.create({
      filename: 'test.dump',
      triggerType: BackupTriggerType.MANUAL,
    });
    mockBackupRepo.findById.mockResolvedValue(backup);
    mockDumpExecutor.executeDump.mockResolvedValue({
      tempFilePath: '/tmp/test.dump',
      fileSizeBytes: 2048n,
      checksum: 'sha256-mocked-hash',
    });
    mockStorage.upload.mockResolvedValue({
      storageDriver: 'r2',
      storageKey: 'backups/test.dump',
    });
    mockBackupRepo.save.mockResolvedValue(undefined);

    await jobHandler.handle({ backupId: backup.id });

    expect(backup.status).toBe(BackupStatus.COMPLETED);
    expect(backup.checksum).toBe('sha256-mocked-hash');
    expect(backup.fileSizeBytes).toBe(2048n);
    expect(backup.storageKey).toBe('backups/test.dump');
    expect(backup.completedAt).toBeInstanceOf(Date);
    expect(mockBackupRepo.save).toHaveBeenCalledTimes(1);
  });

  it('TC-05: Worker gặp lỗi thực thi (Docker hỏng/S3 lỗi), đánh dấu FAILED kèm lý do', async () => {
    const backup = DatabaseBackup.create({
      filename: 'test.dump',
      triggerType: BackupTriggerType.MANUAL,
    });
    mockBackupRepo.findById.mockResolvedValue(backup);
    mockDumpExecutor.executeDump.mockRejectedValue(
      new Error('pg_dump connection timeout'),
    );
    mockBackupRepo.save.mockResolvedValue(undefined);

    await jobHandler.handle({ backupId: backup.id });

    expect(backup.status).toBe(BackupStatus.FAILED);
    expect(backup.errorMessage).toBe('pg_dump connection timeout');
    expect(mockBackupRepo.save).toHaveBeenCalledTimes(1);
  });
});
