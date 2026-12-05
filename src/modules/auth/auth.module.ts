import { Module, Global } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';

import { UsersModule } from '../users/users.module.js';
import {
  JwtAuthGuard,
  RolesGuard,
  PermissionsGuard,
  RolePermissionCacheService,
  appConfig,
  JobPayloadCipher,
} from '@/core/index.js';
import { authConfig } from './auth.config.js';
import { googleConfig, type GoogleConfig } from './google.config.js';
import { facebookConfig, type FacebookConfig } from './facebook.config.js';
import type { AuthConfig } from './auth.config.js';
import {
  RegisterHandler,
  LoginHandler,
  RefreshTokenHandler,
  LogoutHandler,
  LogoutAllHandler,
  VerifyEmailHandler,
  ResendVerificationHandler,
  RevokeSessionHandler,
  RevokeOtherSessionsHandler,
  ListSessionsHandler,
  TokenIssuer,
  SessionIssuer,
  CustomerDeviceTrustService,
  CustomerSessionService,
  NewDeviceAlertEmailListener,
  AUTH_USER_CONTACT_PORT,
  OtpService,
  VerificationMailer,
  PasswordMailer,
  ForgotPasswordHandler,
  ResetPasswordHandler,
  ChangePasswordHandler,
  RequestPasswordResetJobHandler,
  PASSWORD_RESET_PAYLOAD_CIPHER,
  GoogleLoginHandler,
  FacebookLoginHandler,
  LinkGoogleHandler,
  UnlinkGoogleHandler,
  StartOAuthHandler,
  CompleteOAuthCallbackHandler,
  ExchangeOAuthCodeHandler,
  SuspendUserHandler,
  ReinstateUserHandler,
  UpdateUserRoleHandler,
  CreateRoleHandler,
  UpdateRoleHandler,
  DeleteRoleHandler,
  ListPermissionsHandler,
  ListRolesHandler,
  GetRoleHandler,
  GetAdminMeHandler,
  AdminLoginHandler,
  AdminCreateStaffHandler,
  AdminResetStaffPasswordHandler,
  GoogleIdentityService,
  FacebookIdentityService,
  SocialAccountResolver,
  AccountMailer,
  AdminUserService,
} from './application/index.js';
import {
  PrismaSessionRepository,
  PrismaPasswordRepository,
  PrismaCredentialRepository,
  PrismaTrustedDeviceRepository,
  AuthUsersContactAdapter,
  JoseGoogleTokenVerifier,
  GoogleTokenStore,
  OAuthStateStore,
  OAUTH_EXCHANGE_CIPHER,
  GOOGLE_OIDC_CUSTOM_VERIFIER,
  GoogleOidcProvider,
  FacebookOAuthProvider,
  OAuthProviderRegistry,
  OtpStore,
  PendingSignupStore,
} from './infrastructure/index.js';
import { PrismaRoleRepository } from './infrastructure/database/repositories/prisma-role.repository.js';
import { PrismaPermissionRepository } from './infrastructure/database/repositories/prisma-permission.repository.js';
import { AuthController } from './presentation/index.js';
import { SessionController } from './presentation/controllers/session.controller.js';
import { GoogleAuthController } from './presentation/controllers/google-auth.controller.js';
import { FacebookAuthController } from './presentation/controllers/facebook-auth.controller.js';
import { OAuthController } from './presentation/controllers/oauth.controller.js';
import { AdminUserController } from './presentation/controllers/admin-user.controller.js';
import { AdminRoleController } from './presentation/controllers/admin-role.controller.js';
import { AdminAuthController } from './presentation/controllers/admin-auth.controller.js';
import { AdminStaffController } from './presentation/controllers/admin-staff.controller.js';
import { AdminCustomerController } from './presentation/controllers/admin-customer.controller.js';
import {
  GOOGLE_TOKEN_VERIFIER,
  OAUTH_PROVIDER_REGISTRY,
  ROLE_REPOSITORY,
  PERMISSION_REPOSITORY,
  TRUSTED_DEVICE_REPOSITORY,
} from './domain/index.js';

