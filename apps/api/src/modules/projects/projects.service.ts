import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  ProjectDetail,
  ProjectSummary,
  UserSummary,
} from '@wztk/contracts';

import { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';

@Injectable()
export class ProjectsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projectScope: ProjectDataScopeService,
  ) {}

  async list(user: UserSummary): Promise<readonly ProjectSummary[]> {
    const projects = await this.database.project.findMany({
      where: this.projectScope.buildProjectFilter(user, 'READ'),
      orderBy: [{ risk_level: 'desc' }, { updated_at: 'desc' }],
      select: projectSummarySelect,
    });

    return projects.map(toProjectSummary);
  }

  async detail(user: UserSummary, projectId: string): Promise<ProjectDetail> {
    await this.projectScope.assertProjectAccess(user, projectId, 'READ');

    const project = await this.database.project.findFirst({
      where: { id: projectId, deleted_at: null },
      select: {
        ...projectSummarySelect,
        description: true,
        customer: {
          select: { id: true, customer_code: true, name: true },
        },
        manager: { select: { id: true, display_name: true } },
        members: {
          where: { deleted_at: null },
          orderBy: { joined_on: 'asc' },
          select: {
            id: true,
            project_id: true,
            user_id: true,
            member_role: true,
            joined_on: true,
            left_on: true,
            user: { select: { display_name: true } },
          },
        },
        stages: {
          where: { deleted_at: null },
          orderBy: { sequence: 'asc' },
          select: {
            id: true,
            sequence: true,
            name: true,
            status: true,
            planned_end_on: true,
          },
        },
      },
    });

    if (!project) {
      throw new NotFoundException({ code: 'NOT_FOUND', message: '项目不存在' });
    }

    return {
      ...toProjectSummary(project),
      ...(project.description ? { description: project.description } : {}),
      customer: project.customer,
      manager: project.manager,
      members: project.members.map((member) => ({
        id: member.id,
        project_id: member.project_id,
        user_id: member.user_id,
        display_name: member.user.display_name,
        member_role: member.member_role,
        joined_on: dateOnly(member.joined_on),
        ...(member.left_on ? { left_on: dateOnly(member.left_on) } : {}),
      })),
      stages: project.stages.map((stage) => ({
        id: stage.id,
        sequence: stage.sequence,
        name: stage.name,
        status: stage.status,
        ...(stage.planned_end_on
          ? { planned_end_on: dateOnly(stage.planned_end_on) }
          : {}),
      })),
    };
  }
}

const projectSummarySelect = {
  id: true,
  project_no: true,
  name: true,
  customer_id: true,
  manager_id: true,
  status: true,
  risk_level: true,
  planned_end_on: true,
  version: true,
} as const;

function toProjectSummary(project: {
  id: string;
  project_no: string;
  name: string;
  customer_id: string;
  manager_id: string;
  status: ProjectSummary['status'];
  risk_level: ProjectSummary['risk_level'];
  planned_end_on: Date | null;
  version: number;
}): ProjectSummary {
  return {
    id: project.id,
    project_no: project.project_no,
    name: project.name,
    customer_id: project.customer_id,
    manager_id: project.manager_id,
    status: project.status,
    risk_level: project.risk_level,
    ...(project.planned_end_on
      ? { planned_end_on: dateOnly(project.planned_end_on) }
      : {}),
    version: project.version,
  };
}

export function dateOnly(value: Date): string {
  return value.toISOString().slice(0, 10);
}
