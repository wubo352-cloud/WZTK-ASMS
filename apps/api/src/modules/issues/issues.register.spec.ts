import type { UserSummary } from '@wztk/contracts';

import type { DatabaseService } from '../../infrastructure/database/database.service';
import { AuthorizationService } from '../authorization/authorization.service';
import { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { IssueTransitionPolicy } from './issue-transition.policy';
import { IssuesService } from './issues.service';

describe('Read-only issue register', () => {
  const engineer: UserSummary = {
    id: 'engineer',
    login_name: 'test-engineer',
    employee_no: 'E099',
    display_name: '测试工程师',
    role_code: 'ENGINEER',
    status: 'ACTIVE',
  };
  const findMany = jest.fn();
  const findProjects = jest.fn();
  const transaction = jest.fn((queries: Promise<unknown>[]) =>
    Promise.all(queries),
  );
  const database = {
    issue: { findMany },
    project: { findMany: findProjects },
    $transaction: transaction,
  } as unknown as DatabaseService;
  const findProjectScope = jest.fn();
  const scope = new ProjectDataScopeService({ findProjectScope });
  const issues = new IssuesService(
    database,
    scope,
    new AuthorizationService(),
    new IssueTransitionPolicy(),
  );

  beforeEach(() => jest.clearAllMocks());

  it('reads across the authorized active project scope with deterministic ordering', async () => {
    findMany.mockResolvedValue([]);

    await expect(issues.register(engineer)).resolves.toEqual([]);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findProjectScope).not.toHaveBeenCalled();
    expect(findMany).toHaveBeenCalledWith({
      where: {
        deleted_at: null,
        project: {
          deleted_at: null,
          members: {
            some: {
              user_id: 'engineer',
              deleted_at: null,
              joined_on: { lte: expect.any(Date) },
              OR: [{ left_on: null }, { left_on: { gte: expect.any(Date) } }],
            },
          },
        },
      },
      orderBy: [{ discovered_at: 'desc' }, { id: 'desc' }],
      select: expect.objectContaining({
        project: { select: { project_no: true, name: true } },
        creator: { select: { display_name: true } },
        owner: { select: { display_name: true } },
      }),
    });
  });

  it('applies one live read scope and historic cutoff to the weekly snapshot', async () => {
    findMany.mockResolvedValue([]);
    findProjects.mockResolvedValue([
      { id: 'project', project_no: 'TEST-01', name: '测试项目' },
    ]);

    const report = await issues.weekly(engineer, '2024-05-13', '2024-05-19');
    expect(report).toMatchObject({
      projects: [{ id: 'project', project_no: 'TEST-01', name: '测试项目' }],
      totals: { opening: 0, created: 0, closed: 0, reopened: 0, closing: 0 },
      rows: [],
    });
    const where = findProjects.mock.lastCall?.[0].where;
    expect(where).toMatchObject({
      deleted_at: null,
      members: { some: { user_id: engineer.id, deleted_at: null } },
    });
    const cutoff = new Date('2024-05-19T16:00:00.000Z');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { deleted_at: null, project: where, created_at: { lt: cutoff } },
        select: expect.objectContaining({
          logs: expect.objectContaining({
            where: expect.objectContaining({ created_at: { lt: cutoff } }),
          }),
        }),
      }),
    );
    expect(transaction).toHaveBeenCalledWith(expect.any(Array), {
      isolationLevel: 'RepeatableRead',
    });
  });

  it('retains historical closed rows and omits absent values from rows', async () => {
    const project = { project_no: 'TEST-P01', name: '测试项目' };
    const common = {
      project_id: 'project',
      project,
      description: '测试描述',
      category: 'ELECTRICAL',
      risk_level: 'MEDIUM',
      creator: { display_name: '测试提报人' },
    };
    findMany.mockResolvedValue([
      {
        ...common,
        id: 'recent',
        issue_no: 'TEST-ISS-2',
        title: '未分配问题',
        status: 'OPEN',
        discovered_at: new Date('2026-12-01T02:15:26.000Z'),
        created_at: new Date('2026-12-01T02:15:27.000Z'),
        updated_at: new Date('2026-12-01T02:15:28.000Z'),
        owner: null,
        logs: [],
        due_on: null,
        closed_at: null,
        root_cause: null,
        solution: null,
        verification_result: null,
      },
      {
        ...common,
        id: 'historical',
        issue_no: 'TEST-ISS-1',
        title: '已关闭问题',
        status: 'CLOSED',
        discovered_at: new Date('2024-03-21T02:10:00.000Z'),
        created_at: new Date('2024-03-21T02:11:00.000Z'),
        updated_at: new Date('2024-03-22T05:39:00.000Z'),
        owner: { display_name: '测试责任人' },
        equipment: '测试设备',
        station: '测试工位',
        alarm_code: 'TEST-ALARM',
        logs: [{ created_at: new Date('2024-03-22T05:39:00.000Z') }],
        due_on: new Date('2024-03-23T00:00:00.000Z'),
        closed_at: new Date('2024-03-22T05:39:00.000Z'),
        root_cause: '测试原因',
        solution: '测试措施',
        verification_result: '测试通过',
      },
    ]);

    const commonResponse = {
      project_id: 'project',
      project_no: 'TEST-P01',
      project_name: '测试项目',
      description: '测试描述',
      category: 'ELECTRICAL',
      risk_level: 'MEDIUM',
      reporter_name: '测试提报人',
    };
    await expect(issues.register(engineer)).resolves.toStrictEqual([
      {
        ...commonResponse,
        id: 'recent',
        issue_no: 'TEST-ISS-2',
        title: '未分配问题',
        status: 'OPEN',
        discovered_at: '2026-12-01T02:15:26.000Z',
        created_at: '2026-12-01T02:15:27.000Z',
        updated_at: '2026-12-01T02:15:28.000Z',
      },
      {
        ...commonResponse,
        id: 'historical',
        issue_no: 'TEST-ISS-1',
        title: '已关闭问题',
        status: 'CLOSED',
        discovered_at: '2024-03-21T02:10:00.000Z',
        created_at: '2024-03-21T02:11:00.000Z',
        updated_at: '2024-03-22T05:39:00.000Z',
        owner_name: '测试责任人',
        equipment: '测试设备',
        station: '测试工位',
        alarm_code: 'TEST-ALARM',
        due_on: '2024-03-23',
        closed_at: '2024-03-22T05:39:00.000Z',
        closed_events_at: ['2024-03-22T05:39:00.000Z'],
        root_cause: '测试原因',
        solution: '测试措施',
        verification_result: '测试通过',
      },
    ]);
  });
});
