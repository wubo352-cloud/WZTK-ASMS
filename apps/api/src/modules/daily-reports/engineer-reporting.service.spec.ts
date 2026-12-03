import { ForbiddenException } from '@nestjs/common';
import type { UserSummary } from '@wztk/contracts';

import type { DatabaseService } from '../../infrastructure/database/database.service';
import type { AuthorizationService } from '../authorization/authorization.service';
import type { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { EngineerReportingService } from './engineer-reporting.service';

const engineer: UserSummary = {
  id: 'engineer-1',
  employee_no: 'P1',
  login_name: 'engineer.test',
  display_name: '工程师一',
  role_code: 'ENGINEER',
  status: 'ACTIVE',
};
const manager: UserSummary = {
  ...engineer,
  id: 'manager-1',
  role_code: 'PROJECT_MANAGER',
};
const period = { start_date: '2026-11-01', end_date: '2026-11-30' };
const now = new Date('2026-11-29T16:01:00.000Z');

const person = {
  id: engineer.id,
  employee_no: engineer.employee_no,
  display_name: engineer.display_name,
  department_code: 'PC',
  position_code: 'PC_ENGINEER',
};
const report = {
  id: 'report-1',
  author_id: person.id,
  author: { display_name: person.display_name },
  project_id: 'project-1',
  project: { project_no: 'TEST-001', name: '试用项目' },
  stage_id: 'stage-1',
  stage: { name: '现场调试' },
  report_date: new Date('2026-11-10T00:00:00.000Z'),
  submitted_at: new Date('2026-11-10T09:00:00.000Z'),
  work_type: 'ONSITE',
  content: '调试设备',
  progress_percent: null,
  customer_feedback: null,
  problem_flag: true,
  tomorrow_plan: '复测',
  version: 1,
  issue_links: [
    {
      issue: {
        id: 'issue-1',
        project_id: 'project-1',
        issue_no: 'I-1',
        title: '报警',
        status: 'OPEN',
      },
    },
  ],
};

function setup() {
  const userFindMany = jest.fn().mockResolvedValue([person]);
  const reportFindMany = jest.fn().mockResolvedValue([report]);
  const transaction = {
    user: { findMany: userFindMany },
    dailyReport: { findMany: reportFindMany },
  };
  const authorization = { assertPermission: jest.fn() };
  const projectFilter = { deleted_at: null, id: { in: ['visible-project'] } };
  const projectScope = {
    buildProjectFilter: jest.fn().mockReturnValue(projectFilter),
  };
  const database = {
    $transaction: jest.fn((work: (value: typeof transaction) => unknown) =>
      work(transaction),
    ),
  };
  const service = new EngineerReportingService(
    database as unknown as DatabaseService,
    projectScope as unknown as ProjectDataScopeService,
    authorization as unknown as AuthorizationService,
  );
  return {
    service,
    userFindMany,
    reportFindMany,
    projectFilter,
    projectScope,
    authorization,
  };
}

describe('engineer report export', () => {
  it('checks the underlying daily report read permission before any query', async () => {
    const { service, userFindMany, authorization } = setup();
    authorization.assertPermission.mockImplementation(() => {
      throw new ForbiddenException();
    });
    await expect(service.read(engineer, period, now)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(authorization.assertPermission).toHaveBeenCalledWith(
      engineer,
      'daily-report.read',
    );
    expect(userFindMany).not.toHaveBeenCalled();
  });

  it('filters an engineer to their own reports and rejects other employee filters', async () => {
    const { service, userFindMany, reportFindMany } = setup();
    const result = await service.read(engineer, period, now);
    expect(userFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([{ id: engineer.id }]),
        }),
      }),
    );
    expect(reportFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ author_id: { in: [engineer.id] } }),
      }),
    );
    expect(result.reports).toHaveLength(1);
    reportFindMany.mockClear();
    await expect(
      service.read(engineer, { ...period, employee_id: 'engineer-2' }, now),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(reportFindMany).not.toHaveBeenCalled();
  });

  it('uses a project-limited filter for project managers and bounds the department staff list', async () => {
    const {
      service,
      userFindMany,
      reportFindMany,
      projectFilter,
      projectScope,
    } = setup();
    await service.read(manager, period, now);
    expect(projectScope.buildProjectFilter).toHaveBeenCalledWith(
      manager,
      'READ',
      now,
    );
    expect(reportFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ project: projectFilter }),
      }),
    );
    const departmentManager: UserSummary = {
      ...manager,
      report_scope: 'DEPARTMENT',
      department_code: 'PC',
    };
    await service.read(departmentManager, period, now);
    expect(userFindMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          AND: expect.arrayContaining([{ department_code: 'PC' }]),
        }),
      }),
    );
    await expect(
      service.read(
        { ...departmentManager, department_code: null },
        period,
        now,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('counts distinct person-days, projects and linked issues and includes zero-report staff', async () => {
    const { service, userFindMany, reportFindMany } = setup();
    userFindMany.mockResolvedValue([
      person,
      { ...person, id: 'engineer-2', display_name: '工程师二' },
    ]);
    reportFindMany.mockResolvedValue([
      report,
      { ...report, id: 'report-2', work_type: 'REMOTE' },
    ]);
    const admin: UserSummary = { ...manager, role_code: 'SYSTEM_ADMIN' };
    const result = await service.read(admin, period, now);
    expect(result.employees).toMatchObject([
      {
        report_count: 2,
        reported_days: 1,
        project_count: 1,
        problem_report_count: 2,
        onsite_report_count: 1,
        linked_issue_count: 1,
      },
      { report_count: 0, reported_days: 0 },
    ]);
    expect(result.departments).toMatchObject([
      {
        department_code: 'PC',
        employee_count: 2,
        reporter_count: 1,
        report_count: 2,
        reported_days: 1,
        project_count: 1,
      },
    ]);
    expect(result.reports[0]).toMatchObject({
      project_no: 'TEST-001',
      stage_name: '现场调试',
    });
    expect(result.employee_options).toHaveLength(2);
  });

  it('rejects future dates in Shanghai and oversized results without truncation', async () => {
    const { service, userFindMany, reportFindMany } = setup();
    await expect(
      service.read(engineer, { ...period, end_date: '2026-12-01' }, now),
    ).rejects.toThrow();
    expect(userFindMany).not.toHaveBeenCalled();
    reportFindMany.mockResolvedValue(
      Array.from({ length: 3001 }, () => report),
    );
    await expect(service.read(engineer, period, now)).rejects.toMatchObject({
      response: {
        fields: [
          { field: 'end_date', message: expect.stringContaining('3000') },
        ],
      },
    });
  });

  it('returns scoped directory options without requesting report details', async () => {
    const { service, reportFindMany } = setup();
    const result = await service.read(
      engineer,
      { ...period, directory_only: 'true' },
      now,
    );
    expect(result.employee_options).toMatchObject([
      { employee_id: engineer.id, employee_no: 'P1' },
    ]);
    expect(result.reports).toEqual([]);
    expect(reportFindMany).not.toHaveBeenCalled();
  });
});
