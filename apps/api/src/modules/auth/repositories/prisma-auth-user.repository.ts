import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { RoleCode } from '@wztk/contracts';

import { DatabaseService } from '../../../infrastructure/database/database.service';
import { ROLE_PERMISSION_CODES } from '../../authorization/authorization.constants';
import type {
  AuthSessionRecord,
  AuthUserRecord,
  CreateSessionInput,
} from '../auth.types';
import type { AuthUserRepository } from './auth-user.repository';

const userSelect = {
  id: true,
  employee_no: true,
  login_name: true,
  display_name: true,
  password_hash: true,
  credential_version: true,
  status: true,
  deleted_at: true,
  position_code: true,
  department_code: true,
  report_scope: true,
  project_scope: true,
  permission_codes: true,
  role: {
    select: {
      code: true,
    },
  },
} as const;

type PrismaAuthUserSelected = Prisma.UserGetPayload<{
  select: typeof userSelect;
}>;

@Injectable()
export class PrismaAuthUserRepository implements AuthUserRepository {
  constructor(private readonly database: DatabaseService) {}

  async findCredentialByLoginNameOrEmployeeNo(
    loginNameOrEmployeeNo: string,
  ): Promise<AuthUserRecord | null> {
    const user = await this.database.user.findFirst({
      where: {
        OR: [
          { login_name: loginNameOrEmployeeNo },
          { employee_no: loginNameOrEmployeeNo },
        ],
      },
      select: userSelect,
    });

    return user ? this.toUserRecord(user) : null;
  }

  async findCurrentUserById(userId: string): Promise<AuthUserRecord | null> {
    const user = await this.database.user.findUnique({
      where: { id: userId },
      select: userSelect,
    });

    return user ? this.toUserRecord(user) : null;
  }

  async updateLastLogin(userId: string, loggedInAt: Date): Promise<void> {
    await this.database.user.update({
      where: { id: userId },
      data: {
        last_login_at: loggedInAt,
      },
    });
  }

  async createSession(input: CreateSessionInput): Promise<AuthSessionRecord> {
    const session = await this.database.userSession.create({
      data: sessionData(input),
      include: {
        user: {
          select: userSelect,
        },
      },
    });

    return this.toSessionRecord(session);
  }

  async findSessionByRefreshTokenHash(
    refreshTokenHash: string,
  ): Promise<AuthSessionRecord | null> {
    const session = await this.database.userSession.findUnique({
      where: { refresh_token_hash: refreshTokenHash },
      include: {
        user: {
          select: userSelect,
        },
      },
    });

    return session ? this.toSessionRecord(session) : null;
  }

  async rotateSession(
    sessionId: string,
    rotatedAt: Date,
    successor: CreateSessionInput,
  ): Promise<boolean> {
    return this.database.$transaction(async (transaction) => {
      const claimed = await transaction.userSession.updateMany({
        where: {
          id: sessionId,
          user_id: successor.userId,
          revoked_at: null,
          expires_at: { gt: rotatedAt },
          user: {
            status: 'ACTIVE',
            deleted_at: null,
            credential_version: successor.credentialVersion ?? 1,
          },
        },
        data: { revoked_at: rotatedAt },
      });
      if (claimed.count !== 1) return false;

      await transaction.userSession.create({ data: sessionData(successor) });
      return true;
    });
  }

  async revokeSession(sessionId: string, revokedAt: Date): Promise<void> {
    await this.database.userSession.update({
      where: { id: sessionId },
      data: {
        revoked_at: revokedAt,
      },
    });
  }

  private toUserRecord(user: PrismaAuthUserSelected): AuthUserRecord {
    const role = user.role.code as RoleCode;
    return {
      id: user.id,
      employee_no: user.employee_no,
      login_name: user.login_name,
      display_name: user.display_name,
      password_hash: user.password_hash,
      credential_version: user.credential_version,
      status: user.status,
      deleted_at: user.deleted_at,
      role: { code: role },
      ...(user.position_code !== null && {
        position_code: user.position_code,
        department_code: user.department_code,
        report_scope: user.report_scope,
        project_scope: user.project_scope,
      }),
      ...(user.permission_codes !== null &&
        role !== 'SYSTEM_ADMIN' && {
          permission_codes: ROLE_PERMISSION_CODES[role].filter(
            (permission) =>
              Array.isArray(user.permission_codes) &&
              user.permission_codes.includes(permission),
          ),
        }),
    };
  }

  private toSessionRecord(session: {
    readonly id: string;
    readonly user_id: string;
    readonly refresh_token_hash: string;
    readonly session_version: number;
    readonly expires_at: Date;
    readonly revoked_at: Date | null;
    readonly user: PrismaAuthUserSelected;
  }): AuthSessionRecord {
    return {
      id: session.id,
      user_id: session.user_id,
      refresh_token_hash: session.refresh_token_hash,
      credential_version: session.session_version,
      expires_at: session.expires_at,
      revoked_at: session.revoked_at,
      user: this.toUserRecord(session.user),
    };
  }
}

function sessionData(input: CreateSessionInput) {
  return {
    user_id: input.userId,
    refresh_token_hash: input.refreshTokenHash,
    session_version: input.credentialVersion ?? 1,
    expires_at: input.expiresAt,
    user_agent: input.userAgent,
    ip_hash: input.ipHash,
  };
}
