import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { CredentialProvider, Prisma } from '@prisma/client';
import { PrismaService } from '@/core/index.js';
import {
  ICredentialRepository,
  LinkSocialResult,
  LinkGoogleResult,
  UnlinkGoogleResult,
  LinkFacebookResult,
  UnlinkFacebookResult,
} from '../../domain/index.js';

const UNIQUE_CONSTRAINT_VIOLATION = 'P2002';
const RAW_QUERY_FAILED = 'P2010';
const POSTGRES_UNIQUE_VIOLATION = '23505';
// The unique indexes that can refuse social credentials
const SUB_INDEX = 'UserCredential_provider_identifier_key';
const ONE_PER_USER_INDEXES = new Set([
  'UserCredential_userId_google_key',
  'UserCredential_userId_facebook_key',
]);

@Injectable()
export class PrismaCredentialRepository implements ICredentialRepository {
  constructor(private readonly prisma: PrismaService) {}

  async linkSocial(
    userId: string,
    provider: CredentialProvider,
    identifier: string,
  ): Promise<LinkSocialResult> {
    try {
      // The NOT EXISTS is the quick answer; the partial unique index on (userId, provider)
      // guarantees atomicity when concurrent link requests run at the same moment.
      const inserted = await this.prisma.$executeRaw`
        INSERT INTO "UserCredential" ("id", "userId", "provider", "identifier", "secret", "updatedAt")
        SELECT ${randomUUID()}, ${userId}, ${provider}::"CredentialProvider", ${identifier}, NULL, NOW()
        WHERE NOT EXISTS (
          SELECT 1 FROM "UserCredential"
          WHERE "userId" = ${userId} AND "provider" = ${provider}::"CredentialProvider"
        )`;
      return inserted === 1 ? 'LINKED' : 'USER_HAS_PROVIDER';
    } catch (error) {
      const index = this.violatedIndex(error);
      if (index && ONE_PER_USER_INDEXES.has(index)) return 'USER_HAS_PROVIDER';
      // (provider, identifier) is unique: this social account is already linked to someone else
      if (index !== null) return 'TAKEN';
      throw error;
    }
  }

  async linkGoogle(userId: string, sub: string): Promise<LinkGoogleResult> {
    const res = await this.linkSocial(userId, CredentialProvider.GOOGLE, sub);
    if (res === 'LINKED') return 'LINKED';
    return res === 'USER_HAS_PROVIDER' ? 'USER_HAS_GOOGLE' : 'SUB_TAKEN';
  }

  async unlinkGoogle(userId: string): Promise<UnlinkGoogleResult> {
    // One DELETE that only happens while the user still has an email password to log in with,
    // so two requests at the same time cannot remove every way in
    const removed = await this.prisma.$executeRaw`
      DELETE FROM "UserCredential"
      WHERE "userId" = ${userId}
        AND "provider" = 'GOOGLE'::"CredentialProvider"
        AND EXISTS (
          SELECT 1 FROM "UserCredential"
          WHERE "userId" = ${userId}
            AND "provider" = 'EMAIL'::"CredentialProvider"
            AND "secret" IS NOT NULL
        )`;
    if (removed > 0) return 'UNLINKED';

    const stillLinked = await this.prisma.userCredential.count({
      where: { userId, provider: 'GOOGLE' },
    });
    return stillLinked > 0 ? 'LAST_METHOD' : 'NOT_LINKED';
  }

  async linkFacebook(
    userId: string,
    facebookId: string,
  ): Promise<LinkFacebookResult> {
    const res = await this.linkSocial(
      userId,
      CredentialProvider.FACEBOOK,
      facebookId,
    );
    if (res === 'LINKED') return LinkFacebookResult.LINKED;
    return res === 'USER_HAS_PROVIDER'
      ? LinkFacebookResult.USER_HAS_FACEBOOK
      : LinkFacebookResult.FB_ID_TAKEN;
  }

  async unlinkFacebook(userId: string): Promise<UnlinkFacebookResult> {
    const removed = await this.prisma.$executeRaw`
      DELETE FROM "UserCredential"
      WHERE "userId" = ${userId}
        AND "provider" = 'FACEBOOK'::"CredentialProvider"
        AND EXISTS (
          SELECT 1 FROM "UserCredential"
          WHERE "userId" = ${userId}
            AND "provider" = 'EMAIL'::"CredentialProvider"
            AND "secret" IS NOT NULL
        )`;
    if (removed > 0) return UnlinkFacebookResult.UNLINKED;

    const stillLinked = await this.prisma.userCredential.count({
      where: { userId, provider: 'FACEBOOK' },
    });
    return stillLinked > 0
      ? UnlinkFacebookResult.LAST_METHOD
      : UnlinkFacebookResult.NOT_LINKED;
  }

  async fillProfileIfEmpty(
    userId: string,
    profile: { displayName: string | null; avatarUrl: string | null },
  ): Promise<void> {
    if (profile.displayName) {
      await this.prisma.user.updateMany({
        where: { id: userId, displayName: null },
        data: { displayName: profile.displayName },
      });
    }
    if (profile.avatarUrl) {
      await this.prisma.user.updateMany({
        where: { id: userId, avatarUrl: null },
        data: { avatarUrl: profile.avatarUrl },
      });
    }
  }

  /**
   * The name of the unique index a database error refers to, or null when it is not a unique
   * violation. From a plain Prisma call that is P2002; from a raw query it arrives as P2010 with
   * the database code 23505 and the index name buried in the driver error.
   */
  private violatedIndex(error: unknown): string | null {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
    const meta = error.meta as
      | {
          driverAdapterError?: {
            cause?: {
              originalCode?: string;
              constraint?: { index?: string };
            };
          };
        }
      | undefined;
    const cause = meta?.driverAdapterError?.cause;
    if (
      error.code === RAW_QUERY_FAILED &&
      cause?.originalCode === POSTGRES_UNIQUE_VIOLATION
    ) {
      return cause.constraint?.index ?? SUB_INDEX;
    }
    if (error.code === UNIQUE_CONSTRAINT_VIOLATION) {
      return SUB_INDEX;
    }
    return null;
  }
}
