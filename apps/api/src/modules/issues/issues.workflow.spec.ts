import type {
  CreateIssueRequest,
  IssueAssignmentRequest,
  UserSummary,
} from '@wztk/contracts';

import type { DatabaseService } from '../../infrastructure/database/database.service';
import { AuthorizationService } from '../authorization/authorization.service';
import type { ProjectDataScopeService } from '../authorization/project-data-scope.service';
import { IssueTransitionPolicy } from './issue-transition.policy';
import { IssuesService } from './issues.service';

const projectId = 'project';
const now = new Date('2026-12-02T05:00:00.000Z');
const manager: UserSummary = {
  id: 'manager',
  employee_no: 'L004',
  login_name: 'manager.local',
  display_name: '项目经理',
  role_code: 'PROJECT_MANAGER',
  status: 'ACTIVE',
};
const engineer: UserSummary = {
  ...manager,
  id: 'engineer',
  display_name: '现场工程师',
  role_code: 'ENGINEER',
};
const candidate = {
  id: engineer.id,
  display_name: engineer.display_name,
  employee_no: 'KPI-PC-101',
  department_code: 'PC',
  position_code: 'PC_ENGINEER',
  permission_codes: null,
  role: { code: 'ENGINEER' },
};
const issue = {
  id: 'issue',
  issue_no: 'ISS-123',
  project_id: projectId,
  creator_id: engineer.id,
  owner_id: null,
  title: '定位异常',
  description: '复位后重复定位偏离',
  status: 'ANALYZING',
  category: 'MECHANICAL',
  risk_level: 'HIGH',
  due_on: null,
  next_step: null,
  root_cause: null,
  solution: null,
  verification_result: null,
  version: 2,
  source_daily_report_id: null,
  deleted_at: null,
};
const assignment: IssueAssignmentRequest = {
  owner_id: engineer.id,
  due_on: '2026-12-03',
  next_step: '检查定位销与治具间隙',
  reason: '分派给工位负责人',
  version: 2,
};
const verification = '第 18 次连续循环出现定位报警';
const verificationLog = {
  id: 'event-fail',
  action: 'TRANSITION',
  actor_id: manager.id,
  actor: { display_name: manager.display_name },
  created_at: now,
  from_status: 'VERIFYING',
  to_status: 'RESOLVING',
  comment: verification,
};

