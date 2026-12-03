import type { UserSummary } from '@wztk/contracts';

import type { DatabaseService } from '../../infrastructure/database/database.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { DashboardService } from './dashboard.service';

describe('Dashboard overview', () => {
  const manager: UserSummary = {
    id: 'test-manager',
    employee_no: 'TEST-1',
    login_name: 'test-manager',
    display_name: '测试负责人',
    role_code: 'PROJECT_MANAGER',
    status: 'ACTIVE',
  };
  const db = {
    project: { groupBy: jest.fn(), findMany: jest.fn() },
    issue: { groupBy: jest.fn(), count: jest.fn() },
    projectStage: {
      count: jest.fn(),
      findMany: jest.fn(),
      fields: { planned_end_on: '<planned_date_field>' },
    },
    dailyReport: { groupBy: jest.fn() },
    task: { count: jest.fn() },
    $transaction: jest.fn((queries: Promise<unknown>[]) =>
      Promise.all(queries),
    ),
  };
  const scope = new ProjectDataScopeService({ findProjectScope: jest.fn() });
  const dashboard = new DashboardService(
    db as unknown as DatabaseService,
    scope,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    db.project.groupBy.mockResolvedValue([]);
    db.project.findMany.mockResolvedValue([]);
    db.issue.groupBy.mockResolvedValue([]);
    db.dailyReport.groupBy.mockResolvedValue([]);
    db.task.count.mockResolvedValue(0);
    db.issue.count.mockResolvedValue(0);
    db.projectStage.count.mockResolvedValue(0);
    db.projectStage.findMany.mockResolvedValue([]);
  });

  it.each([
    ['2026-12-31T15:59:59.999Z', '2026-12-25', '2026-12-31', '2027-01-01'],
    ['2026-12-31T16:00:00.000Z', '2026-12-26', '2027-01-01', '2027-01-02'],
  ])(
    'uses seven Shanghai business days at %s and fills missing counts',
    async (instant, firstDay, today, nextDay) => {
      const result = await dashboard.summary(manager, new Date(instant));

      expect(result.business_date).toBe(today);
      expect(result.report_activity).toHaveLength(7);
      expect(result.report_activity[0]).toEqual({
        business_date: firstDay,
        report_total: 0,
      });
      expect(result.report_activity.at(-1)).toEqual({
        business_date: today,
        report_total: 0,
      });
      expect(
        result.report_activity.every(({ report_total }) => report_total === 0),
      ).toBe(true);
      expect(result.today_report_total).toBe(0);
      expect(db.dailyReport.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          by: ['report_date'],
          where: expect.objectContaining({
            report_date: { gte: new Date(firstDay), lt: new Date(nextDay) },
          }),
        }),
      );
      expect(db.task.count).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ due_on: { lt: new Date(today) } }),
        }),
      );
    },
  );

  it('passes the same soft-delete and record-level scope to each aggregate', async () => {
    const now = new Date('2026-12-31T16:00:00.000Z');
    await dashboard.summary(manager, now);

    const projectFilter = scope.buildProjectFilter(manager, 'READ', now);
    expect(projectFilter).toMatchObject({
      deleted_at: null,
      OR: [
        { manager_id: manager.id },
        { members: { some: { deleted_at: null, user_id: manager.id } } },
      ],
    });
    expect(db.project.groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: projectFilter,
      _count: { _all: true },
    });
    expect(db.project.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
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
      }),
    );
    const businessFilter = expect.objectContaining({
      where: expect.objectContaining({
        deleted_at: null,
        project: projectFilter,
      }),
    });
    expect(db.issue.groupBy).toHaveBeenCalledWith(businessFilter);
    expect(db.dailyReport.groupBy).toHaveBeenCalledWith(businessFilter);
    expect(db.task.count).toHaveBeenCalledWith(businessFilter);
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Array), {
      isolationLevel: 'RepeatableRead',
    });
  });

  it('uses scoped open high-risk issues and active milestone dates for attention', async () => {
    const now = new Date('2026-12-02T16:00:00.000Z');
    const projectFilter = scope.buildProjectFilter(manager, 'READ', now);
    db.issue.count.mockResolvedValue(2);
    db.issue.groupBy.mockResolvedValue([
      { status: 'VERIFYING', _count: { _all: 3 } },
    ]);
    db.projectStage.count.mockResolvedValue(2);
    db.projectStage.findMany.mockResolvedValue([
      {
        id: 'blocked',
        name: '联机试运行',
        status: 'BLOCKED',
        blocker: '等待复验',
        planned_end_on: new Date('2026-12-01'),
        expected_end_on: new Date('2026-12-05'),
        owner: { display_name: '虚构负责人' },
        project: { id: 'project', project_no: 'P-1', name: '虚构项目' },
      },
      {
        id: 'forecast',
        name: '验收',
        status: 'IN_PROGRESS',
        planned_end_on: new Date('2026-12-04'),
        expected_end_on: new Date('2026-12-06'),
        project: { id: 'project', project_no: 'P-1', name: '虚构项目' },
      },
    ]);

    const summary = await dashboard.summary(manager, now);

    expect(db.issue.count).toHaveBeenCalledWith({
      where: {
        deleted_at: null,
        project: projectFilter,
        status: { not: 'CLOSED' },
        risk_level: { in: ['HIGH', 'CRITICAL'] },
        due_on: { lt: new Date('2026-12-03') },
      },
    });
    expect(db.projectStage.count).toHaveBeenCalledWith({
      where: {
        deleted_at: null,
        project: {
          AND: [
            projectFilter,
            { status: { notIn: ['COMPLETED', 'ARCHIVED'] } },
          ],
        },
        status: { notIn: ['DONE', 'CANCELLED'] },
        OR: [
          { status: 'BLOCKED' },
          { planned_end_on: { lt: new Date('2026-12-03') } },
          { expected_end_on: { gt: db.projectStage.fields.planned_end_on } },
        ],
      },
    });
    expect(summary.workflow_attention).toMatchObject({
      overdue_high_risk_issue_total: 2,
      awaiting_verification_total: 3,
      at_risk_stage_total: 2,
      at_risk_stages: [
        { id: 'blocked', reason: 'BLOCKED', owner_display_name: '虚构负责人' },
        { id: 'forecast', reason: 'FORECAST_SLIP' },
      ],
    });
  });

  it('derives existing scalar counts from the same groups as the new charts', async () => {
    db.project.groupBy.mockResolvedValue([
      { status: 'NORMAL', _count: { _all: 2 } },
      { status: 'RISK', _count: { _all: 1 } },
      { status: 'ARCHIVED', _count: { _all: 3 } },
    ]);
    db.issue.groupBy.mockResolvedValue([
      { status: 'OPEN', _count: { _all: 5 } },
      { status: 'VERIFYING', _count: { _all: 2 } },
      { status: 'CLOSED', _count: { _all: 12 } },
    ]);
    db.dailyReport.groupBy.mockResolvedValue([
      { report_date: new Date('2027-01-01'), _count: { _all: 4 } },
      { report_date: new Date('2026-12-26'), _count: { _all: 2 } },
    ]);
    db.task.count.mockResolvedValue(3);

    const result = await dashboard.summary(
      manager,
      new Date('2026-12-31T17:00:00.000Z'),
    );

    expect(result).toMatchObject({
      project_total: 6,
      normal_project_total: 2,
      risk_project_total: 1,
      abnormal_project_total: 0,
      open_issue_total: 7,
      today_report_total: 4,
      overdue_task_total: 3,
      project_status_counts: {
        NORMAL: 2,
        RISK: 1,
        ABNORMAL: 0,
        COMPLETED: 0,
        ARCHIVED: 3,
      },
      issue_status_counts: {
        OPEN: 5,
        ANALYZING: 0,
        RESOLVING: 0,
        VERIFYING: 2,
        CLOSED: 12,
      },
      report_activity: [
        { business_date: '2026-12-26', report_total: 2 },
        { business_date: '2026-12-27', report_total: 0 },
        { business_date: '2026-12-28', report_total: 0 },
        { business_date: '2026-12-29', report_total: 0 },
        { business_date: '2026-12-30', report_total: 0 },
        { business_date: '2026-12-31', report_total: 0 },
        { business_date: '2027-01-01', report_total: 4 },
      ],
    });
  });
});
