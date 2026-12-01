import type {
  AuthSessionRecord,
  AuthUserRecord,
  CreateSessionInput,
} from '../auth.types';

export interface AuthUserRepository {
  findCredentialByLoginNameOrEmployeeNo(
    loginNameOrEmployeeNo: string,
  ): Promise<AuthUserRecord | null>;
  findCurrentUserById(userId: string): Promise<AuthUserRecord | null>;
  updateLastLogin(userId: string, loggedInAt: Date): Promise<void>;
  createSession(input: CreateSessionInput): Promise<AuthSessionRecord>;
  findSessionByRefreshTokenHash(
    refreshTokenHash: string,
  ): Promise<AuthSessionRecord | null>;
  rotateSession(
    sessionId: string,
    rotatedAt: Date,
    successor: CreateSessionInput,
  ): Promise<boolean>;
  revokeSession(sessionId: string, revokedAt: Date): Promise<void>;
}