describe('IssuesService workflow', () => {
  const transaction = {
    issue: {
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      findUniqueOrThrow: jest.fn(),
      updateMany: jest.fn(),
      create: jest.fn(),
    },
    issueLog: { create: jest.fn() },
    user: { findFirst: jest.fn(), findMany: jest.fn() },
    dailyReport: { findFirst: jest.fn(), updateMany: jest.fn() },
  };
  const db = {
    issue: transaction.issue,
    user: transaction.user,
    $transaction: (
      callback: (client: typeof transaction) => Promise<unknown>,
    ) => callback(transaction),
  };
  const scope = {
    assertProjectAccess: jest.fn(),
    assertProjectBusinessWrite: jest.fn(),
    buildProjectFilter: jest.fn(),
  };
  const service = new IssuesService(
    db as unknown as DatabaseService,
    scope as unknown as ProjectDataScopeService,
    new AuthorizationService(),
    new IssueTransitionPolicy(),
  );

  beforeEach(() => {
    jest.resetAllMocks();
    transaction.issue.findFirst.mockResolvedValue(issue);
    transaction.issue.updateMany.mockResolvedValue({ count: 1 });
    transaction.user.findFirst.mockResolvedValue(candidate);
    transaction.user.findMany.mockResolvedValue([candidate]);
    scope.buildProjectFilter.mockReturnValue({ deleted_at: null });
  });

  it.each(['SYSTEM_ADMIN', 'ENGINEER', 'EXECUTIVE_VIEWER'] as const)(
    'prevents %s from assigning an issue',
    async (role_code) => {
      await expect(
        service.assign(
          { ...manager, role_code },
          projectId,
          issue.id,
          assignment,
        ),
      ).rejects.toMatchObject({ status: 403 });
      expect(transaction.issue.updateMany).not.toHaveBeenCalled();
    },
  );

  it('enforces project write scope before assignment', async () => {
    scope.assertProjectBusinessWrite.mockRejectedValueOnce({ status: 403 });
    await expect(
      service.assign(manager, projectId, issue.id, assignment),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction.issue.findFirst).not.toHaveBeenCalled();
  });

  it('rejects stale or incomplete assignments and inactive assignees', async () => {
    await expect(
      service.assign(manager, projectId, issue.id, {
        ...assignment,
        version: 1,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.assign(manager, projectId, issue.id, {
        ...assignment,
        reason: ' ',
      }),
    ).rejects.toMatchObject({ status: 400 });
    transaction.user.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.assign(manager, projectId, issue.id, assignment),
    ).rejects.toMatchObject({ status: 400 });
    expect(transaction.issue.updateMany).not.toHaveBeenCalled();
    expect(transaction.issueLog.create).not.toHaveBeenCalled();
  });

  it.each<UserSummary>([
    { ...manager, role_code: 'AFTER_SALES_SUPERVISOR' },
    { ...manager, position_code: 'PROJECT_DIRECTOR' },
    { ...manager, position_code: 'R_AND_D_DIRECTOR' },
  ])(
    'lists enabled company candidates for authorized role or position $role_code $position_code',
    async (actor) => {
      transaction.user.findMany.mockResolvedValueOnce([
        candidate,
        { ...candidate, id: 'read-only', role: { code: 'EXECUTIVE_VIEWER' } },
        { ...candidate, id: 'restricted', permission_codes: ['issue.read'] },
      ]);
      await expect(
        service.assignmentOptions(actor, projectId, issue.id),
      ).resolves.toEqual({
        scope: 'COMPANY',
        candidates: [
          {
            id: candidate.id,
            display_name: candidate.display_name,
            employee_no: candidate.employee_no,
            department_code: candidate.department_code,
            position_code: candidate.position_code,
          },
        ],
      });
      expect(transaction.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            deleted_at: null,
            status: 'ACTIVE',
            role: { deleted_at: null },
          },
        }),
      );
    },
  );

  it.each<UserSummary>([
    manager,
    {
      ...manager,
      position_code: 'AFTER_SALES_DIRECTOR',
      permission_codes: ['issue.read', 'issue.transition'],
    },
  ])(
    'keeps project-member selection for legacy or narrowed assignments',
    async (actor) => {
      await expect(
        service.assignmentOptions(actor, projectId, issue.id),
      ).resolves.toMatchObject({
        scope: 'PROJECT',
      });
      expect(transaction.user.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            project_memberships: {
              some: expect.objectContaining({
                project_id: projectId,
                deleted_at: null,
              }),
            },
          }),
        }),
      );
    },
  );

  it('revalidates eligible company owners at the time of assignment', async () => {
    const director: UserSummary = {
      ...manager,
      position_code: 'PROJECT_DIRECTOR',
    };
    transaction.user.findFirst.mockResolvedValueOnce({
      ...candidate,
      permission_codes: ['issue.read'],
    });
    await expect(
      service.assign(director, projectId, issue.id, assignment),
    ).rejects.toMatchObject({ status: 400 });
    expect(transaction.issue.updateMany).not.toHaveBeenCalled();
    transaction.issue.findUniqueOrThrow.mockResolvedValue({
      ...issue,
      owner_id: candidate.id,
      owner: { display_name: candidate.display_name },
      version: 3,
    });
    transaction.issueLog.create.mockResolvedValue({
      ...verificationLog,
      from_status: null,
      to_status: null,
      action: 'UPDATE',
    });
    await expect(
      service.assign(director, projectId, issue.id, assignment),
    ).resolves.toMatchObject({
      owner_id: candidate.id,
      owner_name: candidate.display_name,
      latest_event: { action: 'ASSIGN' },
    });
    expect(transaction.user.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          id: candidate.id,
          status: 'ACTIVE',
          deleted_at: null,
          role: { deleted_at: null },
        },
      }),
    );
  });

  it('stores an assignment and its audit event in the same transaction', async () => {
    const due = new Date(assignment.due_on);
    transaction.issue.findUniqueOrThrow.mockResolvedValue({
      ...issue,
      owner_id: assignment.owner_id,
      due_on: due,
      next_step: assignment.next_step,
      version: 3,
    });
    transaction.issueLog.create.mockResolvedValue({
      ...verificationLog,
      id: 'event-assign',
      action: 'UPDATE',
      from_status: null,
      to_status: null,
      comment: assignment.reason,
    });

    await expect(
      service.assign(manager, projectId, issue.id, assignment),
    ).resolves.toMatchObject({
      owner_id: assignment.owner_id,
      due_on: assignment.due_on,
      next_step: assignment.next_step,
      version: 3,
      latest_event: {
        action: 'ASSIGN',
        actor_name: manager.display_name,
        created_at: now.toISOString(),
        comment: assignment.reason,
      },
    });
    expect(transaction.issue.updateMany).toHaveBeenCalledWith({
      where: { id: issue.id, deleted_at: null, version: 2 },
      data: {
        owner_id: engineer.id,
        due_on: due,
        next_step: assignment.next_step,
        version: { increment: 1 },
        updated_by: manager.id,
      },
    });
    expect(transaction.issueLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          issue_id: issue.id,
          actor_id: manager.id,
          action: 'UPDATE',
          comment: assignment.reason,
        },
      }),
    );
  });

  it('requires a work plan before processing starts', async () => {
    await expect(
      service.transition(engineer, projectId, issue.id, {
        version: 2,
        to_status: 'RESOLVING',
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(transaction.issue.updateMany).not.toHaveBeenCalled();
  });

  it('allows an engineer to start processing after assignment', async () => {
    const assigned = {
      ...issue,
      owner_id: engineer.id,
      due_on: now,
      next_step: '确认干涉原因',
    };
    transaction.issue.findFirst.mockResolvedValue(assigned);
    transaction.issue.findUniqueOrThrow.mockResolvedValue({
      ...assigned,
      status: 'RESOLVING',
      version: 3,
    });
    transaction.issueLog.create.mockResolvedValue({
      ...verificationLog,
      from_status: 'ANALYZING',
      comment: null,
    });
    await expect(
      service.transition(engineer, projectId, issue.id, {
        version: 2,
        to_status: 'RESOLVING',
      }),
    ).resolves.toMatchObject({ status: 'RESOLVING', version: 3 });
  });

  it('lets the project leader return a legacy issue after failed verification and persists the result', async () => {
    transaction.issue.findFirst.mockResolvedValue({
      ...issue,
      status: 'VERIFYING',
    });
    transaction.issue.findUniqueOrThrow.mockResolvedValue({
      ...issue,
      status: 'RESOLVING',
      verification_result: verification,
      version: 3,
    });
    transaction.issueLog.create.mockResolvedValue(verificationLog);

    await expect(
      service.transition(engineer, projectId, issue.id, {
        version: 2,
        to_status: 'RESOLVING',
        verification_result: verification,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.transition(manager, projectId, issue.id, {
        version: 2,
        to_status: 'RESOLVING',
        verification_result: ' ',
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(transaction.issue.updateMany).not.toHaveBeenCalled();
    await expect(
      service.transition(manager, projectId, issue.id, {
        version: 2,
        to_status: 'RESOLVING',
        verification_result: verification,
      }),
    ).resolves.toMatchObject({
      status: 'RESOLVING',
      verification_result: verification,
      latest_event: {
        action: 'VERIFY_FAILED',
        actor_id: manager.id,
        actor_name: manager.display_name,
        created_at: now.toISOString(),
        verification_result: verification,
      },
    });
    expect(transaction.issueLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          issue_id: issue.id,
          actor_id: manager.id,
          action: 'TRANSITION',
          from_status: 'VERIFYING',
          to_status: 'RESOLVING',
          comment: verification,
        },
      }),
    );
    expect(transaction.user.findFirst).not.toHaveBeenCalled();
  });

  it('retains a separate closure event after an engineer resubmits for verification', async () => {
    transaction.issue.findFirst.mockResolvedValueOnce({
      ...issue,
      status: 'RESOLVING',
    });
    transaction.issue.findUniqueOrThrow.mockResolvedValueOnce({
      ...issue,
      status: 'VERIFYING',
      version: 3,
    });
    transaction.issueLog.create.mockResolvedValueOnce({
      ...verificationLog,
      from_status: 'RESOLVING',
      to_status: 'VERIFYING',
      comment: null,
    });
    await expect(
      service.transition(engineer, projectId, issue.id, {
        version: 2,
        to_status: 'VERIFYING',
      }),
    ).resolves.toMatchObject({ status: 'VERIFYING' });

    transaction.issue.findFirst.mockResolvedValueOnce({
      ...issue,
      status: 'VERIFYING',
      version: 3,
    });
    transaction.issue.findUniqueOrThrow.mockResolvedValueOnce({
      ...issue,
      status: 'CLOSED',
      version: 4,
    });
    transaction.issueLog.create.mockResolvedValueOnce({
      ...verificationLog,
      action: 'CLOSE',
      to_status: 'CLOSED',
      comment: '复测通过',
    });
    await expect(
      service.transition(manager, projectId, issue.id, {
        version: 3,
        to_status: 'CLOSED',
        verification_result: '复测通过',
      }),
    ).resolves.toMatchObject({
      status: 'CLOSED',
      latest_event: { action: 'CLOSE', comment: '复测通过' },
    });
    expect(transaction.issueLog.create).toHaveBeenCalledTimes(2);
  });

  it('returns history for the current assignee and still rejects an unrelated project reader', async () => {
    transaction.issue.findFirst.mockResolvedValueOnce(null);
    scope.assertProjectAccess.mockRejectedValueOnce({ status: 403 });
    await expect(
      service.history(engineer, projectId, issue.id),
    ).rejects.toMatchObject({ status: 403 });
    transaction.issue.findFirst.mockResolvedValueOnce({
      logs: [verificationLog],
    });
    await expect(
      service.history(engineer, projectId, issue.id),
    ).resolves.toMatchObject([
      { action: 'VERIFY_FAILED', verification_result: verification },
    ]);
    expect(scope.assertProjectAccess).toHaveBeenCalledTimes(1);
    expect(transaction.issue.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: issue.id,
          project_id: projectId,
          deleted_at: null,
          OR: expect.arrayContaining([
            {
              owner_id: engineer.id,
              project: { deleted_at: null },
              status: { in: ['OPEN', 'ANALYZING', 'RESOLVING', 'VERIFYING'] },
            },
          ]),
        }),
      }),
    );
  });

  const draft: CreateIssueRequest = {
    project_id: projectId,
    daily_report_id: 'original-report',
    title: issue.title,
    description: issue.description,
    category: 'MECHANICAL',
    client_request_id: 'request-123',
  };

  it('links an issue to the reporting engineer’s own report in the creation operation', async () => {
    transaction.dailyReport.findFirst.mockResolvedValueOnce({
      author_id: engineer.id,
    });
    transaction.issue.create.mockResolvedValueOnce(issue);
    transaction.dailyReport.updateMany.mockResolvedValueOnce({ count: 1 });
    await expect(
      service.create(engineer, projectId, draft),
    ).resolves.toMatchObject({ id: issue.id });
    expect(transaction.dailyReport.findFirst).toHaveBeenCalledWith({
      where: {
        id: draft.daily_report_id,
        project_id: projectId,
        deleted_at: null,
      },
      select: { author_id: true },
    });
    expect(transaction.issue.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        source_daily_report_id: draft.daily_report_id,
        report_links: {
          create: {
            daily_report_id: draft.daily_report_id,
            created_by: engineer.id,
          },
        },
      }),
      include: { owner: { select: { display_name: true } } },
    });
    expect(transaction.dailyReport.updateMany).toHaveBeenCalledTimes(1);
    expect(transaction.dailyReport.updateMany).toHaveBeenCalledWith({
      where: {
        id: draft.daily_report_id,
        project_id: projectId,
        deleted_at: null,
      },
      data: {
        problem_flag: true,
        version: { increment: 1 },
        updated_by: engineer.id,
      },
    });
  });

  it('rejects a missing report or one belonging to a different engineer', async () => {
    transaction.dailyReport.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ author_id: 'someone-else' });
    await expect(
      service.create(engineer, projectId, draft),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.create(engineer, projectId, draft),
    ).rejects.toMatchObject({ status: 403 });
    expect(transaction.issue.create).not.toHaveBeenCalled();
  });

  it('retries the original source only and never changes an existing issue’s report', async () => {
    transaction.issue.findUnique.mockResolvedValue({
      ...issue,
      source_daily_report_id: draft.daily_report_id,
    });
    await expect(
      service.create(engineer, projectId, draft),
    ).resolves.toMatchObject({ id: issue.id });
    await expect(
      service.create(engineer, projectId, {
        ...draft,
        daily_report_id: 'other-report',
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(transaction.issue.create).not.toHaveBeenCalled();
    expect(transaction.dailyReport.updateMany).not.toHaveBeenCalled();
  });
});
