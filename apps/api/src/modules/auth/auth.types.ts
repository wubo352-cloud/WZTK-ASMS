import type { RoleCode, UserStatus, UserSummary } from '@wztk/contracts';

export interface AuthRoleRecord {
  readonly code: RoleCode;
}

export interface AuthUserRecord extends Pick<
  UserSummary,
  | 'position_code'
  | 'department_code'
  | 'report_scope'
  | 'project_scope'
  | 'permission_codes'
> {
  readonly id: string;
  readonly employee_no: string;
  readonly login_name: string;
  readonly display_name: string;
  readonly password_hash: string;
  readonly credential_version?: number;
  readonly status: UserStatus;
  readonly deleted_at: Date | null;
  readonly role: AuthRoleRecord;
}

export interface AuthSessionRecord {
  readonly id: string;
  readonly user_id: string;
  readonly refresh_token_hash: string;
  readonly credential_version?: number;
  readonly expires_at: Date;
  readonly revoked_at: Date | null;
  readonly user: AuthUserRecord;
}

export interface CreateSessionInput {
  readonly userId: string;
  readonly refreshTokenHash: string;
  readonly credentialVersion?: number;
  readonly expiresAt: Date;
  readonly userAgent?: string;
  readonly ipHash?: string;
}

export interface LoginContext {
  readonly requestId: string;
  readonly userAgent?: string;
  readonly ip?: string;
}

export interface IssuedRefreshToken {
  readonly rawToken: string;
  readonly hash: string;
  readonly expiresAt: Date;
  readonly maxAgeSeconds: number;
}