const CommandHandlers = [
  RegisterHandler,
  LoginHandler,
  RefreshTokenHandler,
  LogoutHandler,
  LogoutAllHandler,
  VerifyEmailHandler,
  ResendVerificationHandler,
  RevokeSessionHandler,
  RevokeOtherSessionsHandler,
  ForgotPasswordHandler,
  ResetPasswordHandler,
  ChangePasswordHandler,
  GoogleLoginHandler,
  FacebookLoginHandler,
  LinkGoogleHandler,
  UnlinkGoogleHandler,
  StartOAuthHandler,
  CompleteOAuthCallbackHandler,
  ExchangeOAuthCodeHandler,
  SuspendUserHandler,
  ReinstateUserHandler,
  UpdateUserRoleHandler,
  CreateRoleHandler,
  UpdateRoleHandler,
  DeleteRoleHandler,
  AdminLoginHandler,
  AdminCreateStaffHandler,
  AdminResetStaffPasswordHandler,
];

const QueryHandlers = [
  ListSessionsHandler,
  ListPermissionsHandler,
  ListRolesHandler,
  GetRoleHandler,
  GetAdminMeHandler,
];

@Global()
@Module({
  imports: [
    CqrsModule,
    UsersModule,
    ConfigModule.forFeature(authConfig),
    ConfigModule.forFeature(appConfig),
    ConfigModule.forFeature(googleConfig),
    ConfigModule.forFeature(facebookConfig),
    JwtModule.registerAsync({
      imports: [ConfigModule.forFeature(authConfig)],
      inject: [authConfig.KEY],
      useFactory: (config: AuthConfig) => ({
        secret: config.jwtSecret,
        signOptions: { expiresIn: config.accessTtlSeconds },
      }),
    }),
  ],
  controllers: [
    AuthController,
    AdminAuthController,
    SessionController,
    GoogleAuthController,
    FacebookAuthController,
    OAuthController,
    AdminUserController,
    AdminCustomerController,
    AdminStaffController,
    AdminRoleController,
  ],
  providers: [
    TokenIssuer,
    SessionIssuer,
    CustomerDeviceTrustService,
    CustomerSessionService,
    NewDeviceAlertEmailListener,
    {
      provide: TRUSTED_DEVICE_REPOSITORY,
      useClass: PrismaTrustedDeviceRepository,
    },
    { provide: AUTH_USER_CONTACT_PORT, useClass: AuthUsersContactAdapter },
    OtpService,
    OtpStore,
    PendingSignupStore,
    VerificationMailer,
    PasswordMailer,
    RequestPasswordResetJobHandler,
    {
      // Protects the address that waits in the queue for a password reset
      provide: PASSWORD_RESET_PAYLOAD_CIPHER,
      inject: [authConfig.KEY],
      useFactory: (config: AuthConfig) =>
        new JobPayloadCipher(config.jwtSecret, 'jobs-password-reset-v1'),
    },
    { provide: 'ISessionRepository', useClass: PrismaSessionRepository },
    { provide: 'IPasswordRepository', useClass: PrismaPasswordRepository },
    { provide: 'ICredentialRepository', useClass: PrismaCredentialRepository },
    { provide: ROLE_REPOSITORY, useClass: PrismaRoleRepository },
    { provide: PERMISSION_REPOSITORY, useClass: PrismaPermissionRepository },
    RolePermissionCacheService,
    GoogleTokenStore,
    OAuthStateStore,
    {
      provide: OAUTH_EXCHANGE_CIPHER,
      inject: [authConfig.KEY],
      useFactory: (config: AuthConfig) =>
        new JobPayloadCipher(config.jwtSecret, 'oauth-exchange-v1'),
    },
    GoogleIdentityService,
    FacebookIdentityService,
    SocialAccountResolver,
    GoogleOidcProvider,
    { provide: GOOGLE_OIDC_CUSTOM_VERIFIER, useValue: null },
    FacebookOAuthProvider,
    {
      provide: OAUTH_PROVIDER_REGISTRY,
      useClass: OAuthProviderRegistry,
    },
    AccountMailer,
    AdminUserService,
    {
      // Checks Google ID tokens against Google's public keys; no secret is involved
      provide: GOOGLE_TOKEN_VERIFIER,
      inject: [googleConfig.KEY],
      useFactory: (config: GoogleConfig) =>
        new JoseGoogleTokenVerifier(config.clientIds),
    },
    ...CommandHandlers,
    ...QueryHandlers,
    JwtAuthGuard,
    RolesGuard,
    PermissionsGuard,
  ],
  // TokenStore comes from the global TokenModule (core), not from here
  exports: [
    JwtAuthGuard,
    RolesGuard,
    PermissionsGuard,
    JwtModule,
    ROLE_REPOSITORY,
    PERMISSION_REPOSITORY,
    RolePermissionCacheService,
  ],
})
export class AuthModule {}
