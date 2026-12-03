import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AiAssistantErrorCodes, CACHE, RedisService } from '@/core/index.js';
import {
  AiChatScope,
  type IAiChatSessionRepository,
} from '../../domain/types/ai-chat-session.types.js';
import { AiSessionOwnershipService } from './ai-session-ownership.service.js';

const EXPECTED_TTL_SECONDS = CACHE.AI.SETTINGS.SESSION_OWNER_TTL;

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
      expect(redis.get).toHaveBeenCalledWith(
        CACHE.AI.KEYS.SESSION_OWNER('GUEST', 'sess-1'),
      );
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
        CACHE.AI.KEYS.SESSION_OWNER('GUEST', 'sess-new'),
        'user-1',
        EXPECTED_TTL_SECONDS,
      );
      expect(redis.get).not.toHaveBeenCalled();
    });

    it('passes when SET NX fails because session is already owned by same user', async () => {
      redis.setNx.mockResolvedValue(false);
      redis.get.mockResolvedValue('user-1');

      await service.claimIfUnownedOrVerify('sess-1', 'user-1');

      expect(redis.get).toHaveBeenCalledWith(
        CACHE.AI.KEYS.SESSION_OWNER('GUEST', 'sess-1'),
      );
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
        CACHE.AI.KEYS.SESSION_OWNER('GUEST', 'sess-abc'),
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

  describe('PostgreSQL durable fallback when Redis misses', () => {
    let repo: { findOwnerById: ReturnType<typeof vi.fn> };
    let durableService: AiSessionOwnershipService;

    beforeEach(() => {
      repo = {
        findOwnerById: vi.fn(),
      };
      durableService = new AiSessionOwnershipService(
        redis as unknown as RedisService,
        repo as unknown as IAiChatSessionRepository,
      );
    });

    it('falls back to DB on Redis miss, allows matching owner & scope, and re-warms Redis', async () => {
      redis.get.mockResolvedValue(null);
      repo.findOwnerById.mockResolvedValue({
        id: 'sess-old',
        userId: 'user-1',
        scope: AiChatScope.CUSTOMER,
      });

      await expect(
        durableService.assertOwner('sess-old', 'user-1', AiChatScope.CUSTOMER),
      ).resolves.toBeUndefined();

      expect(redis.setNx).toHaveBeenCalledWith(
        CACHE.AI.KEYS.SESSION_OWNER(AiChatScope.CUSTOMER, 'sess-old'),
        'user-1',
        EXPECTED_TTL_SECONDS,
      );
    });

    it('rejects cross-scope access even for the same userId on DB fallback', async () => {
      redis.get.mockResolvedValue(null);
      repo.findOwnerById.mockResolvedValue({
        id: 'sess-admin',
        userId: 'dual-user',
        scope: AiChatScope.ADMIN,
      });

      await expect(
        durableService.assertOwner(
          'sess-admin',
          'dual-user',
          AiChatScope.CUSTOMER,
        ),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_FORBIDDEN.code,
      });
    });

    it('prevents session hijacking in claimIfUnownedOrVerify after Redis flush', async () => {
      redis.get.mockResolvedValue(null);
      repo.findOwnerById.mockResolvedValue({
        id: 'sess-victim',
        userId: 'victim-1',
        scope: AiChatScope.CUSTOMER,
      });

      await expect(
        durableService.claimIfUnownedOrVerify(
          'sess-victim',
          'attacker-2',
          AiChatScope.CUSTOMER,
        ),
      ).rejects.toMatchObject({
        code: AiAssistantErrorCodes.SESSION_FORBIDDEN.code,
      });
      // Cache re-warmed with victim-1, never attacker-2
      expect(redis.setNx).toHaveBeenCalledWith(
        CACHE.AI.KEYS.SESSION_OWNER(AiChatScope.CUSTOMER, 'sess-victim'),
        'victim-1',
        EXPECTED_TTL_SECONDS,
      );
    });
  });
});
