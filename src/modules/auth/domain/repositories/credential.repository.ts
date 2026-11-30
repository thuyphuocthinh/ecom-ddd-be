import type { CredentialProvider } from '@prisma/client';

export type LinkSocialResult = 'LINKED' | 'TAKEN' | 'USER_HAS_PROVIDER';

export type LinkGoogleResult =
  | 'LINKED'
  /** This Google account is already linked to somebody (maybe someone else). */
  | 'SUB_TAKEN'
  /** This user already has a Google account linked. */
  | 'USER_HAS_GOOGLE';

export type UnlinkGoogleResult =
  | 'UNLINKED'
  | 'NOT_LINKED'
  /** Google is the only way this user can log in, so it cannot be removed. */
  | 'LAST_METHOD';

export const LinkFacebookResult = {
  LINKED: 'LINKED',
  /** This Facebook account is already linked to somebody (maybe someone else). */
  FB_ID_TAKEN: 'FB_ID_TAKEN',
  /** This user already has a Facebook account linked. */
  USER_HAS_FACEBOOK: 'USER_HAS_FACEBOOK',
} as const;
export type LinkFacebookResult =
  (typeof LinkFacebookResult)[keyof typeof LinkFacebookResult];

export const UnlinkFacebookResult = {
  UNLINKED: 'UNLINKED',
  NOT_LINKED: 'NOT_LINKED',
  /** Facebook is the only way this user can log in, so it cannot be removed. */
  LAST_METHOD: 'LAST_METHOD',
} as const;
export type UnlinkFacebookResult =
  (typeof UnlinkFacebookResult)[keyof typeof UnlinkFacebookResult];

/**
 * Changes to a user's login methods that must be decided by the database in one step. They
 * never rewrite the whole user (a stale copy could undo a password change made meanwhile).
 */
export interface ICredentialRepository {
  /** Adds a social credential to the user unless one exists for this provider or the external id is taken. */
  linkSocial(
    userId: string,
    provider: CredentialProvider,
    identifier: string,
  ): Promise<LinkSocialResult>;

  /** Adds a Google credential to the user, unless one exists or the Google account is taken. */
  linkGoogle(userId: string, sub: string): Promise<LinkGoogleResult>;

  /** Removes the Google credential, but only if the user still has a password to log in with. */
  unlinkGoogle(userId: string): Promise<UnlinkGoogleResult>;

  /** Adds a Facebook credential to the user, unless one exists or the Facebook account is taken. */
  linkFacebook(userId: string, facebookId: string): Promise<LinkFacebookResult>;

  /** Removes the Facebook credential, but only if the user still has an email password to log in with. */
  unlinkFacebook(userId: string): Promise<UnlinkFacebookResult>;

  /** Fills the display name and picture, but only where they are still empty. */
  fillProfileIfEmpty(
    userId: string,
    profile: { displayName: string | null; avatarUrl: string | null },
  ): Promise<void>;
}
