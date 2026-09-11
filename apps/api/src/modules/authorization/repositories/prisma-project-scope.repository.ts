import { Injectable } from '@nestjs/common';

import { DatabaseService } from '../../../infrastructure/database/database.service';
import type { ProjectScopeRecord } from '../project-data-scope.types';
import type { ProjectScopeRepository } from './project-scope.repository';

@Injectable()
export class PrismaProjectScopeRepository implements ProjectScopeRepository {
  constructor(private readonly database: DatabaseService) {}

  async findProjectScope(
    projectId: string,
    userId: string,
  ): Promise<ProjectScopeRecord | null> {
    const project = await this.database.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        manager_id: true,
        deleted_at: true,
        members: {
          where: { user_id: userId },
          select: {
            joined_on: true,
            left_on: true,
            deleted_at: true,
          },
          take: 1,
        },
      },
    });

    if (!project) {
      return null;
    }

    const membership = project.members[0];

    return {
      id: project.id,
      manager_id: project.manager_id,
      deleted_at: project.deleted_at,
      membership: membership
        ? {
            joined_at: membership.joined_on,
            left_at: membership.left_on,
            deleted_at: membership.deleted_at,
          }
        : null,
    };
  }
}
