import { Inject, Injectable, Logger } from '@nestjs/common';
import { CredentialProvider } from '@prisma/client';
import {
  EMAIL_DISPATCHER,
  appConfig,
  type AppConfig,
  type IEmailDispatcher,
} from '@/core/index.js';
import { buildGoogleLinkedEmail } from './google-linked-email.js';
import { buildFacebookLinkedEmail } from './facebook-linked-email.js';
import { buildNewDeviceAlertEmail } from './new-device-alert-email.js';

/** Notices about changes to how an account can be logged in to. They only inform. */
@Injectable()
export class AccountMailer {
  private readonly logger = new Logger(AccountMailer.name);

  constructor(
    @Inject(EMAIL_DISPATCHER) private readonly dispatcher: IEmailDispatcher,
    @Inject(appConfig.KEY) private readonly app: AppConfig,
  ) {}

  /**
   * "A Google account was linked". The link already exists, so a failure to queue the notice is
   * logged (without the address) and swallowed rather than undoing the login.
   */
  async sendGoogleLinked(email: string): Promise<void> {
    try {
      await this.dispatcher.dispatch(
        buildGoogleLinkedEmail({ to: email, appName: this.app.name }),
      );
    } catch (error) {
      this.logger.error(
        `Could not queue the Google-linked notice: ${(error as Error).name}`,
      );
    }
  }

  /**
   * "A Facebook account was linked". The link already exists, so a failure to queue the notice is
   * logged (without the address) and swallowed rather than undoing the login.
   */
  async sendFacebookLinked(email: string): Promise<void> {
    try {
      await this.dispatcher.dispatch(
        buildFacebookLinkedEmail({ to: email, appName: this.app.name }),
      );
    } catch (error) {
      this.logger.error(
        `Could not queue the Facebook-linked notice: ${(error as Error).name}`,
      );
    }
  }

  async sendSocialLinked(
    provider: CredentialProvider,
    email: string,
  ): Promise<void> {
    if (provider === CredentialProvider.GOOGLE) {
      return this.sendGoogleLinked(email);
    }
    if (provider === CredentialProvider.FACEBOOK) {
      return this.sendFacebookLinked(email);
    }
  }

  /**
   * Sends an unfamiliar-device security alert email for a customer login.
   * Deliberately propagates dispatch errors so transactional inbox consumers release and retry.
   */
  async sendNewDeviceLogin(params: {
    email: string;
    sessionId: string;
    deviceName: string;
    ipAddress: string;
    occurredAt: Date;
  }): Promise<void> {
    await this.dispatcher.dispatch(
      buildNewDeviceAlertEmail({
        to: params.email,
        appName: this.app.name,
        storefrontUrl: this.app.storefrontUrl,
        sessionId: params.sessionId,
        deviceName: params.deviceName,
        ipAddress: params.ipAddress,
        occurredAt: params.occurredAt,
      }),
    );
  }
}
