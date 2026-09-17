import { Injectable } from '@nestjs/common';
import type {
  DashboardSummary,
  ProjectSummary,
  UserSummary,
} from '@wztk/contracts';

import { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { dateOnly } from '../projects/projects.service';

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

@Injectable()
export class DashboardService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projectScope: ProjectDataScopeService,
  ) {}

  async summary(
    user: UserSummary,
    now = new Date(),
  ): Promise<DashboardSummary> {
    const projectFilter = this.projectScope.buildProjectFilter(
      user,
      'READ',
      now,
    );
    const { start, end, businessDate } = shanghaiDay(now);
    const [projects, todayReportTotal, openIssueTotal, overdueTaskTotal] =
      await Promise.all([
        this.database.project.findMany({
          where: projectFilter,
          orderBy: [{ risk_level: 'desc' }, { updated_at: 'desc' }],
          select: {
            id: true,
            project_no: true,
            name: true,
            customer_id: true,
            manager_id: true,
            status: true,
            risk_level: true,
            planned_end_on: true,
            version: true,
          },
        }),
        this.database.dailyReport.count({
          where: {
            deleted_at: null,
            report_date: { gte: start, lt: end },
            project: projectFilter,
          },
        }),
        this.database.issue.count({
          where: {
            deleted_at: null,
            status: { not: 'CLOSED' },
            project: projectFilter,
          },
        }),
        this.database.task.count({
          where: {
            deleted_at: null,
            due_on: { lt: start },
            status: { notIn: ['DONE', 'CANCELLED'] },
            project: projectFilter,
          },
        }),
      ]);

    const summaries = projects.map(toSummary);
    return {
      business_date: businessDate,
      timezone: 'Asia/Shanghai',
      project_total: summaries.length,
      normal_project_total: summaries.filter((item) => item.status === 'NORMAL')
        .length,
      risk_project_total: summaries.filter((item) => item.status === 'RISK')
        .length,
      abnormal_project_total: summaries.filter(
        (item) => item.status === 'ABNORMAL',
      ).length,
      today_report_total: todayReportTotal,
      open_issue_total: openIssueTotal,
      overdue_task_total: overdueTaskTotal,
      risk_projects: summaries.filter(
        (item) =>
          item.status === 'RISK' ||
          item.status === 'ABNORMAL' ||
          ['HIGH', 'CRITICAL'].includes(item.risk_level),
      ),
    };
  }
}

function toSummary(project: {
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

function shanghaiDay(value: Date) {
  const shifted = new Date(value.getTime() + SHANGHAI_OFFSET_MS);
  const businessDate = shifted.toISOString().slice(0, 10);
  const start = new Date(`${businessDate}T00:00:00.000Z`);
  return {
    businessDate,
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
}
