import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type {
  CreateDailyReportRequest,
  DailyReportSummary,
  ReportWorkType,
  UserSummary,
} from '@wztk/contracts';

import {
  enumValue,
  invalid,
  isoDate,
  optionalText,
  requiredText,
} from '../../common/validation/request-validation';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { dateOnly } from '../projects/projects.service';

const WORK_TYPES: readonly ReportWorkType[] = [
  'ONSITE',
  'REMOTE',
  'TRAVEL',
  'SUPPORT',
  'OTHER',
];
const MAX_ISSUES_PER_REPORT_SUBMISSION = 50;

export const reportInclude = {
  author: { select: { display_name: true } },
  issue_links: {
    where: { issue: { deleted_at: null } },
    orderBy: [{ created_at: 'asc' }, { issue_id: 'asc' }],
    select: {
      issue: {
        select: {
          id: true,
          issue_no: true,
          project_id: true,
          title: true,
          status: true,
        },
      },
    },
  },
} satisfies Prisma.DailyReportInclude;

type ReportWithLinks = Prisma.DailyReportGetPayload<{
  include: typeof reportInclude;
}>;

@Injectable()
export class DailyReportsService {
  constructor(
    private readonly database: DatabaseService,
    private readonly projectScope: ProjectDataScopeService,
  ) {}

  async list(
    user: UserSummary,
    projectId: string,
  ): Promise<readonly DailyReportSummary[]> {
    await this.projectScope.assertProjectAccess(user, projectId, 'READ');
    const reports = await this.database.dailyReport.findMany({
      where: { project_id: projectId, deleted_at: null },
      orderBy: [{ report_date: 'desc' }, { submitted_at: 'desc' }],
      include: reportInclude,
    });
    return reports.map(toDailyReportSummary);
  }

  async create(
    user: UserSummary,
    projectId: string,
    body: CreateDailyReportRequest,
  ): Promise<DailyReportSummary> {
    if (!body || typeof body !== 'object') {
      invalid('body', '必须提供日报内容');
    }
    await this.assertWrite(user, projectId);
    if (body.project_id !== projectId) {
      invalid('project_id', '必须与路径中的项目一致');
    }

    const { issue_ids, ...report } = this.validate(body);
    try {
      return await this.database.$transaction(async (transaction) => {
        await this.assertProjectInTransaction(transaction, user, projectId);
        const existing = await transaction.dailyReport.findUnique({
          where: { client_request_id: report.client_request_id },
          include: reportInclude,
        });
        if (existing) {
          return reuseExisting(existing, user, projectId);
        }

        const stage = await transaction.projectStage.findFirst({
          where: {
            id: report.stage_id,
            project_id: projectId,
            deleted_at: null,
          },
          select: { id: true },
        });
        if (!stage) {
          invalid('stage_id', '阶段不属于当前项目');
        }
        await validateIssues(transaction, projectId, issue_ids);

        const created = await transaction.dailyReport.create({
          data: {
            ...report,
            project_id: projectId,
            author_id: user.id,
            problem_flag: report.problem_flag || issue_ids.length > 0,
            created_by: user.id,
            updated_by: user.id,
            issue_links: {
              create: issue_ids.map((issue_id) => ({
                issue_id,
                created_by: user.id,
              })),
            },
          },
          include: reportInclude,
        });
        return toDailyReportSummary(created);
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        // A concurrent retry may have committed the same request while this write ran.
        await this.assertWrite(user, projectId);
        const existing = await this.database.dailyReport.findUnique({
          where: { client_request_id: report.client_request_id },
          include: reportInclude,
        });
        if (existing) {
          return reuseExisting(existing, user, projectId);
        }
      }
      throw error;
    }
  }

  async linkIssue(
    user: UserSummary,
    projectId: string,
    reportId: string,
    issueId: string,
  ): Promise<DailyReportSummary> {
    await this.assertWrite(user, projectId);
    return this.database.$transaction(
      async (transaction) => {
        await this.assertProjectInTransaction(transaction, user, projectId);
        const report = await transaction.dailyReport.findFirst({
          where: { id: reportId, project_id: projectId, deleted_at: null },
          select: { id: true, author_id: true },
        });
        if (!report) {
          throw new NotFoundException({
            code: 'NOT_FOUND',
            message: '找不到该项目的日报',
          });
        }
        if (user.role_code === 'ENGINEER' && report.author_id !== user.id) {
          throw new ForbiddenException({
            code: 'FORBIDDEN',
            message: '工程师只能关联自己提交的日报',
          });
        }
        await validateIssues(transaction, projectId, [issueId]);
        const linked = await transaction.dailyReportIssue.createMany({
          data: {
            daily_report_id: reportId,
            issue_id: issueId,
            created_by: user.id,
          },
          skipDuplicates: true,
        });
        if (linked.count === 0) {
          return toDailyReportSummary(
            await transaction.dailyReport.findUniqueOrThrow({
              where: { id: reportId, project_id: projectId, deleted_at: null },
              include: reportInclude,
            }),
          );
        }
        return toDailyReportSummary(
          await transaction.dailyReport.update({
            where: { id: reportId, project_id: projectId, deleted_at: null },
            data: {
              problem_flag: true,
              version: { increment: 1 },
              updated_by: user.id,
            },
            include: reportInclude,
          }),
        );
      },
      { isolationLevel: 'ReadCommitted' },
    );
  }

  private assertWrite(user: UserSummary, projectId: string) {
    if (user.role_code === 'EXECUTIVE_VIEWER') {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: '无权写入该项目的日报',
      });
    }
    return this.projectScope.assertProjectBusinessWrite(user, projectId);
  }

  private async assertProjectInTransaction(
    transaction: Prisma.TransactionClient,
    user: UserSummary,
    projectId: string,
  ) {
    const filter = this.projectScope.buildProjectFilter(
      user,
      user.role_code === 'PROJECT_MANAGER' ? 'MANAGE' : 'READ',
    );
    const project = await transaction.project.findFirst({
      where: { AND: [{ id: projectId }, filter] },
      select: { id: true },
    });
    if (!project) {
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: '无权写入该项目的日报',
      });
    }
  }

  private validate(body: CreateDailyReportRequest) {
    const progress = body.progress_percent;
    if (
      progress !== undefined &&
      (!Number.isInteger(progress) || progress < 0 || progress > 100)
    ) {
      invalid('progress_percent', '必须为 0-100 的整数');
    }
    if (typeof body.problem_flag !== 'boolean') {
      invalid('problem_flag', '必须为布尔值');
    }

    return {
      stage_id: requiredText(body.stage_id, 'stage_id', 36),
      report_date: isoDate(body.report_date, 'report_date'),
      work_type: enumValue(body.work_type, 'work_type', WORK_TYPES),
      content: requiredText(body.content, 'content', 10000),
      progress_percent: progress,
      problem_flag: body.problem_flag,
      customer_feedback: optionalText(
        body.customer_feedback,
        'customer_feedback',
        10000,
      ),
      tomorrow_plan: requiredText(body.tomorrow_plan, 'tomorrow_plan', 10000),
      client_request_id: requiredText(
        body.client_request_id,
        'client_request_id',
        80,
      ),
      issue_ids: readIssueIds(body.issue_ids),
    };
  }
}

