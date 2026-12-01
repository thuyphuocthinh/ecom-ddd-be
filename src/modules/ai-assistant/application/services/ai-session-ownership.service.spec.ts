import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AiAssistantErrorCodes, RedisService } from '@/core/index.js';
import { AiSessionOwnershipService } from './ai-session-ownership.service.js';

const EXPECTED_TTL_SECONDS = 30 * 24 * 60 * 60;

describe('AiSessionOwnershipService', () => {
  let redis: {
    get: ReturnType<typeof vi.fn>;
    setNx: ReturnType<typeof vi.fn>;
  };
  let service: AiSessionOwnershipService;

  beforeEach(() => {
    redis = {
      get: vi.fn(),
      setNx: vi.fn().mockResolvedValue(true),
    };
    service = new AiSessionOwnershipService(redis as unknown as RedisService);
  });

  describe('assertOwner', () => {
    it('passes when Redis owner matches userId', async () => {
      redis.get.mockResolvedValue('user-1');

      await expect(
        service.assertOwner('sess-1', 'user-1'),
      ).resolves.toBeUndefined();
      expect(redis.get).toHaveBeenCalledWith('ai:session-owner:sess-1');
    });

    it('throws AI-008 SESSION_FORBIDDEN when session has no recorded owner', async () => {
      redis.get.mockResolvedValue(null);

      await expect(
        service.assertOwner('sess-missing', 'user-1'),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_FORBIDDEN.code,
        status: AiAssistantErrorCodes.SESSION_FORBIDDEN.status,
      });
    });

    it('throws AI-008 SESSION_FORBIDDEN when session belongs to another user (IDOR prevention)', async () => {
      redis.get.mockResolvedValue('victim-user');

      await expect(
        service.assertOwner('sess-1', 'attacker-user'),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_FORBIDDEN.code,
      });
    });
  });

  describe('claimIfUnownedOrVerify', () => {
    it('atomically claims unowned sessionId via SET NX with 30-day TTL', async () => {
      redis.setNx.mockResolvedValue(true);

      await service.claimIfUnownedOrVerify('sess-new', 'user-1');

      expect(redis.setNx).toHaveBeenCalledWith(
        'ai:session-owner:sess-new',
        'user-1',
        EXPECTED_TTL_SECONDS,
      );
      expect(redis.get).not.toHaveBeenCalled();
    });

    it('passes when SET NX fails because session is already owned by same user', async () => {
      redis.setNx.mockResolvedValue(false);
      redis.get.mockResolvedValue('user-1');

      await service.claimIfUnownedOrVerify('sess-1', 'user-1');

      expect(redis.get).toHaveBeenCalledWith('ai:session-owner:sess-1');
    });

    it('throws AI-008 SESSION_FORBIDDEN when SET NX loses race or session belongs to another owner', async () => {
      redis.setNx.mockResolvedValue(false);
      redis.get.mockResolvedValue('guest:client-a');

      await expect(
        service.claimIfUnownedOrVerify('sess-1', 'user-2'),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_FORBIDDEN.code,
      });
    });
  });

  describe('bindSessionOwner', () => {
    it('binds session owner via SET NX in Redis with 30-day TTL', async () => {
      await service.bindSessionOwner('sess-abc', 'user-9');

      expect(redis.setNx).toHaveBeenCalledWith(
        'ai:session-owner:sess-abc',
        'user-9',
        EXPECTED_TTL_SECONDS,
      );
    });

    it('skips binding when sessionId or userId is blank', async () => {
      await service.bindSessionOwner('   ', 'user-1');
      await service.bindSessionOwner('sess-1', '');

      expect(redis.setNx).not.toHaveBeenCalled();
    });

    it('swallows Redis errors gracefully so active SSE streams are not broken', async () => {
      redis.setNx.mockRejectedValue(new Error('Redis down'));

      await expect(
        service.bindSessionOwner('sess-1', 'user-1'),
      ).resolves.toBeUndefined();
    });
  });
});
