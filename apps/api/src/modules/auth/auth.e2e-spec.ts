import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { UserSummary } from '@wztk/contracts';
import request from 'supertest';

import { AppModule } from '../../app.module';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { AUTH_USER_REPOSITORY } from './auth.constants';
import { parseCookieHeader } from './cookie-utils';
import { PasswordHasher } from './crypto/password-hasher.service';
import type { AuthUserRepository } from './repositories/auth-user.repository';
import type {
  AuthSessionRecord,
  AuthUserRecord,
  CreateSessionInput,
} from './auth.types';

class InMemoryAuthUserRepository implements AuthUserRepository {
  readonly users = new Map<string, AuthUserRecord>();
  readonly sessions = new Map<string, AuthSessionRecord>();
  private sessionSequence = 0;

  async findCredentialByLoginNameOrEmployeeNo(
    loginNameOrEmployeeNo: string,
  ): Promise<AuthUserRecord | null> {
    return (
      [...this.users.values()].find(
        (user) =>
          user.login_name === loginNameOrEmployeeNo ||
          user.employee_no === loginNameOrEmployeeNo,
      ) ?? null
    );
  }

  async findCurrentUserById(userId: string): Promise<AuthUserRecord | null> {
    return this.users.get(userId) ?? null;
  }

  async updateLastLogin(): Promise<void> {
    return Promise.resolve();
  }

  async createSession(input: CreateSessionInput): Promise<AuthSessionRecord> {
    const user = this.users.get(input.userId);

    if (!user) {
      throw new Error('test user missing');
    }

    const session = this.makeSession(input, user);
    this.sessions.set(session.id, session);
    return session;
  }

  async findSessionByRefreshTokenHash(
    refreshTokenHash: string,
  ): Promise<AuthSessionRecord | null> {
    const session =
      [...this.sessions.values()].find(
        (storedSession) =>
          storedSession.refresh_token_hash === refreshTokenHash,
      ) ?? null;

    if (!session) {
      return null;
    }

    const user = this.users.get(session.user_id);

    return user
      ? {
          ...session,
          user,
        }
      : null;
  }

  async rotateSession(
    sessionId: string,
    rotatedAt: Date,
    successor: CreateSessionInput,
  ): Promise<boolean> {
    const current = this.sessions.get(sessionId);
    const user = this.users.get(successor.userId);
    if (
      !current ||
      current.user_id !== successor.userId ||
      current.revoked_at ||
      current.expires_at <= rotatedAt ||
      !user ||
      user.deleted_at ||
      user.status !== 'ACTIVE' ||
      (user.credential_version ?? 1) !== (successor.credentialVersion ?? 1)
    ) {
      return false;
    }

    const next = this.makeSession(successor, user);
    this.sessions.set(current.id, { ...current, revoked_at: rotatedAt });
    this.sessions.set(next.id, next);
    return true;
  }

  activeSessionCount(): number {
    return [...this.sessions.values()].filter((session) => !session.revoked_at)
      .length;
  }

  firstSession(): AuthSessionRecord {
    const session = [...this.sessions.values()][0];

    if (!session) {
      throw new Error('test session missing');
    }

    return session;
  }

  softDeleteUser(userId: string, deletedAt: Date): void {
    const user = this.users.get(userId);

    if (!user) {
      throw new Error('test user missing');
    }

    this.users.set(userId, {
      ...user,
      deleted_at: deletedAt,
    });
  }

  async revokeSession(sessionId: string, revokedAt: Date): Promise<void> {
    const session = this.sessions.get(sessionId);

    if (session) {
      this.sessions.set(sessionId, {
        ...session,
        revoked_at: revokedAt,
      });
    }
  }

  private makeSession(
    input: CreateSessionInput,
    user: AuthUserRecord,
  ): AuthSessionRecord {
    return {
      id: `session-${++this.sessionSequence}`,
      user_id: input.userId,
      refresh_token_hash: input.refreshTokenHash,
      credential_version: input.credentialVersion ?? 1,
      expires_at: input.expiresAt,
      revoked_at: null,
      user,
    };
  }
}

