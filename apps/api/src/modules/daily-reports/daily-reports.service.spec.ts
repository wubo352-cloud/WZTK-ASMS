import { Prisma } from '@prisma/client';
import type { CreateDailyReportRequest, UserSummary } from '@wztk/contracts';

import type { DatabaseService } from '../../infrastructure/database/database.service';
import type { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { DailyReportsService } from './daily-reports.service';

const engineer = {
  id: 'engineer',
  display_name: '现场工程师',
  employee_no: 'T001',
  login_name: 'engineer.local',
  role_code: 'ENGINEER',
} satisfies UserSummary;

const req = {
  project_id: 'project',
  stage_id: 'stage',
  report_date: '2026-12-02',
  work_type: 'ONSITE',
  content: '检查接近开关触发记录',
  problem_flag: false,
  tomorrow_plan: '复测并交接结果',
  client_request_id: 'stable-report-request',
} satisfies CreateDailyReportRequest;

const linkedIssue = {
  id: 'issue-1',
  project_id: 'project',
  issue_no: 'ISS-001',
  title: '到位信号偶发丢失',
  status: 'OPEN',
};

const reportRow = {
  id: 'report',
  ...req,
  report_date: new Date('2026-12-02'),
  author_id: engineer.id,
  author: { display_name: engineer.display_name },
  progress_percent: null,
  customer_feedback: null,
  submitted_at: new Date('2026-12-02T09:00:00Z'),
  deleted_at: null,
  version: 1,
  issue_links: [{ issue: linkedIssue }],
};

function setup() {
  const tx = {
    project: { findFirst: jest.fn().mockResolvedValue({ id: 'project' }) },
    projectStage: { findFirst: jest.fn().mockResolvedValue({ id: 'stage' }) },
    issue: { count: jest.fn().mockResolvedValue(1) },
    dailyReport: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest
        .fn()
        .mockResolvedValue({ id: 'report', author_id: engineer.id }),
      create: jest.fn().mockResolvedValue({ ...reportRow, problem_flag: true }),
      findUniqueOrThrow: jest.fn().mockResolvedValue(reportRow),
      update: jest
        .fn()
        .mockResolvedValue({ ...reportRow, problem_flag: true, version: 2 }),
    },
    dailyReportIssue: { createMany: jest.fn().mockResolvedValue({ count: 1 }) },
  };
  const db = {
    dailyReport: { findUnique: jest.fn(), findMany: jest.fn() },
    $transaction: jest.fn(
      (read: (transaction: typeof tx) => Promise<unknown>) => read(tx),
    ),
  };
  const scope = {
    assertProjectAccess: jest.fn().mockResolvedValue(undefined),
    assertProjectBusinessWrite: jest.fn().mockResolvedValue(undefined),
    buildProjectFilter: jest.fn().mockReturnValue({ deleted_at: null }),
  };
  return {
    service: new DailyReportsService(
      db as unknown as DatabaseService,
      scope as unknown as ProjectDataScopeService,
    ),
    db,
    scope,
    tx,
  };
}

describe('DailyReportsService issue links', () => {
  it('validates and deduplicates issue ids before creating the report and links in the same transaction', async () => {
    const { service, tx } = setup();

    const result = await service.create(engineer, 'project', {
      ...req,
      issue_ids: [linkedIssue.id, linkedIssue.id],
    });

    expect(tx.issue.count).toHaveBeenCalledWith({
      where: {
        id: { in: [linkedIssue.id] },
        project_id: 'project',
        deleted_at: null,
      },
    });
    expect(tx.dailyReport.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          problem_flag: true,
          issue_links: {
            create: [{ issue_id: linkedIssue.id, created_by: engineer.id }],
          },
        }),
      }),
    );
    expect(result).toMatchObject({
      author_display_name: engineer.display_name,
      linked_issues: [{ id: linkedIssue.id, issue_no: linkedIssue.issue_no }],
      problem_flag: true,
    });
    expect(result.progress_percent).toBeUndefined();
  });

  it('rejects a missing, soft-deleted, or out-of-project issue before writing any report', async () => {
    const { service, tx } = setup();
    tx.issue.count.mockResolvedValue(0);

    await expect(
      service.create(engineer, 'project', {
        ...req,
        issue_ids: ['not-available'],
      }),
    ).rejects.toMatchObject({ status: 400 });

    expect(tx.dailyReport.create).not.toHaveBeenCalled();
  });

  it('returns a previously committed report and its links without replaying writes', async () => {
    const { service, tx } = setup();
    tx.dailyReport.findUnique.mockResolvedValue(reportRow);

    const result = await service.create(engineer, 'project', {
      ...req,
      issue_ids: [linkedIssue.id],
    });

    expect(result.id).toBe(reportRow.id);
    expect(result.linked_issues).toHaveLength(1);
    expect(tx.issue.count).not.toHaveBeenCalled();
    expect(tx.dailyReport.create).not.toHaveBeenCalled();
  });

  it('recovers the committed report when a concurrent retry wins the request id', async () => {
    const { service, db, tx } = setup();
    tx.dailyReport.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );
    db.dailyReport.findUnique.mockResolvedValue(reportRow);

    const result = await service.create(engineer, 'project', req);

    expect(result.id).toBe(reportRow.id);
    expect(db.dailyReport.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { client_request_id: req.client_request_id },
      }),
    );
  });

  it('applies the report ownership requirement for engineers and management scope for project managers', async () => {
    const { service, scope, tx } = setup();
    tx.dailyReport.findFirst.mockResolvedValue({
      id: 'report',
      author_id: 'other',
    });

    await expect(
      service.linkIssue(engineer, 'project', 'report', linkedIssue.id),
    ).rejects.toMatchObject({ status: 403 });
    expect(tx.dailyReportIssue.createMany).not.toHaveBeenCalled();

    const manager = {
      ...engineer,
      id: 'manager',
      role_code: 'PROJECT_MANAGER',
    } as const;
    const result = await service.linkIssue(
      manager,
      'project',
      'report',
      linkedIssue.id,
    );
    expect(scope.buildProjectFilter).toHaveBeenCalledWith(manager, 'MANAGE');
    expect(tx.dailyReportIssue.createMany).toHaveBeenCalledWith({
      data: {
        daily_report_id: 'report',
        issue_id: linkedIssue.id,
        created_by: manager.id,
      },
      skipDuplicates: true,
    });
    expect(result).toMatchObject({ version: 2, problem_flag: true });
  });

  it('preserves the report version when an existing link is retried', async () => {
    const { service, tx } = setup();
    tx.dailyReportIssue.createMany.mockResolvedValue({ count: 0 });

    const result = await service.linkIssue(
      engineer,
      'project',
      'report',
      linkedIssue.id,
    );

    expect(result.version).toBe(1);
    expect(tx.dailyReport.update).not.toHaveBeenCalled();
  });
});
