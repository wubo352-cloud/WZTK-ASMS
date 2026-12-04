import {
  Controller,
  Get,
  type INestApplication,
  UseGuards,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  type PermissionCode,
  type RoleCode,
  type UserSummary,
} from '@wztk/contracts';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';

import { ApiErrorFilter } from '../../common/errors/api-error.filter';
import type { RequestWithContext } from '../../common/types/request-with-context';
import { DatabaseService } from '../../infrastructure/database/database.service';
import {
  ALL_PERMISSION_CODES,
  PermissionCodes,
  PROJECT_SCOPE_REPOSITORY,
} from './authorization.constants';
import { AuthorizationModule } from './authorization.module';
import { AuthorizationService } from './authorization.service';
import { RequirePermission } from './decorators/require-permission.decorator';
import { PermissionGuard } from './guards/permission.guard';
import { ProjectDataScopeService } from './project-data-scope.service';
import type { ProjectScopeRecord } from './project-data-scope.types';
import type { ProjectScopeRepository } from './repositories/project-scope.repository';

const AS_OF = new Date('2026-09-11T12:00:00.000Z');

@Controller('authorization-test')
class AuthorizationTestController {
  @Get('system-admin')
  @RequirePermission(PermissionCodes.SYSTEM_ADMIN)
  @UseGuards(PermissionGuard)
  protectedAction(): { readonly data: { readonly allowed: true } } {
    return { data: { allowed: true } };
  }

  @Get('work-report')
  @RequirePermission(PermissionCodes.DAILY_REPORT_CREATE)
  @UseGuards(PermissionGuard)
  workReport(): { readonly data: { readonly allowed: true } } {
    return { data: { allowed: true } };
  }
}

