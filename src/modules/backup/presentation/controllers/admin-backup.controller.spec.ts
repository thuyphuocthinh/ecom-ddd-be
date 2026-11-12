import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdminBackupController } from './admin-backup.controller.js';

describe('AdminBackupController', () => {
  let controller: AdminBackupController;
  const mockCommandBus = { execute: vi.fn() };
  const mockQueryBus = { execute: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    controller = new AdminBackupController(
      mockCommandBus as any,
      mockQueryBus as any,
    );
  });

  it('POST /: Trả về 202 Accepted và trigger command', async () => {
    mockCommandBus.execute.mockResolvedValue({
      backupId: 'bck-001',
      filename: 'backup.dump',
      status: 'IN_PROGRESS',
    });

    const user = { id: 'admin-1', role: 'ADMIN', ver: 1, sid: 'session-1' };
    const result = await controller.triggerBackup(user as any, {
      notes: 'Test',
    });

    expect(result.backupId).toBe('bck-001');
    expect(mockCommandBus.execute).toHaveBeenCalledTimes(1);
  });

  it('GET /:id/download-url: Trả về JSON chứa downloadUrl và thời hạn', async () => {
    mockQueryBus.execute.mockResolvedValue({
      downloadUrl:
        'https://r2.cloudflarestorage.com/backups/dump.dump?token=abc',
      filename: 'dump.dump',
      fileSizeBytes: 1024n,
    });

    const mockReq = {
      headers: { authorization: 'Bearer admin-token-123' },
    } as any;
    const result = await controller.getDownloadUrl('bck-001', mockReq);

    expect(result.downloadUrl).toContain('https://r2.cloudflarestorage.com');
    expect(result.expiresInSeconds).toBe(900);
    expect(result.fileSizeBytes).toBe('1024');
  });

  it('GET /:id/download-url: fallback sang local URL có token khi downloadUrl rỗng', async () => {
    mockQueryBus.execute.mockResolvedValue({
      downloadUrl: undefined,
      filename: 'dump.dump',
      fileSizeBytes: 2048n,
    });

    const mockReq = {
      headers: { authorization: 'Bearer admin-token-123' },
    } as any;
    const result = await controller.getDownloadUrl('bck-001', mockReq);

    expect(result.downloadUrl).toBe(
      '/api/v1/admin/backups/bck-001/file?token=admin-token-123',
    );
    expect(result.fileSizeBytes).toBe('2048');
  });
});
