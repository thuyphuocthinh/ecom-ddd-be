import { describe, it, expect, vi } from 'vitest';
import { createBackupStorage } from './backup-storage.factory.js';

describe('BackupStorageFactory', () => {
  it('TC-08: Trả về CloudflareR2BackupStorageService khi BACKUP_STORAGE_DRIVER=r2', () => {
    const mockConfig = {
      get: vi.fn().mockReturnValue('r2'),
    };
    const mockLocal = { driverName: 'local' };
    const mockR2 = { driverName: 'r2' };

    const storage = createBackupStorage(
      mockConfig as any,
      mockLocal as any,
      mockR2 as any,
    );
    expect(storage.driverName).toBe('r2');
  });

  it('TC-08: Trả về LocalBackupStorageService khi BACKUP_STORAGE_DRIVER=local', () => {
    const mockConfig = {
      get: vi.fn().mockReturnValue('local'),
    };
    const mockLocal = { driverName: 'local' };
    const mockR2 = { driverName: 'r2' };

    const storage = createBackupStorage(
      mockConfig as any,
      mockLocal as any,
      mockR2 as any,
    );
    expect(storage.driverName).toBe('local');
  });
});
