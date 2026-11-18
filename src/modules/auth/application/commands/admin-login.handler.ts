import { CommandHandler, ICommandHandler } from '@nestjs/cqrs';
import { Inject, Logger } from '@nestjs/common';
import { CredentialProvider, UserRole } from '@prisma/client';
import { AdminLoginCommand } from './admin-login.command.js';
import type { IUserRepository as IUserRepositoryType } from '../../../users/domain/index.js';
import {
  AuthDomainException,
  ROLE_REPOSITORY,
  type IRoleRepository,
} from '../../domain/index.js';
import { AuthErrorCodes } from '@/core/domain/exceptions/error-codes.js';
import { HashUtil } from '@/core/utils/hash.util.js';
import { SessionIssuer } from '../services/session-issuer.service.js';

@CommandHandler(AdminLoginCommand)
export class AdminLoginHandler implements ICommandHandler<AdminLoginCommand> {
  private readonly logger = new Logger(AdminLoginHandler.name);

  // Hash of a random throwaway password, verified against when the account
  // doesn't exist so an unknown email costs the same time as a wrong password.
  private readonly dummyHash: Promise<string> = HashUtil.hashPassword(
    HashUtil.generateRandomToken(16),
  );

  constructor(
    @Inject('IUserRepository')
    private readonly userRepo: IUserRepositoryType,
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepo: IRoleRepository,
    private readonly sessionIssuer: SessionIssuer,
  ) {}

  async execute(
    command: AdminLoginCommand,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    this.logger.debug(`Executing AdminLoginCommand for: ${command.email}`);

    // 1. Find user by email
    const user = await this.userRepo.findByCredential(
      CredentialProvider.EMAIL,
      command.email,
    );
    const secret =
      user?.credentials.find((c) => c.provider === CredentialProvider.EMAIL)
        ?.secret ?? null;

    // 2. Verify password — always run one argon2 verify to prevent timing attacks
    const isPasswordValid = await HashUtil.comparePassword(
      command.plainPassword,
      secret ?? (await this.dummyHash),
    );
    if (!user || !secret || !isPasswordValid) {
      this.throwInvalidCredentials();
    }

    // 3. FAIL-FAST: Verify administrative privilege BEFORE issuing session/tokens
    const isStaffRole = user.role && user.role !== UserRole.CUSTOMER;
    let hasAdminPrivilege = isStaffRole;

    if (!hasAdminPrivilege) {
      const assignedRoles = await this.roleRepo.findRolesByUserId(user.id);
      hasAdminPrivilege = assignedRoles.some(
        (r) => r.code !== 'CUSTOMER' && r.code !== UserRole.CUSTOMER,
      );
    }

    if (!hasAdminPrivilege) {
      this.logger.warn(
        `Denied Admin login: User [${user.id}] is a regular customer without staff roles`,
      );
      throw new AuthDomainException(
        AuthErrorCodes.FORBIDDEN_RESOURCE,
        'Access denied: account does not have administrative privileges',
      );
    }

    // 4. Start a session and hand out its tokens
    return this.sessionIssuer.start(user, command.client);
  }

  private throwInvalidCredentials(): never {
    throw new AuthDomainException(
      AuthErrorCodes.INVALID_CREDENTIALS,
      'Invalid email or password',
    );
  }
}