describe('Authorization runtime foundation', () => {
  describe('role permission mapping', () => {
    const authorization = new AuthorizationService();
    const expectedPermissions: Readonly<
      Record<RoleCode, readonly PermissionCode[]>
    > = {
      SYSTEM_ADMIN: ALL_PERMISSION_CODES,
      EXECUTIVE_VIEWER: [
        PermissionCodes.PROJECT_READ,
        PermissionCodes.PROJECT_MEMBER_READ,
        PermissionCodes.DAILY_REPORT_READ,
        PermissionCodes.DAILY_REPORT_EXPORT,
        PermissionCodes.ISSUE_READ,
        PermissionCodes.DASHBOARD_READ,
      ],
      AFTER_SALES_SUPERVISOR: ALL_PERMISSION_CODES.filter(
        (permission) => permission !== PermissionCodes.SYSTEM_ADMIN,
      ),
      PROJECT_MANAGER: [
        PermissionCodes.PROJECT_READ,
        PermissionCodes.PROJECT_MANAGE,
        PermissionCodes.PROJECT_MEMBER_READ,
        PermissionCodes.PROJECT_MEMBER_MANAGE,
        PermissionCodes.DAILY_REPORT_READ,
        PermissionCodes.DAILY_REPORT_CREATE,
        PermissionCodes.DAILY_REPORT_EXPORT,
        PermissionCodes.DAILY_REPORT_MANAGE,
        PermissionCodes.ISSUE_READ,
        PermissionCodes.ISSUE_CREATE,
        PermissionCodes.ISSUE_TRANSITION,
        PermissionCodes.ISSUE_ASSIGN_COMPANY,
        PermissionCodes.ISSUE_CLOSE,
        PermissionCodes.DASHBOARD_READ,
      ],
      ENGINEER: [
        PermissionCodes.PROJECT_READ,
        PermissionCodes.DAILY_REPORT_READ,
        PermissionCodes.DAILY_REPORT_CREATE,
        PermissionCodes.DAILY_REPORT_EXPORT,
        PermissionCodes.ISSUE_READ,
        PermissionCodes.ISSUE_CREATE,
        PermissionCodes.ISSUE_TRANSITION,
      ],
    };

    it.each(Object.entries(expectedPermissions))(
      'maps %s to its exact V1 permissions',
      (role, permissions) => {
        expect(authorization.permissionsForRole(role as RoleCode)).toEqual(
          permissions,
        );
      },
    );

    it('returns a stable FORBIDDEN exception for denied permissions', () => {
      expect(() =>
        authorization.assertPermission(
          'ENGINEER',
          PermissionCodes.PROJECT_MANAGE,
        ),
      ).toThrow(
        expect.objectContaining({
          response: {
            code: 'FORBIDDEN',
            message: '无权执行该操作',
          },
          status: 403,
        }),
      );
    });

    it('allows a project manager to read scoped Dashboard data but denies an engineer', () => {
      expect(
        authorization.hasPermission(
          'PROJECT_MANAGER',
          PermissionCodes.DASHBOARD_READ,
        ),
      ).toBe(true);
      expect(
        authorization.hasPermission('ENGINEER', PermissionCodes.DASHBOARD_READ),
      ).toBe(false);
    });

    it('prevents an executive viewer from creating or editing business records', () => {
      expect(() =>
        authorization.assertPermission(
          'EXECUTIVE_VIEWER',
          PermissionCodes.ISSUE_CREATE,
        ),
      ).toThrow(expect.objectContaining({ status: 403 }));
      expect(() =>
        authorization.assertPermission(
          'EXECUTIVE_VIEWER',
          PermissionCodes.DAILY_REPORT_MANAGE,
        ),
      ).toThrow(expect.objectContaining({ status: 403 }));
    });
  });

  describe('permission guard integration', () => {
    let app: INestApplication;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [AuthorizationModule],
        controllers: [AuthorizationTestController],
      })
        .overrideProvider(DatabaseService)
        .useValue({
          $connect: jest.fn(),
          $disconnect: jest.fn(),
        })
        .overrideProvider(PROJECT_SCOPE_REPOSITORY)
        .useValue({ findProjectScope: jest.fn() })
        .compile();

      app = moduleRef.createNestApplication();
      app.use(
        (rawRequest: Request, _response: Response, next: NextFunction) => {
          const contextRequest = rawRequest as RequestWithContext;
          const role = rawRequest.header('x-test-authenticated-role') as
            RoleCode | undefined;

          contextRequest.requestId = 'authorization-test-request';
          if (role) {
            contextRequest.user = buildUser(role);
            const custom = rawRequest.header('x-test-permissions');
            if (custom) {
              contextRequest.user = {
                ...contextRequest.user,
                permission_codes: custom.split(',') as PermissionCode[],
              };
            }
          }
          next();
        },
      );
      app.useGlobalFilters(new ApiErrorFilter());
      app.setGlobalPrefix('api/v1');
      await app.init();
    });

    afterAll(async () => {
      await app.close();
    });

    it('returns UNAUTHORIZED when no authenticated user was populated', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/authorization-test/system-admin')
        .expect(401);

      expect(response.body).toEqual({
        error: {
          code: 'UNAUTHORIZED',
          message: '未认证或凭证无效',
        },
        meta: {
          request_id: 'authorization-test-request',
        },
      });
    });

    it('returns the standard FORBIDDEN envelope for an authenticated denial', async () => {
      const response = await request(app.getHttpServer())
        .get('/api/v1/authorization-test/system-admin')
        .set('x-test-authenticated-role', 'ENGINEER')
        .expect(403);

      expect(response.body).toEqual({
        error: {
          code: 'FORBIDDEN',
          message: '无权执行该操作',
        },
        meta: {
          request_id: 'authorization-test-request',
        },
      });
    });

    it('uses the server-populated user role to permit the protected action', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/authorization-test/system-admin')
        .set('x-test-authenticated-role', 'SYSTEM_ADMIN')
        .expect(200, { data: { allowed: true } });
    });

    it('enforces per-person narrowing and cannot add system administration to a business role', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/authorization-test/work-report')
        .set('x-test-authenticated-role', 'ENGINEER')
        .set('x-test-permissions', PermissionCodes.PROJECT_READ)
        .expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/authorization-test/work-report')
        .set('x-test-authenticated-role', 'ENGINEER')
        .set('x-test-permissions', PermissionCodes.DAILY_REPORT_CREATE)
        .expect(200, { data: { allowed: true } });
      await request(app.getHttpServer())
        .get('/api/v1/authorization-test/system-admin')
        .set('x-test-authenticated-role', 'ENGINEER')
        .set('x-test-permissions', PermissionCodes.SYSTEM_ADMIN)
        .expect(403);
    });
  });

  describe('project data scope', () => {
    let repository: jest.Mocked<ProjectScopeRepository>;
    let scope: ProjectDataScopeService;

    beforeEach(() => {
      repository = {
        findProjectScope: jest.fn(),
      };
      scope = new ProjectDataScopeService(repository);
    });

    it.each([
      'SYSTEM_ADMIN',
      'EXECUTIVE_VIEWER',
      'AFTER_SALES_SUPERVISOR',
    ] as const)('%s can read every non-deleted project', async (role) => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({ managerId: 'another-user' }),
      );

      await expect(
        scope.canAccessProject(buildUser(role), 'project-1', 'READ', AS_OF),
      ).resolves.toBe(true);
    });

    it('lets a project manager read and manage a project they manage', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({ managerId: 'user-project-manager' }),
      );
      const user = buildUser('PROJECT_MANAGER');

      await expect(
        scope.canAccessProject(user, 'project-1', 'READ', AS_OF),
      ).resolves.toBe(true);
      await expect(
        scope.canAccessProject(user, 'project-1', 'MANAGE', AS_OF),
      ).resolves.toBe(true);
    });

    it('limits an otherwise global role to assigned projects in individual and query checks', async () => {
      const user = {
        ...buildUser('AFTER_SALES_SUPERVISOR'),
        project_scope: 'ASSIGNED' as const,
      };
      repository.findProjectScope.mockResolvedValue(buildProjectScope());
      await expect(
        scope.canAccessProject(user, 'project-1', 'READ', AS_OF),
      ).resolves.toBe(false);
      expect(scope.buildProjectFilter(user, 'MANAGE', AS_OF)).toEqual({
        deleted_at: null,
        OR: [
          { manager_id: user.id },
          {
            members: {
              some: expect.objectContaining({
                user_id: user.id,
                deleted_at: null,
              }),
            },
          },
        ],
      });
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({ membership: activeMembership() }),
      );
      await expect(
        scope.canAccessProject(user, 'project-1', 'MANAGE', AS_OF),
      ).resolves.toBe(true);
    });

    it('lets a project manager read by active membership but not manage', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({
          managerId: 'another-user',
          membership: activeMembership(),
        }),
      );
      const user = buildUser('PROJECT_MANAGER');

      await expect(
        scope.canAccessProject(user, 'project-1', 'READ', AS_OF),
      ).resolves.toBe(true);
      await expect(
        scope.canAccessProject(user, 'project-1', 'MANAGE', AS_OF),
      ).resolves.toBe(false);
    });

    it('lets an engineer read through active membership', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({ membership: activeMembership() }),
      );

      await expect(
        scope.canAccessProject(
          buildUser('ENGINEER'),
          'project-1',
          'READ',
          AS_OF,
        ),
      ).resolves.toBe(true);
    });

    it('denies an engineer who is not a project member', async () => {
      repository.findProjectScope.mockResolvedValue(buildProjectScope());

      await expect(
        scope.canAccessProject(
          buildUser('ENGINEER'),
          'project-1',
          'READ',
          AS_OF,
        ),
      ).resolves.toBe(false);
    });

    it('denies a soft-deleted project even to a global role', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({ deletedAt: new Date('2026-09-10T00:00:00Z') }),
      );

      await expect(
        scope.canAccessProject(
          buildUser('SYSTEM_ADMIN'),
          'project-1',
          'READ',
          AS_OF,
        ),
      ).resolves.toBe(false);
    });

    it('denies a soft-deleted project membership', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({
          membership: {
            ...activeMembership(),
            deleted_at: new Date('2026-09-10T00:00:00Z'),
          },
        }),
      );

      await expect(
        scope.canAccessProject(
          buildUser('ENGINEER'),
          'project-1',
          'READ',
          AS_OF,
        ),
      ).resolves.toBe(false);
    });

    it('denies an ended project membership', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({
          membership: {
            ...activeMembership(),
            left_at: new Date('2026-09-10T00:00:00Z'),
          },
        }),
      );

      await expect(
        scope.canAccessProject(
          buildUser('ENGINEER'),
          'project-1',
          'READ',
          AS_OF,
        ),
      ).resolves.toBe(false);
    });

    it('evaluates membership dates using the Asia/Shanghai business day', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({
          membership: {
            joined_at: new Date('2026-09-12T00:00:00Z'),
            left_at: null,
            deleted_at: null,
          },
        }),
      );

      await expect(
        scope.canAccessProject(
          buildUser('ENGINEER'),
          'project-1',
          'READ',
          new Date('2026-09-11T16:30:00Z'),
        ),
      ).resolves.toBe(true);
    });

    it('keeps executive and engineer manage scope empty', () => {
      expect(
        scope.buildProjectFilter(
          buildUser('EXECUTIVE_VIEWER'),
          'MANAGE',
          AS_OF,
        ),
      ).toEqual({ deleted_at: null, id: { in: [] } });
      expect(
        scope.buildProjectFilter(buildUser('ENGINEER'), 'MANAGE', AS_OF),
      ).toEqual({ deleted_at: null, id: { in: [] } });
    });

    it('builds a reusable active-membership filter for engineer reads', () => {
      expect(
        scope.buildProjectFilter(buildUser('ENGINEER'), 'READ', AS_OF),
      ).toEqual({
        deleted_at: null,
        members: {
          some: {
            user_id: 'user-engineer',
            deleted_at: null,
            joined_on: { lte: new Date('2026-09-11T00:00:00.000Z') },
            OR: [
              { left_on: null },
              { left_on: { gte: new Date('2026-09-11T00:00:00.000Z') } },
            ],
          },
        },
      });
    });

    it('returns FORBIDDEN when asserting a denied project scope', async () => {
      repository.findProjectScope.mockResolvedValue(buildProjectScope());

      await expect(
        scope.assertProjectAccess(
          buildUser('ENGINEER'),
          'project-1',
          'READ',
          AS_OF,
        ),
      ).rejects.toMatchObject({
        response: {
          code: 'FORBIDDEN',
          message: '无权访问该项目',
        },
        status: 403,
      });
    });

    it('prevents a project manager from business writes on a membership-only project', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({
          managerId: 'another-user',
          membership: activeMembership(),
        }),
      );

      await expect(
        scope.assertProjectBusinessWrite(
          buildUser('PROJECT_MANAGER'),
          'project-1',
          AS_OF,
        ),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('prevents an engineer from reading an unrelated project', async () => {
      repository.findProjectScope.mockResolvedValue(buildProjectScope());

      await expect(
        scope.assertProjectAccess(
          buildUser('ENGINEER'),
          'project-1',
          'READ',
          AS_OF,
        ),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('lets an engineer write business records only within an active membership', async () => {
      repository.findProjectScope.mockResolvedValue(
        buildProjectScope({ membership: activeMembership() }),
      );

      await expect(
        scope.assertProjectBusinessWrite(
          buildUser('ENGINEER'),
          'project-1',
          AS_OF,
        ),
      ).resolves.toBeUndefined();
    });
  });
});

function buildUser(role: RoleCode): UserSummary {
  return {
    id: `user-${role.toLowerCase().replaceAll('_', '-')}`,
    employee_no: 'TEST-001',
    login_name: 'test.user',
    display_name: '测试用户',
    role_code: role,
    status: 'ACTIVE',
  };
}

function activeMembership() {
  return {
    joined_at: new Date('2026-09-01T00:00:00Z'),
    left_at: null,
    deleted_at: null,
  };
}

function buildProjectScope(
  overrides: {
    readonly managerId?: string;
    readonly deletedAt?: Date | null;
    readonly membership?: ProjectScopeRecord['membership'];
  } = {},
): ProjectScopeRecord {
  return {
    id: 'project-1',
    manager_id: overrides.managerId ?? 'another-user',
    deleted_at: overrides.deletedAt ?? null,
    membership: overrides.membership ?? null,
  };
}
