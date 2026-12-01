import { Injectable, Logger } from '@nestjs/common';
import { AiAssistantErrorCodes, RedisService } from '@/core/index.js';
import { AiAssistantDomainException } from '../../domain/exceptions/ai-assistant.exception.js';

const SESSION_OWNER_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const SESSION_OWNER_KEY_PREFIX = 'ai:session-owner:';

/**
 * Tracks `sessionId -> userId` ownership in Redis so one authenticated user
 * cannot read, resume, or approve another user's session in `agent-core`.
 */
@Injectable()
export class AiSessionOwnershipService {
  private readonly logger = new Logger(AiSessionOwnershipService.name);

  constructor(private readonly redis: RedisService) {}

  async assertOwner(sessionId: string, userId: string): Promise<void> {
    const ownerId = await this.redis.get<string>(this.buildKey(sessionId));
    if (!ownerId || ownerId !== userId) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.SESSION_FORBIDDEN,
      );
    }
  }

  async claimIfUnownedOrVerify(
    sessionId: string,
    userId: string,
  ): Promise<void> {
    const key = this.buildKey(sessionId);
    const claimed = await this.redis.setNx(
      key,
      userId,
      SESSION_OWNER_TTL_SECONDS,
    );
    if (claimed) return;

    const existing = await this.redis.get<string>(key);
    if (existing !== userId) {
      throw new AiAssistantDomainException(
        AiAssistantErrorCodes.SESSION_FORBIDDEN,
      );
    }
  }

  async bindSessionOwner(sessionId: string, userId: string): Promise<void> {
    if (!sessionId.trim() || !userId.trim()) return;
    try {
      await this.redis.setNx(
        this.buildKey(sessionId),
        userId,
        SESSION_OWNER_TTL_SECONDS,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Failed to bind AI session owner: ${message}`);
    }
  }

  private buildKey(sessionId: string): string {
    return `${SESSION_OWNER_KEY_PREFIX}${sessionId}`;
  }
}
