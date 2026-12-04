import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  DashboardAtRiskStage,
  DashboardSummary,
  IssueStatus,
  ProjectStatus,
  ProjectSummary,
  UserSummary,
} from '@wztk/contracts';

import { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { dateOnly } from '../projects/projects.service';

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const REPORT_ACTIVITY_DAYS = 7;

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
    const businessDate = dateOnly(new Date(now.getTime() + SHANGHAI_OFFSET_MS));
    const today = new Date(`${businessDate}T00:00:00.000Z`);
    const firstDay = shiftDay(today, 1 - REPORT_ACTIVITY_DAYS);
    const projectCountsQuery = this.database.project.groupBy({
      by: ['status'],
      where: projectFilter,
      _count: { _all: true },
    });
    const riskProjectsQuery = this.database.project.findMany({
      where: {
        AND: [
          projectFilter,
          {
            OR: [
              { status: { in: ['RISK', 'ABNORMAL'] } },
              { risk_level: { in: ['HIGH', 'CRITICAL'] } },
            ],
          },
        ],
      },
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
    });
    const issueCountsQuery = this.database.issue.groupBy({
      by: ['status'],
      where: { deleted_at: null, project: projectFilter },
      _count: { _all: true },
    });
    const reportCountsQuery = this.database.dailyReport.groupBy({
      by: ['report_date'],
      where: {
        deleted_at: null,
        report_date: { gte: firstDay, lt: shiftDay(today, 1) },
        project: projectFilter,
      },
      _count: { _all: true },
    });
    const overdueTasksQuery = this.database.task.count({
      where: {
        deleted_at: null,
        due_on: { lt: today },
        status: { notIn: ['DONE', 'CANCELLED'] },
        project: projectFilter,
      },
    });
    const overdueHighRiskIssuesQuery = this.database.issue.count({
      where: {
        deleted_at: null,
        project: projectFilter,
        status: { not: 'CLOSED' },
        risk_level: { in: ['HIGH', 'CRITICAL'] },
        due_on: { lt: today },
      },
    });
    const atRiskStageFilter = {
      deleted_at: null,
      project: {
        AND: [projectFilter, { status: { notIn: ['COMPLETED', 'ARCHIVED'] } }],
      },
      status: { notIn: ['DONE', 'CANCELLED'] },
      OR: [
        { status: 'BLOCKED' },
        { planned_end_on: { lt: today } },
        {
          expected_end_on: {
            gt: this.database.projectStage.fields.planned_end_on,
          },
        },
      ],
    } satisfies Prisma.ProjectStageWhereInput;
    const atRiskStageTotalQuery = this.database.projectStage.count({
      where: atRiskStageFilter,
    });
    const atRiskStagesQuery = this.database.projectStage.findMany({
      where: atRiskStageFilter,
      select: {
        id: true,
        name: true,
        status: true,
        blocker: true,
        planned_end_on: true,
        expected_end_on: true,
        owner: { select: { display_name: true } },
        project: { select: { id: true, project_no: true, name: true } },
      },
      orderBy: [
        { planned_end_on: 'asc' },
        { project_id: 'asc' },
        { sequence: 'asc' },
      ],
    });

    const [
      projectGroups,
      riskProjects,
      issueGroups,
      reportGroups,
      overdueTaskTotal,
      overdueHighRiskIssueTotal,
      atRiskStageTotal,
      atRiskStages,
    ] = await this.database.$transaction(
      [
        projectCountsQuery,
        riskProjectsQuery,
        issueCountsQuery,
        reportCountsQuery,
        overdueTasksQuery,
        overdueHighRiskIssuesQuery,
        atRiskStageTotalQuery,
        atRiskStagesQuery,
      ],
      { isolationLevel: 'RepeatableRead' },
    );

    const projectCounts: Record<ProjectStatus, number> = {
      NORMAL: 0,
      RISK: 0,
      ABNORMAL: 0,
      COMPLETED: 0,
      ARCHIVED: 0,
    };
    for (const group of projectGroups) {
      projectCounts[group.status] = group._count._all;
    }

    const issueCounts: Record<IssueStatus, number> = {
      OPEN: 0,
      ANALYZING: 0,
      RESOLVING: 0,
      VERIFYING: 0,
      CLOSED: 0,
    };
    for (const group of issueGroups) {
      issueCounts[group.status] = group._count._all;
    }

    const reportsByDay = new Map(
      reportGroups.map((group) => [
        dateOnly(group.report_date),
        group._count._all,
      ]),
    );
    const reportActivity = Array.from(
      { length: REPORT_ACTIVITY_DAYS },
      (_, i) => {
        const day = dateOnly(shiftDay(firstDay, i));
        return { business_date: day, report_total: reportsByDay.get(day) ?? 0 };
      },
    );

    return {
      business_date: businessDate,
      timezone: 'Asia/Shanghai',
      project_total: sumCounts(projectCounts),
      normal_project_total: projectCounts.NORMAL,
      risk_project_total: projectCounts.RISK,
      abnormal_project_total: projectCounts.ABNORMAL,
      today_report_total: reportsByDay.get(businessDate) ?? 0,
      open_issue_total: sumCounts(issueCounts) - issueCounts.CLOSED,
      overdue_task_total: overdueTaskTotal,
      project_status_counts: projectCounts,
      issue_status_counts: issueCounts,
      report_activity: reportActivity,
      risk_projects: riskProjects.map(toSummary),
      workflow_attention: {
        overdue_high_risk_issue_total: overdueHighRiskIssueTotal,
        awaiting_verification_total: issueCounts.VERIFYING,
        at_risk_stage_total: atRiskStageTotal,
        at_risk_stages: atRiskStages.map((stage): DashboardAtRiskStage => ({
          id: stage.id,
          name: stage.name,
          project_id: stage.project.id,
          project_no: stage.project.project_no,
          project_name: stage.project.name,
          ...(stage.planned_end_on
            ? { planned_end_on: dateOnly(stage.planned_end_on) }
            : {}),
          ...(stage.expected_end_on
            ? { expected_end_on: dateOnly(stage.expected_end_on) }
            : {}),
          ...(stage.owner
            ? { owner_display_name: stage.owner.display_name }
            : {}),
          ...(stage.blocker ? { blocker: stage.blocker } : {}),
          reason:
            stage.status === 'BLOCKED'
              ? 'BLOCKED'
              : stage.planned_end_on && stage.planned_end_on < today
                ? 'OVERDUE'
                : 'FORECAST_SLIP',
        })),
      },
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

function shiftDay(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

function sumCounts(counts: Readonly<Record<string, number>>): number {
  return Object.values(counts).reduce((total, value) => total + value, 0);
}
