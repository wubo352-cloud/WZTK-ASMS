import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { ProjectAccessMode, RoleCode, UserSummary } from '@wztk/contracts';

import { PROJECT_SCOPE_REPOSITORY } from './authorization.constants';
import type {
  ProjectMembershipScopeRecord,
  ProjectScopeFilter,
} from './project-data-scope.types';
import type { ProjectScopeRepository } from './repositories/project-scope.repository';

type ProjectScopeUser = Pick<UserSummary, 'id' | 'role_code' | 'project_scope'>;

const SHANGHAI_UTC_OFFSET_MILLISECONDS = 8 * 60 * 60 * 1000;

@Injectable()
export class ProjectDataScopeService {
  constructor(
    @Inject(PROJECT_SCOPE_REPOSITORY)
    private readonly repository: ProjectScopeRepository,
  ) {}

  async canAccessProject(
    user: ProjectScopeUser,
    projectId: string,
    mode: ProjectAccessMode,
    asOf = new Date(),
  ): Promise<boolean> {
    const project = await this.repository.findProjectScope(projectId, user.id);

    if (!project || project.deleted_at) {
      return false;
    }

    if (this.hasGlobalScope(user.role_code, mode)) {
      return (
        user.project_scope !== 'ASSIGNED' ||
        user.role_code === 'SYSTEM_ADMIN' ||
        project.manager_id === user.id ||
        this.isActiveMembership(project.membership, asOf)
      );
    }

    if (user.role_code === 'PROJECT_MANAGER') {
      if (project.manager_id === user.id) {
        return true;
      }

      return (
        mode === 'READ' && this.isActiveMembership(project.membership, asOf)
      );
    }

    return (
      user.role_code === 'ENGINEER' &&
      mode === 'READ' &&
      this.isActiveMembership(project.membership, asOf)
    );
  }

  async assertProjectAccess(
    user: ProjectScopeUser,
    projectId: string,
    mode: ProjectAccessMode,
    asOf = new Date(),
  ): Promise<void> {
    if (!(await this.canAccessProject(user, projectId, mode, asOf))) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: '无权访问该项目',
      });
    }
  }

  async assertProjectBusinessWrite(
    user: ProjectScopeUser,
    projectId: string,
    asOf = new Date(),
  ): Promise<void> {
    await this.assertProjectAccess(
      user,
      projectId,
      user.role_code === 'PROJECT_MANAGER' ? 'MANAGE' : 'READ',
      asOf,
    );
  }

  buildProjectFilter(
    user: ProjectScopeUser,
    mode: ProjectAccessMode,
    asOf = new Date(),
  ): ProjectScopeFilter {
    if (this.hasGlobalScope(user.role_code, mode)) {
      if (
        user.project_scope === 'ASSIGNED' &&
        user.role_code !== 'SYSTEM_ADMIN'
      ) {
        return this.assignedFilter(user.id, asOf);
      }
      return { deleted_at: null };
    }

    if (user.role_code === 'PROJECT_MANAGER') {
      if (mode === 'MANAGE') {
        return {
          deleted_at: null,
          manager_id: user.id,
        };
      }

      return this.assignedFilter(user.id, asOf);
    }

    if (user.role_code === 'ENGINEER' && mode === 'READ') {
      return {
        deleted_at: null,
        members: {
          some: this.activeMembershipFilter(user.id, asOf),
        },
      };
    }

    return {
      deleted_at: null,
      id: { in: [] },
    };
  }

  private hasGlobalScope(role: RoleCode, mode: ProjectAccessMode): boolean {
    if (role === 'SYSTEM_ADMIN' || role === 'AFTER_SALES_SUPERVISOR') {
      return true;
    }

    return role === 'EXECUTIVE_VIEWER' && mode === 'READ';
  }

  private assignedFilter(userId: string, asOf: Date): ProjectScopeFilter {
    return {
      deleted_at: null,
      OR: [
        { manager_id: userId },
        { members: { some: this.activeMembershipFilter(userId, asOf) } },
      ],
    };
  }

  private isActiveMembership(
    membership: ProjectMembershipScopeRecord | null,
    asOf: Date,
  ): boolean {
    if (!membership || membership.deleted_at) {
      return false;
    }

    const businessDate = this.startOfShanghaiBusinessDay(asOf);
    return (
      membership.joined_at <= businessDate &&
      (!membership.left_at || membership.left_at >= businessDate)
    );
  }

  private activeMembershipFilter(
    userId: string,
    asOf: Date,
  ): Prisma.ProjectMemberWhereInput {
    const businessDate = this.startOfShanghaiBusinessDay(asOf);

    return {
      user_id: userId,
      deleted_at: null,
      joined_on: { lte: businessDate },
      OR: [{ left_on: null }, { left_on: { gte: businessDate } }],
    };
  }

  private startOfShanghaiBusinessDay(value: Date): Date {
    const shanghaiTime = new Date(
      value.getTime() + SHANGHAI_UTC_OFFSET_MILLISECONDS,
    );

    return new Date(
      Date.UTC(
        shanghaiTime.getUTCFullYear(),
        shanghaiTime.getUTCMonth(),
        shanghaiTime.getUTCDate(),
      ),
    );
  }
}