describe('Auth runtime endpoints', () => {
  let app: INestApplication;
  let repository: InMemoryAuthUserRepository;
  let passwordHasher: PasswordHasher;

  beforeEach(async () => {
    repository = new InMemoryAuthUserRepository();

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(DatabaseService)
      .useValue({
        $connect: jest.fn(),
        $disconnect: jest.fn(),
      })
      .overrideProvider(AUTH_USER_REPOSITORY)
      .useValue(repository)
      .compile();

    passwordHasher = moduleRef.get(PasswordHasher);
    await seedUsers(repository, passwordHasher);

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    await app.init();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
    }
  });

  it('logs in with login_name, sets HttpOnly refresh cookie, and stores only a hash', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'eng.wang',
        password: 'CorrectHorseBattery1!',
      })
      .expect(200);

    expect(response.body.data.access_token).toEqual(expect.any(String));
    expect(response.body.data.expires_in).toBe(900);
    expect(response.body.data.user).toEqual<UserSummary>({
      id: 'user-active',
      employee_no: 'E1001',
      login_name: 'eng.wang',
      display_name: '王工程师',
      role_code: 'ENGINEER',
      status: 'ACTIVE',
    });
    expect(response.body.meta.request_id).toEqual(expect.any(String));

    const cookieHeader = response.headers['set-cookie'][0] as string;
    expect(cookieHeader).toContain('HttpOnly');
    expect(cookieHeader).toContain('SameSite=Lax');

    const rawRefreshToken = parseCookieHeader(cookieHeader).wztk_refresh_token;
    const savedSession = [...repository.sessions.values()][0];

    expect(savedSession.refresh_token_hash).not.toBe(rawRefreshToken);
    expect(savedSession.refresh_token_hash).toHaveLength(64);
  });

  it('rejects invalid password with a generic unauthorized error', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'eng.wang',
        password: 'WrongHorseBattery1!',
      })
      .expect(401);

    expect(response.body).toMatchObject({
      error: {
        code: 'UNAUTHORIZED',
        message: '用户名或密码错误',
      },
      meta: {
        request_id: expect.any(String),
      },
    });
  });

  it('rejects locked users', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'locked.user',
        password: 'CorrectHorseBattery1!',
      })
      .expect(423);

    expect(response.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('rejects disabled users', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'disabled.user',
        password: 'CorrectHorseBattery1!',
      })
      .expect(401);

    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects users/me without a bearer token', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .expect(401);

    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('returns users/me for a valid access token and reloads current user state', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'E1001',
        password: 'CorrectHorseBattery1!',
      })
      .expect(200);

    const response = await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${login.body.data.access_token}`)
      .expect(200);

    expect(response.body.data).toEqual(login.body.data.user);
  });

  it('rotates refresh tokens and revokes the old session', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'eng.wang',
        password: 'CorrectHorseBattery1!',
      })
      .expect(200);

    const firstCookie = login.headers['set-cookie'][0] as string;
    const firstSession = [...repository.sessions.values()][0];

    const refresh = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(200);

    expect(refresh.body.data.access_token).toEqual(expect.any(String));
    expect(repository.sessions.get(firstSession.id)?.revoked_at).toBeInstanceOf(
      Date,
    );
    expect(repository.sessions.size).toBe(2);
  });

  it('issues only one successor when two requests renew the same session', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'eng.wang',
        password: 'CorrectHorseBattery1!',
      })
      .expect(200);
    const firstCookie = login.headers['set-cookie'][0] as string;
    const firstSession = repository.firstSession();
    const findSession =
      repository.findSessionByRefreshTokenHash.bind(repository);
    const reads = Promise.withResolvers<void>();
    let readCount = 0;
    jest
      .spyOn(repository, 'findSessionByRefreshTokenHash')
      .mockImplementation(async (hash) => {
        // Both requests must observe the old session before either can claim it.
        const snapshot = await findSession(hash);
        if (++readCount === 2) reads.resolve();
        await reads.promise;
        return snapshot;
      });

    const responses = await Promise.all(
      [1, 2].map(() =>
        request(app.getHttpServer())
          .post('/api/v1/auth/refresh')
          .set('Cookie', firstCookie),
      ),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 401,
    ]);
    expect(repository.sessions.get(firstSession.id)?.revoked_at).toBeInstanceOf(
      Date,
    );
    expect(repository.sessions.size).toBe(2);
    expect(repository.activeSessionCount()).toBe(1);
  });

  it('rejects refresh for a soft-deleted user without rotating the session', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'eng.wang',
        password: 'CorrectHorseBattery1!',
      })
      .expect(200);

    const firstCookie = login.headers['set-cookie'][0] as string;
    const firstSession = repository.firstSession();

    repository.softDeleteUser('user-active', new Date('2026-09-07T00:00:00Z'));

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(401);

    expect(response.body).toMatchObject({
      error: {
        code: 'UNAUTHORIZED',
        message: '用户名或密码错误',
      },
      meta: {
        request_id: expect.any(String),
      },
    });
    expect(repository.sessions.size).toBe(1);
    expect(repository.activeSessionCount()).toBe(1);
    expect(repository.sessions.get(firstSession.id)?.revoked_at).toBeNull();
  });

  it('invalidates both previous token types after credentials change and accepts fresh ones', async () => {
    const credentials = {
      login_name: 'eng.wang',
      password: 'CorrectHorseBattery1!',
    };
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send(credentials)
      .expect(200);
    const user = repository.users.get('user-active')!;
    repository.users.set(user.id, { ...user, credential_version: 2 });

    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${login.body.data.access_token}`)
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', login.headers['set-cookie'][0] as string)
      .expect(401);

    const fresh = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send(credentials)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/users/me')
      .set('Authorization', `Bearer ${fresh.body.data.access_token}`)
      .expect(200);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', fresh.headers['set-cookie'][0] as string)
      .expect(200);
  });

  it('revokes a session on logout and clears the refresh cookie', async () => {
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: 'eng.wang',
        password: 'CorrectHorseBattery1!',
      })
      .expect(200);

    const firstCookie = login.headers['set-cookie'][0] as string;
    const firstSession = [...repository.sessions.values()][0];

    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', firstCookie)
      .expect(204);

    expect(repository.sessions.get(firstSession.id)?.revoked_at).toBeInstanceOf(
      Date,
    );
    expect(response.headers['set-cookie'][0]).toContain('Max-Age=0');
  });

  it('does not allow phone number as a login credential', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({
        login_name: '13900000000',
        password: 'CorrectHorseBattery1!',
      })
      .expect(401);

    expect(response.body.error.message).toBe('用户名或密码错误');
  });
});

async function seedUsers(
  repository: InMemoryAuthUserRepository,
  passwordHasher: PasswordHasher,
): Promise<void> {
  const passwordHash = await passwordHasher.hashPassword(
    'CorrectHorseBattery1!',
  );

  repository.users.set('user-active', {
    id: 'user-active',
    employee_no: 'E1001',
    login_name: 'eng.wang',
    display_name: '王工程师',
    phone: '13900000000',
    password_hash: passwordHash,
    status: 'ACTIVE',
    deleted_at: null,
    role: {
      code: 'ENGINEER',
    },
  } as AuthUserRecord);
  repository.users.set('user-locked', {
    id: 'user-locked',
    employee_no: 'E1002',
    login_name: 'locked.user',
    display_name: '锁定用户',
    password_hash: passwordHash,
    status: 'LOCKED',
    deleted_at: null,
    role: {
      code: 'ENGINEER',
    },
  });
  repository.users.set('user-disabled', {
    id: 'user-disabled',
    employee_no: 'E1003',
    login_name: 'disabled.user',
    display_name: '禁用用户',
    password_hash: passwordHash,
    status: 'DISABLED',
    deleted_at: null,
    role: {
      code: 'ENGINEER',
    },
  });
}
