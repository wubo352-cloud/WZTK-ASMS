import { createHash } from 'node:crypto';

import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  AccessTokenPayload,
  LoginRequest,
  LoginResponseData,
  UserSummary,
} from '@wztk/contracts';

import { AUTH_USER_REPOSITORY, GENERIC_AUTH_FAILURE } from './auth.constants';
import type {
  AuthSessionRecord,
  AuthUserRecord,
  LoginContext,
} from './auth.types';
import { AccessTokenService } from './crypto/access-token.service';
import { PasswordHasher } from './crypto/password-hasher.service';
import { RefreshTokenService } from './crypto/refresh-token.service';
import type { AuthUserRepository } from './repositories/auth-user.repository';

export interface LoginResult {
  readonly data: LoginResponseData;
  readonly refreshToken: string;
  readonly refreshTokenMaxAgeSeconds: number;
}

export interface RefreshResult {
  readonly data: AccessTokenPayload;
  readonly refreshToken: string;
  readonly refreshTokenMaxAgeSeconds: number;
}

@Injectable()
export class AuthService {
  constructor(
    @Inject(AUTH_USER_REPOSITORY)
    private readonly users: AuthUserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly accessTokens: AccessTokenService,
    private readonly refreshTokens: RefreshTokenService,
  ) {}

  async login(
    request: LoginRequest,
    context: LoginContext,
  ): Promise<LoginResult> {
    const loginName = this.validateLoginRequest(request);
    const user =
      await this.users.findCredentialByLoginNameOrEmployeeNo(loginName);

    if (!user || user.deleted_at) {
      throw this.invalidCredentials();
    }

    await this.assertUserCanAuthenticate(user);

    const passwordMatches = await this.passwordHasher.verifyPassword(
      user.password_hash,
      request.password,
    );

    if (!passwordMatches) {
      throw this.invalidCredentials();
    }

    const now = new Date();
    const refreshToken = this.refreshTokens.issue(now);
    await this.users.createSession({
      userId: user.id,
      refreshTokenHash: refreshToken.hash,
      credentialVersion: user.credential_version ?? 1,
      expiresAt: refreshToken.expiresAt,
      userAgent: context.userAgent,
      ipHash: context.ip ? this.hashIp(context.ip) : undefined,
    });
    await this.users.updateLastLogin(user.id, now);

    return {
      data: {
        ...this.accessTokens.sign(user.id, user.credential_version),
        user: this.toUserSummary(user),
      },
      refreshToken: refreshToken.rawToken,
      refreshTokenMaxAgeSeconds: refreshToken.maxAgeSeconds,
    };
  }

  async refresh(
    rawRefreshToken: string | undefined,
    context: LoginContext,
  ): Promise<RefreshResult> {
    if (!rawRefreshToken) {
      throw this.invalidCredentials();
    }

    const session = await this.users.findSessionByRefreshTokenHash(
      this.refreshTokens.hash(rawRefreshToken),
    );
    const now = new Date();

    this.assertSessionCanRefresh(session, now);
    if (
      session.user.deleted_at ||
      (session.credential_version ?? 1) !==
        (session.user.credential_version ?? 1)
    ) {
      throw this.invalidCredentials();
    }

    await this.assertUserCanAuthenticate(session.user);

    const nextRefreshToken = this.refreshTokens.issue(now);
    const rotated = await this.users.rotateSession(session.id, now, {
      userId: session.user_id,
      refreshTokenHash: nextRefreshToken.hash,
      credentialVersion: session.credential_version ?? 1,
      expiresAt: nextRefreshToken.expiresAt,
      userAgent: context.userAgent,
      ipHash: context.ip ? this.hashIp(context.ip) : undefined,
    });
    if (!rotated) throw this.invalidCredentials();

    return {
      data: this.accessTokens.sign(session.user_id, session.credential_version),
      refreshToken: nextRefreshToken.rawToken,
      refreshTokenMaxAgeSeconds: nextRefreshToken.maxAgeSeconds,
    };
  }

  async logout(rawRefreshToken: string | undefined): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    const session = await this.users.findSessionByRefreshTokenHash(
      this.refreshTokens.hash(rawRefreshToken),
    );

    if (session && !session.revoked_at) {
      await this.users.revokeSession(session.id, new Date());
    }
  }

  async getCurrentUserFromAccessToken(
    rawAccessToken: string | undefined,
  ): Promise<UserSummary> {
    if (!rawAccessToken) {
      throw this.invalidCredentials();
    }

    const claims = this.accessTokens.verify(rawAccessToken);
    const user = await this.users.findCurrentUserById(claims.sub);

    if (
      !user ||
      user.deleted_at ||
      user.status !== 'ACTIVE' ||
      (claims.credential_version ?? 1) !== (user.credential_version ?? 1)
    ) {
      throw this.invalidCredentials();
    }

    return this.toUserSummary(user);
  }

  private validateLoginRequest(request: LoginRequest): string {
    if (
      typeof request.login_name !== 'string' ||
      request.login_name.trim().length < 1 ||
      request.login_name.length > 80 ||
      typeof request.password !== 'string' ||
      request.password.length < 8 ||
      request.password.length > 128
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: '请求参数不正确',
        fields: [
          {
            field: 'login_name',
            message: 'login_name 和 password 必须符合长度要求',
          },
        ],
      });
    }

    return request.login_name.trim();
  }

  private async assertUserCanAuthenticate(user: AuthUserRecord): Promise<void> {
    if (user.status === 'ACTIVE') {
      return;
    }

    if (user.status === 'LOCKED') {
      throw new HttpException(
        {
          code: 'ACCOUNT_LOCKED',
          message: '账号不可用',
        },
        HttpStatus.LOCKED,
      );
    }

    throw this.invalidCredentials();
  }

  private assertSessionCanRefresh(
    session: AuthSessionRecord | null,
    now: Date,
  ): asserts session is AuthSessionRecord {
    if (
      !session ||
      session.revoked_at ||
      session.expires_at.getTime() <= now.getTime()
    ) {
      throw this.invalidCredentials();
    }
  }

  private invalidCredentials(): UnauthorizedException {
    return new UnauthorizedException({
      code: 'UNAUTHORIZED',
      message: GENERIC_AUTH_FAILURE,
    });
  }

  private toUserSummary(user: AuthUserRecord): UserSummary {
    return {
      id: user.id,
      employee_no: user.employee_no,
      login_name: user.login_name,
      display_name: user.display_name,
      role_code: user.role.code,
      status: user.status,
      ...(user.position_code !== undefined && {
        position_code: user.position_code,
        department_code: user.department_code ?? null,
        report_scope: user.report_scope ?? null,
        project_scope: user.project_scope ?? null,
      }),
      ...(user.permission_codes !== undefined && {
        permission_codes: user.permission_codes,
      }),
    };
  }

  private hashIp(ip: string): string {
    return createHash('sha256').update(ip).digest('hex');
  }
}
