import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { AiAssistantErrorCodes, CACHE, RedisService } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';
import {
  AI_CHAT_SESSION_REPOSITORY,
  type AiChatScope,
  type IAiChatSessionRepository,
} from '../../domain/types/ai-chat-session.types.js';

interface SessionOwner {
  userId: string;
  scope?: AiChatScope;
}

const DEFAULT_CACHE_SCOPE = 'GUEST';

function toCacheScope(scope?: AiChatScope): string {
  return scope ?? DEFAULT_CACHE_SCOPE;
}

/**
 * Tracks `(scope, sessionId) -> userId` ownership in Redis (fast path) with PostgreSQL
 * `AiChatSession` as durable fallback so one user cannot read, resume, or
 * approve another user's session even after Redis TTL expiry or restart.
 */
@Injectable()
export class AiSessionOwnershipService {
  private readonly logger = new Logger(AiSessionOwnershipService.name);

  constructor(
    private readonly redis: RedisService,
    @Optional()
    @Inject(AI_CHAT_SESSION_REPOSITORY)
    private readonly sessionRepo?: IAiChatSessionRepository,
  ) {}

  async assertOwner(
    sessionId: string,
    userId: string,
    expectedScope?: AiChatScope,
  ): Promise<void> {
    const owner = await this.findOwner(sessionId, expectedScope);
    this.assertMatches(owner, userId, expectedScope);
  }

  async claimIfUnownedOrVerify(
    sessionId: string,
    userId: string,
    expectedScope?: AiChatScope,
  ): Promise<void> {
    const existing = this.sessionRepo
      ? await this.findOwner(sessionId, expectedScope)
      : null;
    if (existing) {
      this.assertMatches(existing, userId, expectedScope);
      return;
    }

    const key = CACHE.AI.KEYS.SESSION_OWNER(
      toCacheScope(expectedScope),
      sessionId,
    );
    const claimed = await this.redis.setNx(
      key,
      userId,
      CACHE.AI.SETTINGS.SESSION_OWNER_TTL,
    );
    if (claimed) return;

    const winner = await this.redis.get<string>(key);
    this.assertMatches(
      winner ? { userId: winner } : null,
      userId,
      expectedScope,
    );
  }

  async bindSessionOwner(
    sessionId: string,
    userId: string,
    scope?: AiChatScope,
  ): Promise<void> {
    if (!sessionId.trim() || !userId.trim()) return;
    await this.trySetOwner(
      CACHE.AI.KEYS.SESSION_OWNER(toCacheScope(scope), sessionId),
      userId,
    );
  }

  private async findOwner(
    sessionId: string,
    expectedScope?: AiChatScope,
  ): Promise<SessionOwner | null> {
    const key = CACHE.AI.KEYS.SESSION_OWNER(
      toCacheScope(expectedScope),
      sessionId,
    );
    const cachedUserId = await this.redis.get<string>(key);
    if (cachedUserId) return { userId: cachedUserId };

    const persisted = await this.sessionRepo?.findOwnerById(sessionId);
    if (!persisted) return null;

    await this.trySetOwner(
      CACHE.AI.KEYS.SESSION_OWNER(toCacheScope(persisted.scope), sessionId),
      persisted.userId,
    );
    return persisted;
  }

  private assertMatches(
    owner: SessionOwner | null,
    userId: string,
    expectedScope?: AiChatScope,
  ): void {
    const sameUser = owner?.userId === userId;
    const sameScope =
      !expectedScope || !owner?.scope || owner.scope === expectedScope;
    if (!sameUser || !sameScope) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.SESSION_FORBIDDEN,
      );
    }
  }

  private async trySetOwner(key: string, userId: string): Promise<void> {
    try {
      await this.redis.setNx(key, userId, CACHE.AI.SETTINGS.SESSION_OWNER_TTL);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to bind AI session owner: ${message}`);
    }
  }
}
