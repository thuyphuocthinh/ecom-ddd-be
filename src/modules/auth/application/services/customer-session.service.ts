import { Injectable } from '@nestjs/common';
import type { AuthClientContext } from './auth-client.types.js';
import { CustomerDeviceTrustService } from './customer-device-trust.service.js';
import { SessionIssuer } from './session-issuer.service.js';

@Injectable()
export class CustomerSessionService {
  constructor(
    private readonly sessionIssuer: SessionIssuer,
    private readonly deviceTrust: CustomerDeviceTrustService,
  ) {}

  async issue(params: {
    user: Parameters<SessionIssuer['start']>[0];
    client: AuthClientContext;
    isNewRegistration: boolean;
  }): Promise<{ accessToken: string; refreshToken: string }> {
    const issued = await this.sessionIssuer.startWithMeta(
      params.user,
      params.client,
    );

    await this.deviceTrust.recordLoginSafely({
      userId: params.user.id,
      role: params.user.role,
      sessionId: issued.session.id,
      deviceId: params.client.deviceId,
      userAgent: params.client.userAgent,
      deviceName: issued.session.deviceName,
      ipAddress: issued.session.ipAddress,
      now: issued.session.createdAt,
      isNewRegistration: params.isNewRegistration,
    });

    return {
      accessToken: issued.accessToken,
      refreshToken: issued.refreshToken,
    };
  }
}