function readIssueIds(value: unknown): readonly string[] {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.length > MAX_ISSUES_PER_REPORT_SUBMISSION
  ) {
    invalid('issue_ids', '关联问题必须是最多 50 项的列表');
  }
  return [...new Set(value.map((id) => requiredText(id, 'issue_ids', 36)))];
}

async function validateIssues(
  transaction: Prisma.TransactionClient,
  projectId: string,
  issueIds: readonly string[],
) {
  if (issueIds.length === 0) return;
  const count = await transaction.issue.count({
    where: {
      id: { in: [...issueIds] },
      project_id: projectId,
      deleted_at: null,
    },
  });
  if (count !== issueIds.length) {
    invalid('issue_ids', '只能关联当前项目中仍有效的问题');
  }
}

function reuseExisting(
  report: ReportWithLinks,
  user: UserSummary,
  projectId: string,
): DailyReportSummary {
  if (
    report.deleted_at ||
    report.project_id !== projectId ||
    report.author_id !== user.id
  ) {
    throw new ConflictException({
      code: 'VERSION_CONFLICT',
      message: 'client_request_id 已被使用',
    });
  }
  return toDailyReportSummary(report);
}

export function toDailyReportSummary(
  report: ReportWithLinks,
): DailyReportSummary {
  return {
    id: report.id,
    project_id: report.project_id,
    stage_id: report.stage_id,
    author_id: report.author_id,
    author_display_name: report.author.display_name,
    report_date: dateOnly(report.report_date),
    work_type: report.work_type,
    content: report.content,
    ...(report.progress_percent === null
      ? {}
      : { progress_percent: report.progress_percent }),
    problem_flag: report.problem_flag,
    ...(report.customer_feedback
      ? { customer_feedback: report.customer_feedback }
      : {}),
    tomorrow_plan: report.tomorrow_plan,
    submitted_at: report.submitted_at.toISOString(),
    linked_issues: report.issue_links
      .map(({ issue }) => issue)
      .filter((issue) => issue.project_id === report.project_id)
      .map(({ id, issue_no, title, status }) => ({
        id,
        issue_no,
        title,
        status,
      })),
    version: report.version,
  };
}
