import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BackupTriggerType, BackupStatus } from '@prisma/client';
import { DeleteDatabaseBackupHandler } from './delete-database-backup.handler.js';
import { DeleteDatabaseBackupCommand } from './delete-database-backup.command.js';
import { DatabaseBackup } from '../../domain/entities/database-backup.entity.js';
import { BackupErrorCodes } from '@/core/index.js';

describe('DeleteDatabaseBackupHandler', () => {
  let handler: DeleteDatabaseBackupHandler;
  const mockBackupRepo = {
    findById: vi.fn(),
    delete: vi.fn(),
  };
  const mockStorage = {
    delete: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    handler = new DeleteDatabaseBackupHandler(
      mockBackupRepo as any,
      mockStorage as any,
    );
  });

  it('TC-06: Xóa tệp vật lý trên Storage và xóa bản ghi trong CSDL', async () => {
    const backup = DatabaseBackup.reconstruct(
      {
        filename: 'delete-me.dump',
        fileSizeBytes: 1024n,
        checksum: 'sha-mock',
        status: BackupStatus.COMPLETED,
        triggerType: BackupTriggerType.MANUAL,
        storageDriver: 'r2',
        storageKey: 'backups/delete-me.dump',
        errorMessage: null,
        createdById: null,
        notes: null,
      },
      'bck-del-1',
    );

    mockBackupRepo.findById.mockResolvedValue(backup);
    mockStorage.delete.mockResolvedValue(undefined);
    mockBackupRepo.delete.mockResolvedValue(undefined);

    await handler.execute(new DeleteDatabaseBackupCommand(backup.id));

    expect(mockStorage.delete).toHaveBeenCalledWith('backups/delete-me.dump');
    expect(mockBackupRepo.delete).toHaveBeenCalledWith(backup.id);
  });

  it('TC-07: Ném 404 NOT_FOUND nếu bản sao lưu không tồn tại', async () => {
    mockBackupRepo.findById.mockResolvedValue(null);

    await expect(
      handler.execute(new DeleteDatabaseBackupCommand('non-existent')),
    ).rejects.toMatchObject({
      code: BackupErrorCodes.NOT_FOUND.code,
      status: 404,
    });

    expect(mockStorage.delete).not.toHaveBeenCalled();
    expect(mockBackupRepo.delete).not.toHaveBeenCalled();
  });
});
