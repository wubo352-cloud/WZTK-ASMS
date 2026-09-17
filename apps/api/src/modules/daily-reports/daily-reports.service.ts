import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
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
    });
    return reports.map(toSummary);
  }

  async create(
    user: UserSummary,
    projectId: string,
    body: CreateDailyReportRequest,
  ): Promise<DailyReportSummary> {
    if (!body || typeof body !== 'object') {
      invalid('body', '必须提供日报内容');
    }
    await this.projectScope.assertProjectBusinessWrite(user, projectId);
    if (body.project_id !== projectId) {
      invalid('project_id', '必须与路径中的项目一致');
    }

    const input = this.validate(body);
    const existing = await this.database.dailyReport.findUnique({
      where: { client_request_id: input.client_request_id },
    });
    if (existing) {
      if (
        !existing.deleted_at &&
        existing.project_id === projectId &&
        existing.author_id === user.id
      ) {
        return toSummary(existing);
      }
      throw new ConflictException({
        code: 'VERSION_CONFLICT',
        message: 'client_request_id 已被使用',
      });
    }

    const stage = await this.database.projectStage.findFirst({
      where: { id: input.stage_id, project_id: projectId, deleted_at: null },
      select: { id: true },
    });
    if (!stage) {
      throw new BadRequestException({
        code: 'VALIDATION_ERROR',
        message: '请求参数不正确',
        fields: [{ field: 'stage_id', message: '阶段不属于当前项目' }],
      });
    }

    const created = await this.database.dailyReport.create({
      data: {
        project_id: projectId,
        stage_id: input.stage_id,
        author_id: user.id,
        report_date: input.report_date,
        work_type: input.work_type,
        content: input.content,
        progress_percent: input.progress_percent,
        problem_flag: input.problem_flag,
        customer_feedback: input.customer_feedback,
        tomorrow_plan: input.tomorrow_plan,
        client_request_id: input.client_request_id,
        created_by: user.id,
        updated_by: user.id,
      },
    });
    return toSummary(created);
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
    };
  }
}

function toSummary(report: {
  id: string;
  project_id: string;
  stage_id: string;
  author_id: string;
  report_date: Date;
  work_type: ReportWorkType;
  content: string;
  progress_percent: number | null;
  problem_flag: boolean;
  customer_feedback: string | null;
  tomorrow_plan: string;
  submitted_at: Date;
  version: number;
}): DailyReportSummary {
  return {
    id: report.id,
    project_id: report.project_id,
    stage_id: report.stage_id,
    author_id: report.author_id,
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
    version: report.version,
  };
}
