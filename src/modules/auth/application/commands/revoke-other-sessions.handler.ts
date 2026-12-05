import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Optional } from '@nestjs/common';
import { RevokeOtherSessionsCommand } from './revoke-other-sessions.command.js';
import type { ISessionRepository } from '../../domain/index.js';
import { TokenStore } from '../../infrastructure/index.js';
import { CustomerDeviceTrustService } from '../services/customer-device-trust.service.js';
import { TokenIssuer } from '../services/token-issuer.service.js';

@CommandHandler(RevokeOtherSessionsCommand)
export class RevokeOtherSessionsHandler implements ICommandHandler<RevokeOtherSessionsCommand> {
  constructor(
    @Inject('ISessionRepository')
    private readonly sessionRepo: ISessionRepository,
    private readonly tokenStore: TokenStore,
    private readonly tokenIssuer: TokenIssuer,
    @Optional()
    private readonly deviceTrust?: CustomerDeviceTrustService,
  ) {}

  async execute(command: RevokeOtherSessionsCommand): Promise<void> {
    const now = new Date();

    const ownSessions = await this.sessionRepo.findActiveByUser(
      command.userId,
      now,
    );
    const otherSessions = ownSessions.filter(
      (session) => session.id !== command.currentSessionId,
    );
    const otherSessionIds = otherSessions.map((session) => session.id);

    // Flag first, then close in the database: if either step fails the sessions
    // are still listed as live, so a retry redoes everything. The other order
    // would leave them closed but unflagged, with nothing left to find on retry.
    await this.tokenStore.markSessionsRevoked(
      otherSessionIds,
      this.tokenIssuer.accessTtlSeconds,
    );
    const closedIds = await this.sessionRepo.revokeAllForUser(
      command.userId,
      'LOGOUT_OTHERS',
      now,
      command.currentSessionId,
    );

    // A session that was started between listing and closing is closed too but was not
    // flagged above: flag it now, or its access token would keep working for up to 15 minutes
    const alreadyFlagged = new Set(otherSessionIds);
    const missed = closedIds.filter((id) => !alreadyFlagged.has(id));
    if (missed.length > 0) {
      await this.tokenStore.markSessionsRevoked(
        missed,
        this.tokenIssuer.accessTtlSeconds,
      );
    }

    if (this.deviceTrust) {
      const currentDeviceId = ownSessions.find(
        (session) => session.id === command.currentSessionId,
      )?.deviceId;
      const deviceIdsToUntrust = otherSessions
        .map((session) => session.deviceId)
        .filter(
          (deviceId): deviceId is string =>
            Boolean(deviceId) && deviceId !== currentDeviceId,
        );
      if (deviceIdsToUntrust.length > 0) {
        await this.deviceTrust.untrustDevices(
          command.userId,
          deviceIdsToUntrust,
        );
      }
    }
  }
}
